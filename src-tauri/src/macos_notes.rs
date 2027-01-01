//! Local source-free note and its existing durable journal. No generic mutation surface.
use crate::{core_bridge::{self,Operation,Request,Reply},macos_host_session::Session};
use serde_json::{json,Value};
use sha2::{Digest,Sha256};
const INVALID:&str="MAC_NOTE_CONTRACT_INVALID";
const UNKNOWN:&str="MAC_NOTE_READBACK_UNCONFIRMED";
fn fields(v:&Value,names:&[&str])->bool{v.as_object().is_some_and(|o|o.len()==names.len()&&names.iter().all(|k|o.contains_key(*k)))}
fn id(v:&Value)->bool{v.as_str().is_some_and(|s|!s.is_empty()&&s.len()<=128&&s.bytes().all(|x|x.is_ascii_alphanumeric()||x==b'_'||x==b'-'))}
fn sha(v:&Value)->bool{v.as_str().is_some_and(|s|s.len()==64&&s.bytes().all(|x|x.is_ascii_digit()||(b'a'..=b'f').contains(&x)))}
fn note_id(s:&str)->bool{s.strip_prefix("doc_req_").is_some_and(|v|sha(&json!(v)))}
fn editor(v:&Value)->bool{
    if !fields(v,&["type","content"])||v["type"]!="doc"{return false}
    let Some(blocks)=v["content"].as_array().filter(|x|!x.is_empty()&&x.len()<=1024)else{return false};
    blocks.iter().all(|b|{
        if !(fields(b,&["type","attrs"])||fields(b,&["type","attrs","content"]))||b["type"]!="paragraph"||!fields(&b["attrs"],&["block_id"])||!id(&b["attrs"]["block_id"]){return false}
        if b.get("content").is_none(){return true}
        b["content"].as_array().is_some_and(|inlines|inlines.len()<=1024&&inlines.iter().all(|t|{
            if !(fields(t,&["type","text"])||fields(t,&["type","text","marks"]))||t["type"]!="text"||!t["text"].as_str().is_some_and(|x|!x.is_empty()&&x.len()<=65536){return false}
            t.get("marks").is_none()||t["marks"].as_array().is_some_and(|marks|marks.len()<=8&&marks.iter().all(|m|fields(m,&["type"])&&matches!(m["type"].as_str(),Some("bold"|"italic"|"strike"|"code"|"underline"))))
        }))
    })
}
fn note_intent(v:&Value)->bool{
    fields(v,&["create_request_id","title","editor_json"])&&id(&v["create_request_id"])
    &&v["create_request_id"].as_str().is_some_and(|s|s.starts_with("note_"))
    &&v["title"].as_str().is_some_and(|s|!s.trim().is_empty()&&s.len()<=1024)&&editor(&v["editor_json"])
}
fn id_for(v:&Value)->Result<String,String>{
    if !note_intent(v){return Err(INVALID.into())}
    Ok(format!("doc_req_{:x}",Sha256::digest(v["create_request_id"].as_str().ok_or(INVALID)?.as_bytes())))
}
fn call(s:&mut Session,op:Operation,p:Value)->Result<Reply,String>{s.check_identity()?;let r=core_bridge::execute(s.port,&s.token,Request{operation:op,payload:p})?;s.check_identity()?;Ok(r)}
fn read(s:&mut Session)->Result<Value,String>{
    let r=call(s,Operation::UiStateRead,json!({}))?;
    if r.status!=200||r.body["state_revision"].as_u64().is_none()||r.body["recovery_requires_confirmation"]!=false||!r.body["state"].is_object(){return Err(INVALID.into())}Ok(r.body)
}
fn basis(b:&Value,r:&Value)->bool{["workspace_id","restore_epoch","state_revision"].iter().all(|k|b[*k]==r[*k])}
fn pinned(s:&mut Session,id:&str,version:u64)->Result<Value,String>{
    let r=call(s,Operation::DocumentVersion,json!({"document_id":id,"version":version}))?;
    if r.status!=200||!ordinary(&r.body,id,version){return Err(INVALID.into())}Ok(r.body)
}
fn ordinary(v:&Value,id:&str,version:u64)->bool{
    note_id(id)&&v["document_id"].as_str()==Some(id)&&v["version"].as_u64()==Some(version)&&v["source_id"].is_null()&&v["source_revision"].is_null()&&sha(&v["content_sha256"])&&editor(&v["editor_json"])
}
fn doc(s:&mut Session,id:&str)->Result<Value,String>{
    let r=call(s,Operation::DocumentGet,json!({"document_id":id}))?;
    let version=r.body["version"].as_u64().ok_or(INVALID)?;
    if r.status!=200||!ordinary(&r.body,id,version){return Err(INVALID.into())}Ok(r.body)
}
fn valid_journal_draft(v:&Value)->bool{fields(v,&["base_version","editor_json"])&&v["base_version"].as_u64().is_some_and(|x|x>0)&&editor(&v["editor_json"])}
fn note_saved(s:&mut Session,intent:&Value)->Result<Value,String>{
    let id=id_for(intent)?;let r=pinned(s,&id,1)?;
    if r["title"]!=intent["title"]||r["editor_json"]!=intent["editor_json"]{return Err(INVALID.into())}Ok(r)
}
fn write_state(s:&mut Session,b:&Value,r:&Value)->Result<Value,String>{
    if !fields(b,&["workspace_id","restore_epoch","state_revision","state"])||!basis(b,r){return Err(INVALID.into())}
    let old=r["state"].as_object().ok_or(INVALID)?;let new=b["state"].as_object().ok_or(INVALID)?;
    let mutable=["drafts","opened_documents","active_document","page_id","pending_original"];
    for k in old.keys().chain(new.keys()){if !mutable.contains(&k.as_str())&&old.get(k)!=new.get(k){return Err(INVALID.into())}}
    let old_pending=&r["state"]["pending_original"];let pending=&b["state"]["pending_original"];
    if pending!=old_pending{
        if old_pending.is_null()&&note_intent(pending){}else if pending.is_null()&&note_intent(old_pending){note_saved(s,old_pending)?;}else{return Err(INVALID.into())}
    }
    let prior=r["state"]["drafts"].as_object().ok_or(INVALID)?;let drafts=b["state"]["drafts"].as_object().ok_or(INVALID)?;
    // Only an independently verified clear-saved operation may remove drafts.
    for (key,value) in prior{if !drafts.contains_key(key){return Err(INVALID.into())}if drafts[key]!=*value&&!valid_journal_draft(&drafts[key]){return Err(INVALID.into())}}
    for (key,value) in drafts{if prior.get(key)==Some(value){continue}if !note_id(key)||!valid_journal_draft(value)||doc(s,key)?["version"]!=value["base_version"]{return Err(INVALID.into())}}
    // Preserve old non-note destinations; admit newly added ordinary notes only.
    let old_open=r["state"]["opened_documents"].as_array().ok_or(INVALID)?;let new_open=b["state"]["opened_documents"].as_array().ok_or(INVALID)?;
    for v in new_open{if !old_open.contains(v){let key=v.as_str().ok_or(INVALID)?;doc(s,key)?;}}
    for v in old_open{if !new_open.contains(v)&&!v.as_str().is_some_and(note_id){return Err(INVALID.into())}}
    let active=&b["state"]["active_document"];
    if active!=&r["state"]["active_document"]&&!active.is_null(){if !new_open.contains(active){return Err(INVALID.into())}doc(s,active.as_str().ok_or(INVALID)?)?;}
    // Page identity remains Core schema governed; no arbitrary position or file path.
    let page=&b["state"]["page_id"];
    if page!=&r["state"]["page_id"]&&!page.is_null()&&!page.as_str().is_some_and(|v|matches!(v,"01"|"02"|"03"|"20"|"23")){return Err(INVALID.into())}
    Ok(b["state"].clone())
}
fn verify_journal(s:&mut Session,reply:&Reply,before:&Value,expected:&Value)->Result<(),String>{
    let after=read(s).map_err(|_|UNKNOWN)?;
    if after["state_revision"].as_u64()!=before["state_revision"].as_u64().and_then(|v|v.checked_add(1))
      ||after["state"]!=*expected||after!=reply.body{return Err(UNKNOWN.into())}Ok(())
}
pub(crate) fn supports(op:&Operation)->bool{matches!(op,Operation::DocumentCreate|Operation::DocumentDraft|Operation::DocumentVersion|Operation::UiStateWrite|Operation::UiStateClearSaved)}
pub(crate) fn execute(s:&mut Session,req:Request)->Result<Reply,String>{
    let Request{operation,payload}=req;
    if matches!(operation,Operation::DocumentVersion){
        if !fields(&payload,&["document_id","version"])||!payload["document_id"].as_str().is_some_and(note_id)||payload["version"].as_u64().is_none(){return Err(INVALID.into())}
        return call(s,operation,payload)
    }
    let r=read(s)?;
    let b=&payload["body"];
    match operation {
        Operation::DocumentCreate=>{
            if !fields(&payload,&["body"])||!note_intent(b)||b!=&r["state"]["pending_original"]{return Err(INVALID.into())}
            let reply=call(s,operation,payload.clone())?;
            if (200..300).contains(&reply.status){let saved=note_saved(s,b).map_err(|_|UNKNOWN)?;if saved!=reply.body{return Err(UNKNOWN.into())}}Ok(reply)
        },
        Operation::DocumentDraft=>{
            let key=payload["document_id"].as_str().filter(|v|note_id(v)).ok_or(INVALID)?;
            if !fields(&payload,&["document_id","body"])||!fields(b,&["expected_version","editor_json"])||!editor(&b["editor_json"]){return Err(INVALID.into())}
            let base=b["expected_version"].as_u64().filter(|v|*v>0).ok_or(INVALID)?;
            if r["state"]["drafts"][key]!=json!({"base_version":base,"editor_json":b["editor_json"]})||doc(s,key)?["version"].as_u64()!=Some(base){return Err(INVALID.into())}
            let reply=call(s,operation,payload.clone())?;if (200..300).contains(&reply.status){
                let saved=pinned(s,key,base.checked_add(1).ok_or(INVALID)?).map_err(|_|UNKNOWN)?;
                if saved["editor_json"]!=b["editor_json"]||saved!=reply.body{return Err(UNKNOWN.into())}
            }Ok(reply)
        },
        Operation::UiStateWrite=>{
            if !fields(&payload,&["body"]){return Err(INVALID.into())}
            let expected=write_state(s,b,&r)?;let reply=call(s,operation,payload)?;
            if (200..300).contains(&reply.status){verify_journal(s,&reply,&r,&expected)?}Ok(reply)
        },
        Operation::UiStateClearSaved=>{
            if !fields(&payload,&["body"])||!fields(b,&["workspace_id","restore_epoch","state_revision","document_id","base_version","content_sha256","saved_version"])||!basis(b,&r){return Err(INVALID.into())}
            let key=b["document_id"].as_str().filter(|v|note_id(v)).ok_or(INVALID)?;
            let draft=&r["state"]["drafts"][key];let base=b["base_version"].as_u64().ok_or(INVALID)?;let saved=b["saved_version"].as_u64().ok_or(INVALID)?;
            if !valid_journal_draft(draft)||draft["base_version"].as_u64()!=Some(base)||base.checked_add(1)!=Some(saved)||!sha(&b["content_sha256"])||b["content_sha256"]!=r["draft_digests"][key]{return Err(INVALID.into())}
            if pinned(s,key,saved)?["editor_json"]!=draft["editor_json"]{return Err(INVALID.into())}
            let mut expected=r["state"].clone();expected["drafts"].as_object_mut().ok_or(INVALID)?.remove(key);
            let reply=call(s,operation,payload)?;if (200..300).contains(&reply.status){verify_journal(s,&reply,&r,&expected)?}Ok(reply)
        },
        _=>Err(INVALID.into()),
    }
}
