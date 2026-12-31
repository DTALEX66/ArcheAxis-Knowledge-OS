//! Narrow host-owned, fixed-text provider probe contract; no IPC credential data.
//! Production remains unavailable until Core admission verifier and qualified
//! public-HTTPS native transport are bound. Generic Python never gets access.
use super::{target,Vault};
use std::time::{Duration,Instant};

#[derive(Clone,PartialEq,Eq)]
pub(crate) enum Auth { Bearer, AnthropicKey, GeminiKey }
/// Immutable original provider identity. Trusted Core verifier must validate
/// all these fields against the admitted current request, not a frontend flag.
pub(crate) struct Probe<'a> {
    pub workspace_id:&'a str, pub restore_epoch:&'a str, pub revision:u64,
    pub profile_id:&'a str, pub request_id:&'a str,
    pub endpoint:&'a str, pub model:&'a str, pub reference:&'a str, pub protocol:&'a str,
    pub auth:Auth, pub timeout:Duration, pub legacy:bool, pub parameters_present:bool,
}
/// Implemented only by an in-process trusted native Core binding; no
/// implementation is shipped with the Phase3 Host.
pub(crate) trait Admission {
    fn check(&self, probe:&Probe<'_>)->Result<(), &'static str>;
}
/// This value is deliberately not Debug, Clone, Serialize, or a platform IPC
/// type. The sender borrows bytes only for the single authorized call.
pub(crate) struct SecretHeader<'a> { pub kind:&'a Auth, pub value:&'a [u8] }
pub(crate) struct ProbeResponse { pub model:String, pub answer:String, pub finished:bool }
/// Sender must enforce existing Core destination/consent contract, public
/// HTTPS TLS and pinned public DNS, no proxy/redirect/fallback/retry, bounded
/// response/deadline, and return parsed provider result. Synthetic tests
/// provide an in-process implementation. No production sender is shipped.
pub(crate) trait NativeSender {
    // Pure narrow route validation before any Keychain read.
    fn preflight(&self, probe:&Probe<'_>)->Result<(), &'static str>;
    fn fixed_text_probe(&self, probe:&Probe<'_>, secret:SecretHeader<'_>, remaining:Duration,cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>;
}
struct Wipe(Vec<u8>);
impl Drop for Wipe { fn drop(&mut self){ self.0.fill(0); } }

fn lower_hex_id(s:&str)->bool { s.len()==32&&s.bytes().all(|b| b.is_ascii_digit()||(b'a'..=b'f').contains(&b)) }
fn token(s:&str)->bool { !s.is_empty()&&s.len()<=128&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-') }
fn guard(a:&impl Admission,p:&Probe<'_>,deadline:Instant,cancel:&impl Fn()->bool)->Result<Duration,&'static str>{
    if cancel(){return Err("PROVIDER_CANCELLED")}
    a.check(p).map_err(|e| match e {"MODEL_CONFIGURATION_CHANGED"=>"MODEL_CONFIGURATION_CHANGED","MODEL_PROBE_REQUEST_CONFLICT"=>"MODEL_PROBE_REQUEST_CONFLICT","PROVIDER_CANCELLED"=>"PROVIDER_CANCELLED","PROVIDER_TIMEOUT"=>"PROVIDER_TIMEOUT","PROVIDER_UNAVAILABLE"=>"PROVIDER_UNAVAILABLE",_=>"PROVIDER_CONSENT_REQUIRED"})?;
    if cancel(){return Err("PROVIDER_CANCELLED")}
    let left=deadline.checked_duration_since(Instant::now()).ok_or("PROVIDER_TIMEOUT")?;
    if left.is_zero(){return Err("PROVIDER_TIMEOUT")}
    Ok(left)
}
pub(crate) struct ProbeReceipt { pub profile_id:String, pub revision:u64, pub observed_model:String }
/// Implements true single-pass secret consumption with the existing Vault
/// contract. No native calls occur unless the caller supplies a qualified
/// verifier/sender pair; this function is not registered as a Tauri command.
pub(crate) fn execute_probe(p:&Probe<'_>,a:&impl Admission,v:&impl Vault,s:&impl NativeSender,cancel:impl Fn()->bool)->Result<ProbeReceipt,&'static str>{
    target(p.reference).map_err(|_|"PROVIDER_CREDENTIAL_UNAVAILABLE")?;
    if !lower_hex_id(p.workspace_id)||!(p.restore_epoch=="initial"||lower_hex_id(p.restore_epoch))
       ||p.revision==0||p.revision>(1u64<<53)-1||!token(p.profile_id)||!token(p.request_id)
       ||p.endpoint.len()>256||!p.endpoint.starts_with("https://")||p.endpoint.bytes().any(|b|b<=32||b>=127)
       ||p.model.is_empty()||p.model.len()>256||p.model.chars().any(char::is_control)
       ||!matches!((p.protocol,&p.auth),("openai-buffered"|"openai-responses",Auth::Bearer)|("anthropic",Auth::AnthropicKey)|("gemini",Auth::GeminiKey))
       ||p.timeout.is_zero()||p.timeout>Duration::from_secs(60){return Err("PROVIDER_INVALID_REQUEST")}
    // Full endpoint/model validation is the existing qualified Core admission
    // verifier's job; this narrow guard alone is not a network security gate.
    let deadline=Instant::now().checked_add(p.timeout).ok_or("PROVIDER_TIMEOUT")?;
    guard(a,p,deadline,&cancel)?;
    s.preflight(p).map_err(|e|match e{"PROVIDER_UNSUPPORTED"=>"PROVIDER_UNSUPPORTED","PROVIDER_INVALID_DESTINATION"=>"PROVIDER_INVALID_DESTINATION",_=>"PROVIDER_UNAVAILABLE"})?;
    let secret = Wipe(v.read(p.reference).map_err(|e|match e{
        "CREDENTIAL_CANCELLED"=>"PROVIDER_CANCELLED","CREDENTIAL_ACCESS_DENIED"=>"PROVIDER_CREDENTIAL_UNAVAILABLE",_=>"PROVIDER_CREDENTIAL_UNAVAILABLE"
    })?);
    if secret.0.is_empty()||secret.0.len()>2560||!secret.0.iter().all(|b|(33..=126).contains(b)){return Err("PROVIDER_CREDENTIAL_UNAVAILABLE")}
    let remaining=guard(a,p,deadline,&cancel)?;
    let reply=s.fixed_text_probe(p,SecretHeader{kind:&p.auth,value:&secret.0},remaining,&cancel).map_err(|e|match e {"PROVIDER_TIMEOUT"=>"PROVIDER_TIMEOUT","PROVIDER_CANCELLED"=>"PROVIDER_CANCELLED","PROVIDER_AUTH_FAILED"=>"PROVIDER_AUTH_FAILED","PROVIDER_FORBIDDEN"=>"PROVIDER_FORBIDDEN","PROVIDER_RESPONSE_LIMIT"=>"PROVIDER_RESPONSE_LIMIT","PROVIDER_INVALID_RESPONSE"=>"PROVIDER_INVALID_RESPONSE","PROVIDER_INVALID_DESTINATION"=>"PROVIDER_INVALID_DESTINATION","PROVIDER_PAYMENT_REQUIRED"=>"PROVIDER_PAYMENT_REQUIRED","PROVIDER_RATE_LIMITED"=>"PROVIDER_RATE_LIMITED","PROVIDER_UNAVAILABLE"=>"PROVIDER_UNAVAILABLE","PROVIDER_UNSUPPORTED"=>"PROVIDER_UNSUPPORTED","PROVIDER_CONTEXT_LIMIT"=>"PROVIDER_CONTEXT_LIMIT","PROVIDER_MODEL_MISMATCH"=>"PROVIDER_MODEL_MISMATCH",_=>"PROVIDER_NETWORK_FAILURE"})?;
    guard(a,p,deadline,&cancel)?;
    if reply.model!=p.model {return Err("PROVIDER_MODEL_MISMATCH")}
    if !reply.finished||reply.answer.trim()!="OK"{return Err("PROVIDER_INVALID_RESPONSE")}
    // No provider answer/body/headers or secret on the receipt. Refuse a
    // returned identity field containing the secret even if the request did too.
    if [p.profile_id.as_bytes(),reply.model.as_bytes()].iter().any(|field|field.windows(secret.0.len()).any(|x|x==secret.0)){return Err("PROVIDER_INVALID_RESPONSE")}
    Ok(ProbeReceipt{profile_id:p.profile_id.into(),revision:p.revision,observed_model:reply.model})
}

#[cfg(test)]
mod tests {
use super::*;use std::cell::Cell;
const REF:&str="aak_cred_0123456789abcdef0123456789abcdef";
fn request()->Probe<'static>{Probe{workspace_id:"0123456789abcdef0123456789abcdef",restore_epoch:"initial",revision:1,profile_id:"synthetic-profile",request_id:"synthetic-request",endpoint:"https://provider.invalid/v1",model:"synthetic-model",reference:REF,protocol:"openai-buffered",auth:Auth::Bearer,timeout:Duration::from_secs(2),legacy:true,parameters_present:false}}
struct Gate{calls:Cell<u32>,refuse_at:u32}
impl Admission for Gate {fn check(&self,p:&Probe<'_>)->Result<(),&'static str>{self.calls.set(self.calls.get()+1);let expected=request();if (p.workspace_id,p.restore_epoch,p.revision,p.profile_id,p.request_id,p.endpoint,p.model,p.reference,p.protocol,&p.auth,p.timeout)!=(expected.workspace_id,expected.restore_epoch,expected.revision,expected.profile_id,expected.request_id,expected.endpoint,expected.model,expected.reference,expected.protocol,&expected.auth,expected.timeout)||(p.legacy,p.parameters_present)!=(expected.legacy,expected.parameters_present)||self.calls.get()>=self.refuse_at{Err("not-admitted")}else{Ok(())}}}
struct MockVault {reads:Cell<u32>,failure:Option<&'static str>}
impl Vault for MockVault {
fn write(&self,_:&str,_:&[u8])->Result<(),&'static str>{panic!("no write")}
fn remove(&self,_:&str)->Result<(),&'static str>{panic!("no removal")}
fn read(&self,r:&str)->Result<Vec<u8>,&'static str>{assert_eq!(r,REF);self.reads.set(self.reads.get()+1);if let Some(e)=self.failure{Err(e)}else{Ok(b"synthetic-only-key".to_vec())}}
}
struct FakeProvider{calls:Cell<u32>,model:&'static str,answer:&'static str}
impl NativeSender for FakeProvider{
fn preflight(&self,_:&Probe<'_>)->Result<(),&'static str>{Ok(())}
fn fixed_text_probe(&self,p:&Probe<'_>,secret:SecretHeader<'_>,remaining:Duration,_cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>{
assert!(matches!(secret.kind,Auth::Bearer));assert_eq!(secret.value,b"synthetic-only-key");assert_eq!(p.endpoint,"https://provider.invalid/v1");assert!(remaining>Duration::ZERO);self.calls.set(self.calls.get()+1);
Ok(ProbeResponse{model:self.model.into(),answer:self.answer.into(),finished:true})
}}
fn inputs()->(Gate,MockVault,FakeProvider){(Gate{calls:Cell::new(0),refuse_at:99},MockVault{reads:Cell::new(0),failure:None},FakeProvider{calls:Cell::new(0),model:"synthetic-model",answer:"OK"})}
#[test]fn successful_synthetic_roundtrip(){let (g,v,s)=inputs();let r=execute_probe(&request(),&g,&v,&s,||false).unwrap();assert_eq!(r.profile_id,"synthetic-profile");assert_eq!(r.revision,1);assert_eq!(r.observed_model,"synthetic-model");assert_eq!((g.calls.get(),v.reads.get(),s.calls.get()),(3,1,1))}
#[test]fn denied_never_reads_or_sends(){let (mut g,v,s)=inputs();g.refuse_at=1;assert_eq!(execute_probe(&request(),&g,&v,&s,||false).err(),Some("PROVIDER_CONSENT_REQUIRED"));assert_eq!((v.reads.get(),s.calls.get()),(0,0))}
#[test]fn stale_after_read_never_sends(){let (mut g,v,s)=inputs();g.refuse_at=2;assert_eq!(execute_probe(&request(),&g,&v,&s,||false).err(),Some("PROVIDER_CONSENT_REQUIRED"));assert_eq!((v.reads.get(),s.calls.get()),(1,0))}
#[test]fn stale_after_send_never_publishes(){let (mut g,v,s)=inputs();g.refuse_at=3;assert_eq!(execute_probe(&request(),&g,&v,&s,||false).err(),Some("PROVIDER_CONSENT_REQUIRED"));assert_eq!((v.reads.get(),s.calls.get()),(1,1))}
#[test]fn user_cancel_and_missing_key_never_sends(){for (err,want) in [("CREDENTIAL_CANCELLED","PROVIDER_CANCELLED"),("CREDENTIAL_UNAVAILABLE","PROVIDER_CREDENTIAL_UNAVAILABLE")]{let (g,mut v,s)=inputs();v.failure=Some(err);assert_eq!(execute_probe(&request(),&g,&v,&s,||false).err(),Some(want));assert_eq!(s.calls.get(),0)}}
#[test]fn cancelled_before_admission_never_reads(){let (g,v,s)=inputs();assert_eq!(execute_probe(&request(),&g,&v,&s,||true).err(),Some("PROVIDER_CANCELLED"));assert_eq!((g.calls.get(),v.reads.get(),s.calls.get()),(0,0,0))}
#[test]fn wrong_model_or_secret_echo_no_receipt(){let (g,v,mut s)=inputs();s.model="other-model";assert_eq!(execute_probe(&request(),&g,&v,&s,||false).err(),Some("PROVIDER_MODEL_MISMATCH"));let (g,v,mut s)=inputs();s.answer="synthetic-only-key";assert_eq!(execute_probe(&request(),&g,&v,&s,||false).err(),Some("PROVIDER_INVALID_RESPONSE"))}
#[test]fn changed_admission_identity_never_reads(){let (g,v,s)=inputs();let mut p=request();p.model="other-model";assert_eq!(execute_probe(&p,&g,&v,&s,||false).err(),Some("PROVIDER_CONSENT_REQUIRED"));assert_eq!((v.reads.get(),s.calls.get()),(0,0))}
#[test]fn wrong_protocol_auth_never_reads(){let (g,v,s)=inputs();let mut p=request();p.protocol="anthropic";assert_eq!(execute_probe(&p,&g,&v,&s,||false).err(),Some("PROVIDER_INVALID_REQUEST"));assert_eq!((v.reads.get(),s.calls.get()),(0,0))}
#[test]fn foreign_reference_never_reads(){let (g,v,s)=inputs();let mut p=request();p.reference="foreign-credential";assert_eq!(execute_probe(&p,&g,&v,&s,||false).err(),Some("PROVIDER_CREDENTIAL_UNAVAILABLE"));assert_eq!((g.calls.get(),v.reads.get(),s.calls.get()),(0,0,0))}
}
