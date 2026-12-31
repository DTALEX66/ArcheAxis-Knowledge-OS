use crate::{core_bridge,macos_host_session::Session};
use serde_json::{json,Value};
use sha2::{Digest,Sha256};
use base64::Engine;
const MAX_IMPORT_BYTES:usize=64*1024*1024;
fn import_bytes(encoded:&Value)->Result<Vec<u8>,String>{
    let text=encoded.as_str().ok_or("MAC_MATERIAL_PAYLOAD_INVALID")?;
    if text.len()>(MAX_IMPORT_BYTES+2)/3*4{return Err("MAC_MATERIAL_PAYLOAD_INVALID".into())}
    let bytes=base64::engine::general_purpose::STANDARD.decode(text).map_err(|_|"MAC_MATERIAL_PAYLOAD_INVALID")?;
    if bytes.len()>MAX_IMPORT_BYTES{return Err("MAC_MATERIAL_PAYLOAD_INVALID".into())}Ok(bytes)
}
fn source_id(id:&Value)->bool{id.as_str().is_some_and(|v|!v.is_empty()&&v.len()<=128&&v.bytes().all(|x|x.is_ascii_alphanumeric()||x==b'_'||x==b'-'))}
fn import_digest(payload:&Value)->Result<String,String>{
    let invalid="MAC_MATERIAL_PAYLOAD_INVALID";
    if !payload.as_object().is_some_and(|v|v.len()==1&&v.contains_key("body")){return Err(invalid.into())}
    let body=payload["body"].as_object().ok_or(invalid)?;
    if body.len()!=2||!body.contains_key("name")||!body.contains_key("content_base64"){return Err(invalid.into())}
    let name=body["name"].as_str().ok_or(invalid)?;
    if name.trim().is_empty()||name=="."||name==".."||name.len()>1024||name.chars().any(|c|c.is_control()||matches!(c,'/'|'\\'|':')){return Err(invalid.into())}
    Ok(format!("{:x}",Sha256::digest(import_bytes(&body["content_base64"])?)))
}
fn exact_original(session:&mut Session,source:&Value,digest:&str)->Result<(),String>{
    let unknown="MAC_MATERIAL_READBACK_UNCONFIRMED";
    if !source_id(source){return Err(unknown.into())}
    let reply=core_bridge::execute(session.port,&session.token,core_bridge::Request{operation:core_bridge::Operation::SourceOriginal,payload:json!({"source_id":source})}).map_err(|_|unknown)?;
    let bytes=import_bytes(&reply.body["content_base64"]).map_err(|_|unknown)?;
    if reply.status!=200||reply.body["source_id"]!=*source||reply.body["sha256"].as_str()!=Some(digest)||format!("{:x}",Sha256::digest(bytes))!=digest{return Err(unknown.into())}
    session.check_identity().map_err(|_|unknown.into())
}
pub(crate) fn supports(op:&core_bridge::Operation)->bool{
    use core_bridge::Operation::*; super::macos_host_session::read_only(op)||matches!(op,SourceImport|SourceOriginal)||crate::macos_notes::supports(op)
}
pub(crate) fn execute(session:&mut Session, request:core_bridge::Request)->Result<core_bridge::Reply,String>{
    use core_bridge::Operation::*;
    if crate::macos_notes::supports(&request.operation){return crate::macos_notes::execute(session,request)}
    if !supports(&request.operation){return Err("MAC_HOST_CAPABILITY_UNAVAILABLE".into())}
    let importing=matches!(request.operation,SourceImport);
    let original=matches!(request.operation,SourceOriginal);
    let digest=if importing{Some(import_digest(&request.payload)?)}else{None};
    if original&&(!request.payload.as_object().is_some_and(|p|p.len()==1)||!source_id(&request.payload["source_id"])){return Err("MAC_MATERIAL_PAYLOAD_INVALID".into())}
    session.check_identity()?;
    let reply=core_bridge::execute(session.port,&session.token,request)?;
    if let Some(digest)=digest{
        if (200..300).contains(&reply.status){
            if reply.body["sha256"].as_str()!=Some(digest.as_str())||!reply.body["duplicate"].is_boolean(){return Err("MAC_MATERIAL_READBACK_UNCONFIRMED".into())}
            exact_original(session,&reply.body["source_id"],&digest)?;
        }
    }
    session.check_identity()?;
    Ok(reply)
}
