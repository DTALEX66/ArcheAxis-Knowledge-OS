//! Narrow native Host-only client of existing authenticated Core launch session.
//! No Tauri command or generic bridge route; Phase3/4 host remains unavailable
//! until signed Core/Host qualification. No model key crosses this RPC.
use super::{Vault,NativeVault,native_provider::{Admission,Auth,Probe,NativeSender,execute_probe},native_provider_transport::NativeHttps};
use reqwest::blocking::Client;
use serde::{Deserialize,Serialize,de::DeserializeOwned};
use serde_json::{Value,json};
use sha2::{Digest,Sha256};
use std::{cell::Cell,io::Read,time::{Duration,Instant}};

#[derive(Deserialize,Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SavedProbe{
    workspace_id:String,restore_epoch:String,revision:u64,profile_id:String,operation:String,request_id:String,
    external_confirmed:bool,usage_confirmed:bool,#[serde(default,skip_serializing_if="Option::is_none")] feature:Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Grant{
    operation_id:String,request_id:String,workspace_id:String,restore_epoch:String,revision:u64,profile_id:String,
    endpoint:String,model:String,credential_ref:String,timeout_ms:u64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StageAck{authorized:bool,stage:u8,remaining_ms:u64}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StatusAck{active:bool,remaining_ms:u64}
#[derive(Deserialize,Serialize)]
#[serde(deny_unknown_fields)]
struct Receipt{operation:String,profile_id:String,revision:u64,status:String,models:Vec<String>,observed_model:String,usage:Option<Value>}
#[derive(Clone,Copy)]
enum Action{Begin,Check,Status,Finish}
impl Action{fn path(self)->&'static str{match self{
    Self::Begin=>"/api/v1/native-host/model-probe/begin",
    Self::Check=>"/api/v1/native-host/model-probe/check",
    Self::Status=>"/api/v1/native-host/model-probe/status",
    Self::Finish=>"/api/v1/native-host/model-probe/finish",
}}}
fn allowed(code:&str)->&'static str {match code{
    "MODEL_CONFIGURATION_CHANGED"=>"MODEL_CONFIGURATION_CHANGED",
    "MODEL_PROBE_REQUEST_CONFLICT"=>"MODEL_PROBE_REQUEST_CONFLICT",
    "machine_answer_disabled"=>"machine_answer_disabled",
    "PROVIDER_INVALID_REQUEST"=>"PROVIDER_INVALID_REQUEST",
    "PROVIDER_CONSENT_REQUIRED"=>"PROVIDER_CONSENT_REQUIRED",
    "PROVIDER_CREDENTIAL_UNAVAILABLE"=>"PROVIDER_CREDENTIAL_UNAVAILABLE",
    "PROVIDER_UNSUPPORTED"=>"PROVIDER_UNSUPPORTED",
    "PROVIDER_CANCELLED"=>"PROVIDER_CANCELLED",
    "PROVIDER_TIMEOUT"=>"PROVIDER_TIMEOUT",
    "PROVIDER_BUSY"=>"PROVIDER_BUSY",
    "PROVIDER_RESPONSE_LIMIT"=>"PROVIDER_RESPONSE_LIMIT",
    "PROVIDER_INVALID_RESPONSE"=>"PROVIDER_INVALID_RESPONSE",
    "PROVIDER_MODEL_MISMATCH"=>"PROVIDER_MODEL_MISMATCH",
    "PROVIDER_INVALID_DESTINATION"=>"PROVIDER_INVALID_DESTINATION",
    "PROVIDER_AUTH_FAILED"=>"PROVIDER_AUTH_FAILED",
    "PROVIDER_FORBIDDEN"=>"PROVIDER_FORBIDDEN",
    "PROVIDER_PAYMENT_REQUIRED"=>"PROVIDER_PAYMENT_REQUIRED",
    "PROVIDER_RATE_LIMITED"=>"PROVIDER_RATE_LIMITED",
    "PROVIDER_CONTEXT_LIMIT"=>"PROVIDER_CONTEXT_LIMIT",
    "PROVIDER_NETWORK_FAILURE"=>"PROVIDER_NETWORK_FAILURE",
    _=>"PROVIDER_UNAVAILABLE",
}}
struct Rpc{client:Client,port:u16,token:reqwest::header::HeaderValue}
impl Rpc{
    fn new(port:u16,token:&str)->Result<Self,&'static str>{
        if port==0||token.len()!=64||!token.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){return Err("PROVIDER_UNAVAILABLE")}
        let mut header=reqwest::header::HeaderValue::from_str(token).map_err(|_|"PROVIDER_UNAVAILABLE")?;header.set_sensitive(true);
        let client=Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).retry(reqwest::retry::never()).connect_timeout(Duration::from_millis(300)).build().map_err(|_|"PROVIDER_UNAVAILABLE")?;
        Ok(Self{client,port,token:header})
    }
    fn call<T:DeserializeOwned>(&self,action:Action,body:&impl Serialize,timeout:Duration)->Result<T,&'static str>{
        if timeout.is_zero(){return Err("PROVIDER_TIMEOUT")}
        let payload=serde_json::to_vec(body).map_err(|_|"PROVIDER_INVALID_REQUEST")?;
        if payload.len()>2048{return Err("PROVIDER_INVALID_REQUEST")}
        let response=self.client.post(format!("http://127.0.0.1:{}{}",self.port,action.path()))
            .header("X-ArcheAxis-Launch-Token",self.token.clone()).header("Content-Type","application/json")
            .timeout(timeout).body(payload).send().map_err(|e|if e.is_timeout(){"PROVIDER_TIMEOUT"}else{"PROVIDER_UNAVAILABLE"})?;
        let status=response.status();let mut bytes=Vec::new();response.take(4097).read_to_end(&mut bytes).map_err(|_|"PROVIDER_UNAVAILABLE")?;
        if bytes.len()>4096{return Err("PROVIDER_RESPONSE_LIMIT")}
        if !status.is_success(){
            let parsed:Value=serde_json::from_slice(&bytes).unwrap_or(Value::Null);
            return Err(allowed(parsed["error"].as_str().unwrap_or_default()))
        }
        serde_json::from_slice(&bytes).map_err(|_|"PROVIDER_INVALID_RESPONSE")
    }
}
fn token(v:&str)->bool{!v.is_empty()&&v.len()<=128&&v.bytes().all(|b|b.is_ascii_alphanumeric()||b"_-".contains(&b))}
fn grant_matches(g:&Grant,request:&SavedProbe)->bool{
    g.operation_id==format!("model_probe_{:x}",Sha256::digest(request.request_id.as_bytes()))
    &&g.request_id==request.request_id&&g.workspace_id==request.workspace_id&&g.restore_epoch==request.restore_epoch&&g.revision==request.revision&&g.profile_id==request.profile_id&&g.timeout_ms>0&&g.timeout_ms<=60000
}
struct Authority<'a>{rpc:&'a Rpc,grant:&'a Grant,next_stage:Cell<u8>,deadline:Instant}
impl Authority<'_>{
    fn remaining(&self)->Result<Duration,&'static str>{
        let d=self.deadline.checked_duration_since(Instant::now()).ok_or("PROVIDER_TIMEOUT")?;if d.is_zero(){Err("PROVIDER_TIMEOUT")}else{Ok(d)}
    }
    fn id(&self)->Value{json!({"operation_id":self.grant.operation_id,"request_id":self.grant.request_id})}
    fn status(&self)->bool{
        self.remaining().ok().and_then(|r|self.rpc.call::<StatusAck>(Action::Status,&self.id(),r.min(Duration::from_millis(200))).ok()).is_some_and(|ack|ack.active&&ack.remaining_ms>0)
    }
}
impl Admission for Authority<'_>{
    fn check(&self,p:&Probe<'_>)->Result<(),&'static str>{
        let g=self.grant;
        if p.workspace_id!=g.workspace_id||p.restore_epoch!=g.restore_epoch||p.revision!=g.revision||p.profile_id!=g.profile_id||p.request_id!=g.request_id||p.endpoint!=g.endpoint||p.model!=g.model||p.reference!=g.credential_ref||p.protocol!="openai-buffered"||!matches!(p.auth,Auth::Bearer)||!p.legacy||p.parameters_present||p.timeout!=Duration::from_millis(g.timeout_ms){return Err("MODEL_CONFIGURATION_CHANGED")}
        let stage=self.next_stage.get();if !(1..=3).contains(&stage){return Err("MODEL_PROBE_REQUEST_CONFLICT")}
        let ack:StageAck=self.rpc.call(Action::Check,&json!({"operation_id":g.operation_id,"request_id":g.request_id,"stage":stage}),self.remaining()?.min(Duration::from_millis(800)))?;
        if !ack.authorized||ack.stage!=stage||ack.remaining_ms==0{return Err("PROVIDER_CONSENT_REQUIRED")}
        self.next_stage.set(stage+1);Ok(())
    }
}
pub(crate) fn run_native_probe(port:u16,launch_token:&str,input:SavedProbe,exit:impl Fn()->bool)->Result<Value,&'static str>{
    let rpc=Rpc::new(port,launch_token)?;
    run_with(&rpc,input,&NativeVault,&NativeHttps,exit)
}
fn run_with(rpc:&Rpc,input:SavedProbe,vault:&impl Vault,sender:&impl NativeSender,exit:impl Fn()->bool)->Result<Value,&'static str>{
    if exit(){return Err("PROVIDER_CANCELLED")}
    if !token(&input.request_id)||!token(&input.profile_id)||input.revision==0||input.operation!="inference"||input.feature.as_deref().unwrap_or("text")!="text"||!input.external_confirmed||!input.usage_confirmed{return Err("PROVIDER_INVALID_REQUEST")}
    // Exactly one durable claim attempt. A lost begin/finish reply is UNKNOWN,
    // never retried and never treated as successful.
    let g:Grant=rpc.call(Action::Begin,&input,Duration::from_secs(3))?;
    if !grant_matches(&g,&input){return Err("PROVIDER_INVALID_RESPONSE")}
    let deadline=Instant::now()+Duration::from_millis(g.timeout_ms);
    let authority=Authority{rpc,grant:&g,next_stage:Cell::new(1),deadline};
    let p=Probe{workspace_id:&g.workspace_id,restore_epoch:&g.restore_epoch,revision:g.revision,profile_id:&g.profile_id,request_id:&g.request_id,endpoint:&g.endpoint,model:&g.model,reference:&g.credential_ref,protocol:"openai-buffered",auth:Auth::Bearer,timeout:Duration::from_millis(g.timeout_ms),legacy:true,parameters_present:false};
    // Core's existing cancel registry is polled, including mid-transport.
    // Loss of the private RPC or authority is fail closed, never retry send.
    let last=Cell::new(None::<Instant>);let stop=Cell::new(false);
    let cancel=||{
        if stop.get()||exit()||Instant::now()>=deadline{return true}
        let now=Instant::now();
        if last.get().is_none_or(|t|now.duration_since(t)>=Duration::from_millis(100)){
            last.set(Some(now));if !authority.status(){stop.set(true);return true}
        }
        false
    };
    let local=execute_probe(&p,&authority,vault,sender,cancel);
    let outcome=match &local{Ok(r)=>json!({"status":"success","observed_model":r.observed_model}),Err(e)=>json!({"status":"failure","code":allowed(e)})};
    // Always attempt one terminal Core receipt; do not use local success
    // if Core rejects publication, the claim expires, or the response is lost.
    let result:Receipt=rpc.call(Action::Finish,&json!({"operation_id":g.operation_id,"request_id":g.request_id,"outcome":outcome}),Duration::from_secs(3))?;
    if local.is_err(){return Err("PROVIDER_INVALID_RESPONSE")}
    if result.operation!="inference"||result.profile_id!=g.profile_id||result.revision!=g.revision||result.status!="INFERENCE_PASSED"||!result.models.is_empty()||result.observed_model!=g.model||result.usage.is_some(){return Err("PROVIDER_INVALID_RESPONSE")}
    serde_json::to_value(result).map_err(|_|"PROVIDER_INVALID_RESPONSE")
}
#[cfg(all(test,aaos_synthetic_tls))]
mod tests{
 use super::*;
 use super::super::native_provider::{SecretHeader,ProbeResponse};
 use super::super::native_provider_transport::admission_fixture_roundtrip;
 use crate::runtime::{fixture,TEST_TOKEN};
 fn input(id:&str)->SavedProbe{SavedProbe{workspace_id:"0123456789abcdef0123456789abcdef".into(),restore_epoch:"initial".into(),revision:1,profile_id:"synthetic-profile".into(),operation:"inference".into(),request_id:id.into(),external_confirmed:true,usage_confirmed:true,feature:None}}
 struct MockVault<'a>{reads:Cell<u32>,on_read:Option<&'a dyn Fn()>}
 impl Vault for MockVault<'_>{
  fn read(&self,r:&str)->Result<Vec<u8>,&'static str>{assert_eq!(r,"aak_cred_0123456789abcdef0123456789abcdef");self.reads.set(self.reads.get()+1);if let Some(f)=self.on_read{f()}Ok(b"synthetic-only-key".to_vec())}
  fn write(&self,_:&str,_:&[u8])->Result<(),&'static str>{panic!("unexpected write")}
  fn remove(&self,_:&str)->Result<(),&'static str>{panic!("unexpected deletion")}
 }
 struct FixtureSender{calls:Cell<u32>,path:&'static str}
 impl NativeSender for FixtureSender{
  fn preflight(&self,p:&Probe<'_>)->Result<(),&'static str>{assert!(p.legacy&&p.protocol=="openai-buffered"&&!p.parameters_present);Ok(())}
  fn fixed_text_probe(&self,p:&Probe<'_>,secret:SecretHeader<'_>,remaining:Duration,cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>{
   assert!(matches!(secret.kind,Auth::Bearer));self.calls.set(self.calls.get()+1);admission_fixture_roundtrip(self.path,p.model,secret.value,remaining,cancel)
  }
 }
 fn base()->(MockVault<'static>,FixtureSender){(MockVault{reads:Cell::new(0),on_read:None},FixtureSender{calls:Cell::new(0),path:"native-authorized"})}
 #[test] fn actual_rpc_core_route_vault_tls_single_terminal(){
  let f=fixture(5,true);let rpc=Rpc::new(f.port,TEST_TOKEN).unwrap();let (v,s)=base();let out=run_with(&rpc,input("rpc-success"),&v,&s,||false).unwrap();assert_eq!(out["status"],"INFERENCE_PASSED");assert_eq!((v.reads.get(),s.calls.get(),f.claims(),f.receipts(),f.permits()),(1,1,1,1,0));
  assert_eq!(run_with(&rpc,input("rpc-success"),&v,&s,||false).err(),Some("MODEL_PROBE_REQUEST_CONFLICT"));assert_eq!((v.reads.get(),s.calls.get(),f.receipts()),(1,1,1));
 }
 #[test] fn auth_or_extension_absent_no_claim_read_or_send(){
  for (protected,key) in [(true,"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"),(false,TEST_TOKEN)]{
   let f=fixture(5,protected);let rpc=Rpc::new(f.port,key).unwrap();let (v,s)=base();assert!(run_with(&rpc,input("rpc-denied"),&v,&s,||false).is_err());assert_eq!((f.claims(),v.reads.get(),s.calls.get()),(0,0,0));
  }
 }
 #[test] fn no_consent_no_read_or_send(){let f=fixture(5,true);let rpc=Rpc::new(f.port,TEST_TOKEN).unwrap();let (v,s)=base();let mut i=input("rpc-no-consent");i.external_confirmed=false;assert!(run_with(&rpc,i,&v,&s,||false).is_err());assert_eq!((f.claims(),v.reads.get(),s.calls.get()),(0,0,0))}
 #[test] fn changed_profile_after_vault_before_tls_withholds(){
  let f=fixture(5,true);let rpc=Rpc::new(f.port,TEST_TOKEN).unwrap();let change=||f.revise();let v=MockVault{reads:Cell::new(0),on_read:Some(&change)};let s=FixtureSender{calls:Cell::new(0),path:"native-authorized"};
  assert!(run_with(&rpc,input("rpc-changed"),&v,&s,||false).is_err());assert_eq!((v.reads.get(),s.calls.get(),f.claims(),f.receipts(),f.permits()),(1,0,1,0,0))
 }
 #[test] fn stage_skip_and_early_success_cannot_publish(){
  let f=fixture(5,true);let rpc=Rpc::new(f.port,TEST_TOKEN).unwrap();let g:Grant=rpc.call(Action::Begin,&input("rpc-early"),Duration::from_secs(2)).unwrap();
  let make_stage=|stage|json!({"operation_id":g.operation_id,"request_id":g.request_id,"stage":stage});
  assert_eq!(rpc.call::<StageAck>(Action::Check,&make_stage(2),Duration::from_secs(2)).err(),Some("MODEL_PROBE_REQUEST_CONFLICT"));
  assert_eq!(rpc.call::<StageAck>(Action::Check,&make_stage(1),Duration::from_secs(2)).unwrap().stage,1);
  assert_eq!(rpc.call::<StageAck>(Action::Check,&make_stage(1),Duration::from_secs(2)).err(),Some("MODEL_PROBE_REQUEST_CONFLICT"));
  let finish=json!({"operation_id":g.operation_id,"request_id":g.request_id,"outcome":{"status":"success","observed_model":"synthetic-model"}});
  assert_eq!(rpc.call::<Receipt>(Action::Finish,&finish,Duration::from_secs(2)).err(),Some("PROVIDER_INVALID_RESPONSE"));assert_eq!(f.receipts(),1);
  assert_eq!(rpc.call::<Receipt>(Action::Finish,&finish,Duration::from_secs(2)).err(),Some("MODEL_PROBE_REQUEST_CONFLICT"));assert_eq!((f.receipts(),f.permits()),(1,0));
 }
 #[test] fn core_cancel_during_real_tls_no_success(){
  let f=fixture(5,true);let rpc=Rpc::new(f.port,TEST_TOKEN).unwrap();let v=MockVault{reads:Cell::new(0),on_read:None};let s=FixtureSender{calls:Cell::new(0),path:"slow"};
  let result=std::thread::scope(|scope|{scope.spawn(||{std::thread::sleep(Duration::from_millis(220));f.cancel("rpc-cancel");});run_with(&rpc,input("rpc-cancel"),&v,&s,||false)});
  assert_eq!(result.err(),Some("PROVIDER_CANCELLED"));assert_eq!((f.receipts(),f.permits()),(1,0));
 }
 #[test] fn expired_core_slot_never_returns_success(){
  let f=fixture(1,true);let rpc=Rpc::new(f.port,TEST_TOKEN).unwrap();let v=MockVault{reads:Cell::new(0),on_read:None};let s=FixtureSender{calls:Cell::new(0),path:"slow"};
  assert!(run_with(&rpc,input("rpc-expired"),&v,&s,||false).is_err());
  std::thread::sleep(Duration::from_millis(100));assert_eq!((f.claims(),f.receipts(),f.permits()),(1,1,0));
 }
}
