//! Mac workspace recovery bridge. The existing owned Core is the only database/backup reader/writer.
//! This module exposes list/create/preflight only. No path is accepted; no restore subprocess is launched.
use serde_json::{json, Value};
use crate::{core_bridge::{self, Operation, Request, Reply},macos_host_session::Session};
pub(crate) const RESTORE_UNAVAILABLE: &str = "MAC_WORKSPACE_RESTORE_NOT_AVAILABLE";
const PREVIEW_REJECTED: &str = "WORKSPACE_RESTORE_PREFLIGHT_REJECTED";
const INVALID: &str = "WORKSPACE_BACKUP_PAYLOAD_INVALID";
pub(crate) type BackupRoute = (&'static str, &'static str, Option<Value>);
fn exact_empty(value: &Value) -> bool { value.as_object().is_some_and(|fields| fields.is_empty()) }
fn hex(value: &str, length: usize) -> bool { value.len() == length && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) }
// The normal Core command dispatcher calls this for exactly these operations; all other routes stay unchanged.
pub(crate) fn backup_route(operation: &str, payload: &Value) -> Option<Result<BackupRoute, &'static str>> {
    match operation {
        "workspace_backups" => Some(if exact_empty(payload) { Ok(("GET", "/api/v1/workspace/backups", None)) } else { Err(INVALID) }),
        "workspace_backup" => Some(if payload.as_object().is_some_and(|fields| fields.len() == 1) && payload.get("body").is_some_and(exact_empty) { Ok(("POST", "/api/v1/workspace/backups", Some(json!({})))) } else { Err(INVALID) }),
        _ => None,
    }
}
// Called by separate window-bound host command (main only), never generic core_command.
pub(crate) fn preview_route(id: &str, sha: &str) -> Result<BackupRoute, &'static str> {
    if !hex(id, 32) || !hex(sha, 64) { return Err(INVALID); }
    Ok(("POST", "/api/v2/workspace/restore/preview", Some(json!({"backup_id": id, "expected_sha256": sha}))))
}
// Only actual successful Core preview can yield this DTO; no raw path/token/error exposed.
pub(crate) fn checked_preview(status: u16, body: Value, id: &str, sha: &str) -> Result<Value, &'static str> {
    preview_route(id, sha)?;
    let schema_version = body["schema_version"].as_str().filter(|v| !v.is_empty() && v.len() <= 32 && v.bytes().all(|b| b.is_ascii_digit())).ok_or(PREVIEW_REJECTED)?;
    let source_count = body["source_count"].as_u64().filter(|count| *count <= 9_007_199_254_740_991).ok_or(PREVIEW_REJECTED)?;
    if status != 200 || body["schema"] != "archeaxis.workspace-restore-preview/v2" || body["backup_id"] != id || body["sha256"] != sha || body["verified"] != true || body["compatible"] != true {return Err(PREVIEW_REJECTED);}
    Ok(json!({"schema": "archeaxis.workspace-restore-preview/v2", "backup_id": id, "sha256": sha, "schema_version": schema_version, "source_count": source_count, "compatible": true, "verified": true, "restore_available": false}))
}
// Actual process facts are not inferred from backup list; unknown list is not no backups.
pub(crate) fn annotate_status(mut actual_status: Value, receipt: Option<(u16, &Value)>) -> Result<Value, &'static str> {
    let status = actual_status.as_object_mut().ok_or("MAC_RECOVERY_STATUS_INVALID")?;
    let mut names = Vec::new(); let mut listed = false;
    if let Some((200, body)) = receipt {
        if let Some(backups) = body["backups"].as_array() {
            let mut seen = std::collections::BTreeSet::new();
            let valid = backups.iter().all(|item| {
                let Some(id) = item["backup_id"].as_str().filter(|v| hex(v, 32)) else { return false; };
                let name = format!("{id}.sqlite");
                if item["verified"] != true || item["schema"] != "archeaxis-core-backup-1" || item["filename"].as_str() != Some(name.as_str()) || !item["sha256"].as_str().is_some_and(|v| hex(v, 64)) || !item["bytes"].as_u64().is_some_and(|n| n > 0) || !seen.insert(name.clone()) { return false; }
                if names.len() < 200 { names.push(name); } true
            });
            if valid { listed = true; } else { names.clear(); }
        }
    }
    status.insert("backups".into(), json!(names));
    status.insert("backups_listed".into(), json!(listed));
    status.insert("backup_restore_available".into(), json!(false));
    Ok(actual_status)
}
// Only the already authenticated finite owned Core transport is used.
fn owned(s:&mut Session,operation:Operation,payload:Value)->Result<Reply,String>{
    s.check_identity()?;
    let reply=core_bridge::execute(s.port,&s.token,Request{operation,payload})?;
    s.check_identity()?;
    Ok(reply)
}
pub(crate) fn supports(op:&Operation)->bool{matches!(op,Operation::WorkspaceBackups|Operation::WorkspaceBackup)}
fn valid_list(reply:&Reply)->bool{
    if reply.status!=200{return false}
    annotate_status(json!({}),Some((reply.status,&reply.body))).is_ok_and(|v|v["backups_listed"]==true)
        && reply.body["unavailable_backups"].is_array()
}
pub(crate) fn list(s:&mut Session)->Result<Reply,String>{
    let reply=owned(s,Operation::WorkspaceBackups,json!({}))?;
    if !valid_list(&reply){return Err("MAC_BACKUPS_LIST_UNCONFIRMED".into())}
    Ok(reply)
}
pub(crate) fn execute(s:&mut Session,req:Request)->Result<Reply,String>{
    match req.operation{
        Operation::WorkspaceBackups=>{
            backup_route("workspace_backups",&req.payload).ok_or(INVALID)??;
            list(s)
        },
        Operation::WorkspaceBackup=>{
            backup_route("workspace_backup",&req.payload).ok_or(INVALID)??;
            let reply=owned(s,Operation::WorkspaceBackup,req.payload)?;
            if reply.status!=201{return Err("MAC_BACKUP_CREATE_UNCONFIRMED".into())}
            // Re-read the same verified backup from the real Core list; do not retry a write.
            let read=list(s).map_err(|_|"MAC_BACKUP_CREATE_UNCONFIRMED")?;
            if reply.body["verified"]!=true||!read.body["backups"].as_array().is_some_and(|v|v.iter().any(|item|item==&reply.body)){return Err("MAC_BACKUP_CREATE_UNCONFIRMED".into())}
            Ok(reply)
        },
        _=>Err(RESTORE_UNAVAILABLE.into()),
    }
}
pub(crate) fn preview(s:&mut Session,id:&str,sha:&str)->Result<Value,String>{
    let (_,_,body)=preview_route(id,sha)?;
    // Verify selected backup belongs to current workspace's actual list.
    let existing=list(s)?;
    if !existing.body["backups"].as_array().is_some_and(|rows|rows.iter().any(|item|item["backup_id"]==id&&item["sha256"]==sha)){return Err(PREVIEW_REJECTED.into())}
    let reply=owned(s,Operation::WorkspaceRestorePreview,json!({"body":body.ok_or(INVALID)?}))?;
    checked_preview(reply.status,reply.body,id,sha).map_err(str::to_owned)
}
// Future implementation requires offline stage/seal/restart/readback. No fake receipt.
pub(crate) fn reject_confirm() -> Result<Value, &'static str> { Err(RESTORE_UNAVAILABLE) }
#[cfg(test)] mod tests {
    use super::*;
    const ID: &str = "0123456789abcdef0123456789abcdef";
    const SHA: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    fn valid_preview() -> Value {json!({"schema":"archeaxis.workspace-restore-preview/v2","backup_id":ID,"sha256":SHA,"schema_version":"14","source_count":1,"verified":true,"compatible":true})}
    #[test] fn exact_read_and_explicit_create_routes() {
        assert_eq!(backup_route("workspace_backups",&json!({})).unwrap().unwrap().0,"GET");
        assert_eq!(backup_route("workspace_backup",&json!({"body":{}})).unwrap().unwrap().0,"POST");
        assert!(backup_route("workspace_backups",&json!({"path":"wrong"})).unwrap().is_err());
        assert!(backup_route("workspace_backup",&json!({"body":{"path":"wrong"}})).unwrap().is_err());
        assert!(backup_route("workspace_restore_preview",&json!({})).is_none());
        assert!(backup_route("workspace_restore_confirm",&json!({})).is_none());
    }
    #[test] fn preview_identity_and_failure_are_fail_closed() {
        let r=preview_route(ID,SHA).unwrap();assert_eq!(r.1,"/api/v2/workspace/restore/preview");
        assert!(preview_route("../bad",SHA).is_err());assert!(preview_route(ID,"wrong").is_err());
        assert!(checked_preview(409,valid_preview(),ID,SHA).is_err());
        for key in ["verified","compatible","backup_id","sha256","source_count","schema_version","schema"] {let mut invalid=valid_preview();invalid[key]=Value::Null;assert!(checked_preview(200,invalid,ID,SHA).is_err(),"{key}");}
        let mut body=valid_preview();body["private_path"]=json!("/private");let checked=checked_preview(200,body,ID,SHA).unwrap();assert_eq!(checked["restore_available"],false);assert!(checked.get("private_path").is_none());assert!(reject_confirm().is_err());
    }
    #[test] fn status_preserves_real_process_facts_and_unknown_backup_read() {
        let status=json!({"state":"failed","safe_mode":false,"backend_available":false,"message":"CORE_UNAVAILABLE","external_dev":false});
        let result=annotate_status(status.clone(),None).unwrap();assert_eq!(result["state"],status["state"]);assert_eq!(result["backend_available"],false);assert_eq!(result["backups_listed"],false);assert_eq!(result["backup_restore_available"],false);
        let manifest=json!({"schema":"archeaxis-core-backup-1","backup_id":ID,"filename":format!("{ID}.sqlite"),"sha256":SHA,"bytes":1024,"verified":true});
        let list=json!({"backups":[manifest.clone()],"unavailable_backups":[]});let ok=annotate_status(status.clone(),Some((200,&list))).unwrap();assert_eq!(ok["backups_listed"],true);assert_eq!(ok["backups"][0],format!("{ID}.sqlite"));
        let duplicate=json!({"backups":[manifest.clone(),manifest]});assert_eq!(annotate_status(status.clone(),Some((200,&duplicate))).unwrap()["backups_listed"],false);
        let empty=json!({"backups":[]});assert_eq!(annotate_status(status,Some((200,&empty))).unwrap()["backups_listed"],true);
    }
}
