//! Unpublished native Host transport, restricted to Core legacy buffered text probe.
//! Uses system libcurl C shim; does not open Keychain or grant Core authority.
use super::native_provider::{Auth,NativeSender,Probe,ProbeResponse,SecretHeader};
use serde::de::{self,Visitor,MapAccess,SeqAccess,Deserialize};
use serde_json::{Value,json};
use std::{ffi::{CString,c_char,c_int,c_long,c_void},net::{IpAddr,SocketAddr,ToSocketAddrs},sync::{OnceLock,mpsc,atomic::{AtomicUsize,Ordering}},time::{Duration,Instant},thread};
use url::Url;

const CAP:usize=1048576;
const INVALID:&str="PROVIDER_INVALID_DESTINATION";
const NET:&str="PROVIDER_NETWORK_FAILURE";
const TIMEOUT:&str="PROVIDER_TIMEOUT";
const CANCELLED:&str="PROVIDER_CANCELLED";
type CancelFn=unsafe extern "C" fn(*mut c_void)->c_int;
unsafe extern "C" {
    fn aaos_curl_init()->c_int;
    fn aaos_https_post(url:*const c_char,pin:*const c_char,auth:*const c_char,input:*const u8,input_len:usize,timeout_ms:c_long,output:*mut u8,cap:usize,out_len:*mut usize,cancel:CancelFn,ctx:*mut c_void,#[cfg(aaos_synthetic_tls)] test_ca:*const c_char)->c_int;
}
static INIT:OnceLock<bool>=OnceLock::new();
static DNS_JOBS:AtomicUsize=AtomicUsize::new(0);
fn bounded_remaining(deadline:Instant)->Result<Duration,&'static str>{
    let left=deadline.checked_duration_since(Instant::now()).ok_or(TIMEOUT)?;
    if left.is_zero(){Err(TIMEOUT)}else{Ok(left)}
}
fn cancel_check(cancel:&dyn Fn()->bool)->Result<(),&'static str>{if cancel(){Err(CANCELLED)}else{Ok(())}}
fn validated_endpoint(s:&str)->Result<(String,String),&'static str>{
    if s.len()>256||!s.is_ascii()||!s.starts_with("https://")||s.ends_with('/')||s.bytes().any(|b|b<=32||b>=127||b"@\\%?#".contains(&b)){return Err(INVALID)}
    let raw=&s[8..];let (authority,path)=raw.split_once('/').map(|(a,p)|(a,Some(p))).unwrap_or((raw,None));
    let parsed=Url::parse(s).map_err(|_|INVALID)?;
    let host=parsed.host_str().ok_or(INVALID)?;
    if parsed.scheme()!="https"||!parsed.username().is_empty()||parsed.password().is_some()||parsed.port_or_known_default()!=Some(443)
      ||(authority!=host&&authority!=format!("{host}:443"))||host.len()>253||host.parse::<IpAddr>().is_ok(){return Err(INVALID)}
    let labels:Vec<_>=host.split('.').collect();let tld=labels.last().copied().unwrap_or_default();
    if labels.len()<2||tld.len()<2||tld.len()>63||!tld.bytes().all(|b|b.is_ascii_lowercase())
       ||["lan","home","arpa","test","invalid","example","onion","local","internal","localhost"].contains(&tld)
       ||["example.com","example.org","example.net"].contains(&host){return Err(INVALID)}
    if labels.iter().any(|l|l.is_empty()||l.len()>63||l.starts_with('-')||l.ends_with('-')||!l.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||b==b'-')){return Err(INVALID)}
    if path.is_some_and(|p|p.split('/').any(|part|part.is_empty()||!part.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-'))){return Err(INVALID)}
    Ok((host.into(),format!("{s}/chat/completions")))
}
fn public_address(ip:IpAddr)->bool{
    match ip{
        IpAddr::V4(v)=>{let [a,b,c,_]=v.octets();
            !(a==0||a==10||a==127||a>=224||(a==100&&(64..=127).contains(&b))||(a==169&&b==254)||(a==172&&(16..=31).contains(&b))
              ||(a==192&&((b==0&&c==0)||(b==0&&c==2)||(b==88&&c==99)||b==168))||(a==198&&(b==18||b==19||(b==51&&c==100)))||(a==203&&b==0&&c==113))}
        IpAddr::V6(v)=>{let [a,b,_,_,_,_,_,_]=v.segments();
            (0x2000..=0x3fff).contains(&a)&&!(a==0x2001&&(b<=0x01ff||b==0x0db8))&&a!=0x2002&&a!=0x3fff}
    }
}
struct DnsSlot;
impl Drop for DnsSlot{fn drop(&mut self){DNS_JOBS.fetch_sub(1,Ordering::SeqCst);}}
fn resolve_once(host:&str,deadline:Instant,cancel:&dyn Fn()->bool)->Result<IpAddr,&'static str>{
    cancel_check(cancel)?;bounded_remaining(deadline)?;
    if DNS_JOBS.fetch_update(Ordering::SeqCst,Ordering::SeqCst,|n|(n<8).then_some(n+1)).is_err(){return Err("PROVIDER_UNAVAILABLE")}
    let slot=DnsSlot;let host=host.to_owned();let (tx,rx)=mpsc::sync_channel(1);
    thread::Builder::new().name("aaos-native-provider-dns".into()).spawn(move||{
        let _slot=slot;let result=(host.as_str(),443).to_socket_addrs().map(|iter|iter.take(129).map(|a:SocketAddr|a.ip()).collect::<Vec<_>>()).map_err(|_|NET);let _=tx.send(result);
    }).map_err(|_|NET)?;
    let ips=loop{
        cancel_check(cancel)?;let left=bounded_remaining(deadline)?;
        match rx.recv_timeout(left.min(Duration::from_millis(50))){
            Ok(result)=>break result?,Err(mpsc::RecvTimeoutError::Timeout)=>continue,Err(_)=>return Err(NET)
        }
    };
    select_public_ip(ips)
}
fn select_public_ip(mut ips:Vec<IpAddr>)->Result<IpAddr,&'static str>{
    if ips.is_empty()||ips.len()>128||ips.iter().any(|ip|!public_address(*ip)){return Err(INVALID)}
    ips.sort();ips.dedup();Ok(ips[0]) // one pin, no fallback
}
fn pinned(host:&str,port:u16,ip:IpAddr)->String{match ip{IpAddr::V4(v)=>format!("{host}:{port}:{v}"),IpAddr::V6(v)=>format!("{host}:{port}:[{v}]")}}
struct SecretLine(Vec<u8>);
impl Drop for SecretLine{fn drop(&mut self){self.0.fill(0);}}
struct Buffer(Vec<u8>);
impl Drop for Buffer{fn drop(&mut self){self.0.fill(0);}}
struct CancelContext<'a>{callback:&'a dyn Fn()->bool}
unsafe extern "C" fn cancel_trampoline(p:*mut c_void)->c_int{
    let c=unsafe{&*(p as *const CancelContext<'_>)};
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| (c.callback)())).unwrap_or(true) as c_int
}
fn status(n:i32)->&'static str{match n{2=>TIMEOUT,3=>CANCELLED,4=>"PROVIDER_RESPONSE_LIMIT",5=>"PROVIDER_INVALID_RESPONSE",6=>"PROVIDER_AUTH_FAILED",7=>"PROVIDER_FORBIDDEN",8=>"PROVIDER_PAYMENT_REQUIRED",9=>"PROVIDER_RATE_LIMITED",10=>"PROVIDER_UNAVAILABLE",_=>NET}}
fn encoded_probe(model:&str)->Vec<u8>{json!({"model":model,"stream":false,"messages":[{"role":"user","content":"Reply with OK."}],"max_tokens":128}).to_string().into_bytes()}
fn execute_pinned(url:&str,pin:&str,model:&str,secret:&[u8],deadline:Instant,cancel:&dyn Fn()->bool,#[cfg(aaos_synthetic_tls)] ca:Option<&str>)->Result<ProbeResponse,&'static str>{
    cancel_check(cancel)?;
    if std::env::var_os("SSLKEYLOGFILE").is_some(){return Err("PROVIDER_UNAVAILABLE")}
    #[cfg(not(aaos_synthetic_tls))]
    if ["SSL_CERT_FILE","SSL_CERT_DIR","CURL_CA_BUNDLE","CURL_SSL_BACKEND"].iter().any(|name|std::env::var_os(name).is_some()){return Err("PROVIDER_UNAVAILABLE")}
    // The cloud test runner injects a system CA path; only test compilation
    // accepts that inherited system path and the explicit ephemeral fixture CA.
    if !*INIT.get_or_init(||unsafe{aaos_curl_init()!=0}){return Err("PROVIDER_UNAVAILABLE")}
    let url=CString::new(url).map_err(|_|INVALID)?;let pin=CString::new(pin).map_err(|_|INVALID)?;
    if secret.is_empty()||secret.len()>2560||secret.iter().any(|b|!(33..=126).contains(b)){return Err("PROVIDER_CREDENTIAL_UNAVAILABLE")}
    let mut line=SecretLine(b"Authorization: Bearer ".to_vec());line.0.extend_from_slice(secret);line.0.push(0);
    let body=encoded_probe(model);let mut out=Buffer(vec![0u8;CAP]);let mut len=0;
    let left=bounded_remaining(deadline)?;let ms=left.as_millis().min(60000);
    if ms==0{return Err(TIMEOUT)}
    #[cfg(aaos_synthetic_tls)] let ca=ca.map(CString::new).transpose().map_err(|_|INVALID)?;
    let mut ctx=CancelContext{callback:cancel};
    let code=unsafe{aaos_https_post(url.as_ptr(),pin.as_ptr(),line.0.as_ptr().cast(),body.as_ptr(),body.len(),ms as c_long,out.0.as_mut_ptr(),CAP,&mut len,cancel_trampoline,(&mut ctx as *mut CancelContext<'_>).cast(),#[cfg(aaos_synthetic_tls)] ca.as_ref().map_or(std::ptr::null(),|v|v.as_ptr()))};
    cancel_check(cancel)?;bounded_remaining(deadline)?;
    if code!=0{return Err(status(code))}
    if len>CAP{return Err("PROVIDER_RESPONSE_LIMIT")}
    parse_probe(&out.0[..len],model,secret)
}
/// Strict JSON parser, including duplicate-key rejection, unlike default Value.
struct Unique(Value);
impl<'de> Deserialize<'de> for Unique{fn deserialize<D:de::Deserializer<'de>>(d:D)->Result<Self,D::Error>{d.deserialize_any(UniqueVisitor)}}
struct UniqueVisitor;
impl<'de> Visitor<'de> for UniqueVisitor{
    type Value=Unique;
    fn expecting(&self,f:&mut std::fmt::Formatter)->std::fmt::Result{write!(f,"unique JSON")}
    fn visit_bool<E:de::Error>(self,v:bool)->Result<Unique,E>{Ok(Unique(Value::Bool(v)))}
    fn visit_i64<E:de::Error>(self,v:i64)->Result<Unique,E>{Ok(Unique(json!(v)))}
    fn visit_u64<E:de::Error>(self,v:u64)->Result<Unique,E>{Ok(Unique(json!(v)))}
    fn visit_f64<E:de::Error>(self,v:f64)->Result<Unique,E>{if !v.is_finite(){Err(E::custom("invalid number"))}else{Ok(Unique(json!(v)))}}
    fn visit_str<E:de::Error>(self,v:&str)->Result<Unique,E>{Ok(Unique(json!(v)))}
    fn visit_string<E:de::Error>(self,v:String)->Result<Unique,E>{Ok(Unique(Value::String(v)))}
    fn visit_none<E:de::Error>(self)->Result<Unique,E>{Ok(Unique(Value::Null))}
    fn visit_unit<E:de::Error>(self)->Result<Unique,E>{Ok(Unique(Value::Null))}
    fn visit_seq<A:SeqAccess<'de>>(self,mut a:A)->Result<Unique,A::Error>{let mut v=Vec::new();while let Some(x)=a.next_element::<Unique>()?{v.push(x.0)}Ok(Unique(Value::Array(v)))}
    fn visit_map<A:MapAccess<'de>>(self,mut a:A)->Result<Unique,A::Error>{let mut m=serde_json::Map::new();while let Some((k,v))=a.next_entry::<String,Unique>()?{if m.insert(k,v.0).is_some(){return Err(de::Error::custom("duplicate JSON key"))}}Ok(Unique(Value::Object(m)))}
}
fn parse_probe(raw:&[u8],model:&str,secret:&[u8])->Result<ProbeResponse,&'static str>{
    const BAD:&str="PROVIDER_INVALID_RESPONSE";
    let v=serde_json::from_slice::<Unique>(raw).map_err(|_|BAD)?.0;
    if !v.is_object()||v.get("error").is_some_and(|e|!e.is_null()){return Err(BAD)}
    let observed=v.get("model").and_then(Value::as_str).ok_or("PROVIDER_MODEL_MISMATCH")?;
    if observed!=model{return Err("PROVIDER_MODEL_MISMATCH")}
    let choices=v["choices"].as_array().ok_or(BAD)?;if choices.len()!=1{return Err(BAD)}
    let choice=&choices[0];let m=choice["message"].as_object().ok_or(BAD)?;
    if m.get("role").is_some_and(|r|r.as_str()!=Some("assistant"))||["tool_calls","function_call","refusal"].iter().any(|k|m.get(*k).is_some_and(|x|!x.is_null())){return Err(BAD)}
    let answer=m.get("content").and_then(Value::as_str).ok_or(BAD)?;
    if choice["finish_reason"].as_str()!=Some("stop")||answer.trim()!="OK"||[observed.as_bytes(),answer.as_bytes()].iter().any(|v|v.windows(secret.len()).any(|part|part==secret)){return Err(BAD)}
    if let Some(usage)=v.get("usage").filter(|u|!u.is_null()){
        let usage=usage.as_object().ok_or(BAD)?;
        for key in ["prompt_tokens","completion_tokens","total_tokens"]{if let Some(n)=usage.get(key){if !n.as_u64().is_some_and(|n|n<=(1u64<<53)-1){return Err(BAD)}}}
        if usage.get("completion_tokens").and_then(Value::as_u64).is_some_and(|n|n>128){return Err("PROVIDER_CONTEXT_LIMIT")}
    }
    Ok(ProbeResponse{model:observed.into(),answer:"OK".into(),finished:true})
}
pub(crate) struct NativeHttps;
impl NativeSender for NativeHttps{
    fn preflight(&self,p:&Probe<'_>)->Result<(),&'static str>{
        if p.protocol!="openai-buffered"||!p.legacy||p.parameters_present||!matches!(p.auth,Auth::Bearer){return Err("PROVIDER_UNSUPPORTED")}
        validated_endpoint(p.endpoint).map(|_|())
    }
    fn fixed_text_probe(&self,p:&Probe<'_>,secret:SecretHeader<'_>,remaining:Duration,cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>{
        // No parallel “all protocols” claim. Only the exact legacy wire format,
        // no options/parameters. Core must confirm these immutable fields.
        self.preflight(p)?;if !matches!(secret.kind,Auth::Bearer){return Err("PROVIDER_UNSUPPORTED")}
        let (host,url)=validated_endpoint(p.endpoint)?;
        let deadline=Instant::now().checked_add(remaining).ok_or(TIMEOUT)?;
        let address=resolve_once(&host,deadline,cancel)?;
        execute_pinned(&url,&pinned(&host,443,address),p.model,secret.value,deadline,cancel,#[cfg(aaos_synthetic_tls)] None)
    }
}
#[cfg(all(test,aaos_synthetic_tls))]
mod tests{
 use super::*;
 use std::time::{Duration,Instant};
 fn fixture(path:&str,host:&str,ca:bool,ms:u64,cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>{
   let port=std::env::var("AAOS_TEST_TLS_PORT").expect("synthetic loopback fixture required").parse::<u16>().unwrap();
   let ca_path=std::env::var("AAOS_TEST_TLS_CA").unwrap();
   execute_pinned(&format!("https://{host}:{port}/{path}"),&pinned(host,port,"127.0.0.1".parse().unwrap()),"synthetic-model",b"synthetic-only-key",Instant::now()+Duration::from_millis(ms),cancel,ca.then_some(ca_path.as_str()))
 }
 fn run(path:&str)->Result<ProbeResponse,&'static str>{fixture(path,"probe-fixture.invalid",true,2500,&||false)}
 #[test] fn real_tls_mock_fixed_text(){let v=run("ok").unwrap();assert_eq!(v.model,"synthetic-model");assert_eq!(v.answer,"OK");assert!(v.finished)}
 #[test] fn real_tls_wrong_host_rejected(){assert_eq!(fixture("ok","other-fixture.invalid",true,2500,&||false).err(),Some(NET))}
 #[test] fn real_tls_untrusted_ca_rejected(){assert_eq!(fixture("ok","probe-fixture.invalid",false,2500,&||false).err(),Some(NET))}
 #[test] fn real_tls_auth_and_rate_status(){for(p,e)in[("denied","PROVIDER_AUTH_FAILED"),("forbidden","PROVIDER_FORBIDDEN"),("payment","PROVIDER_PAYMENT_REQUIRED"),("rate","PROVIDER_RATE_LIMITED")]{assert_eq!(run(p).err(),Some(e))}}
 #[test] fn real_tls_redirect_not_followed(){assert_eq!(run("redirect").err(),Some("PROVIDER_INVALID_RESPONSE"))}
 #[test] fn real_tls_wire_contract_rejections(){for p in ["duplicate","badtype","compressed","duplicate_header","secret_echo"]{assert_eq!(run(p).err(),Some("PROVIDER_INVALID_RESPONSE"),"{p}")}}
 #[test] fn real_tls_wrong_model_rejected(){assert_eq!(run("wrongmodel").err(),Some("PROVIDER_MODEL_MISMATCH"))}
 #[test] fn real_tls_oversized_response(){assert_eq!(run("oversize").err(),Some("PROVIDER_RESPONSE_LIMIT"))}
 #[test] fn real_tls_deadline(){assert_eq!(fixture("slow","probe-fixture.invalid",true,120,&||false).err(),Some(TIMEOUT))}
 #[test] fn real_tls_cancel_mid_request(){let started=Instant::now();assert_eq!(fixture("slow","probe-fixture.invalid",true,3500,&||started.elapsed()>Duration::from_millis(150)).err(),Some(CANCELLED))}
 #[test] fn cancelled_before_request(){assert_eq!(fixture("ok","probe-fixture.invalid",true,2500,&||true).err(),Some(CANCELLED))}
 #[test] fn public_destination_contract(){assert!(validated_endpoint("https://api.openai.com/v1").is_ok());assert!(validated_endpoint("https://api.openai.com:443").is_ok());for endpoint in ["http://api.openai.com/v1","https://api.openai.com:8443/v1","https://api.openai.com/a/../b","https://api.openai.com/x?y","https://api.openai.com@other.example/v1","https://127.0.0.1/v1","https://a.invalid/v1","https://api.openai.com/v1/","https://api.openai.com//v1","https://api.openai.com/%2f"]{assert_eq!(validated_endpoint(endpoint).err(),Some(INVALID),"{endpoint}")}}
 #[test] fn public_dns_mixed_private_fails_closed(){let public="1.1.1.1".parse().unwrap();assert_eq!(select_public_ip(vec![public]).unwrap(),public);for ip in ["127.0.0.1","10.0.0.1","169.254.169.254","100.64.0.1","192.0.2.1","::1","::ffff:127.0.0.1","fc00::1","fe80::1","2001:db8::1"]{assert_eq!(select_public_ip(vec![public,ip.parse().unwrap()]).err(),Some(INVALID))}}
    use super::super::native_provider::{Admission,execute_probe};
    use super::super::Vault;
    use std::cell::Cell;
    const REFERENCE:&str="aak_cred_0123456789abcdef0123456789abcdef";
    fn admitted_probe(legacy:bool)->Probe<'static>{Probe{workspace_id:"0123456789abcdef0123456789abcdef",restore_epoch:"initial",revision:1,profile_id:"synthetic-profile",request_id:"synthetic-request",endpoint:"https://probe-fixture.invalid/v1",model:"synthetic-model",reference:REFERENCE,protocol:"openai-buffered",auth:Auth::Bearer,timeout:Duration::from_secs(3),legacy,parameters_present:false}}
    struct FixtureAdmission{authorized:bool,calls:Cell<u32>}
    impl Admission for FixtureAdmission {fn check(&self,p:&Probe<'_>)->Result<(),&'static str>{self.calls.set(self.calls.get()+1);if self.authorized&&p.reference==REFERENCE&&p.profile_id=="synthetic-profile"&&p.workspace_id=="0123456789abcdef0123456789abcdef"&&p.restore_epoch=="initial"&&p.revision==1&&p.request_id=="synthetic-request"&&p.model=="synthetic-model"&&p.endpoint=="https://probe-fixture.invalid/v1"&&p.protocol=="openai-buffered"&&matches!(p.auth,Auth::Bearer)&&p.timeout==Duration::from_secs(3)&&!p.parameters_present{Ok(())}else{Err("not-admitted")}}}
    struct FixtureVault(Cell<u32>);
    impl Vault for FixtureVault {fn read(&self,r:&str)->Result<Vec<u8>,&'static str>{assert_eq!(r,REFERENCE);self.0.set(self.0.get()+1);Ok(b"synthetic-only-key".to_vec())}
        fn write(&self,_:&str,_:&[u8])->Result<(),&'static str>{panic!("unexpected write")}fn remove(&self,_:&str)->Result<(),&'static str>{panic!("unexpected delete")}}
    struct FixtureSender(Cell<u32>);
    impl NativeSender for FixtureSender {
        fn preflight(&self,p:&Probe<'_>)->Result<(),&'static str>{if p.legacy&&!p.parameters_present&&p.protocol=="openai-buffered"{Ok(())}else{Err("PROVIDER_UNSUPPORTED")}}
        fn fixed_text_probe(&self,p:&Probe<'_>,secret:SecretHeader<'_>,remaining:Duration,cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>{
            self.0.set(self.0.get()+1);let port=std::env::var("AAOS_TEST_TLS_PORT").unwrap().parse::<u16>().unwrap();let ca=std::env::var("AAOS_TEST_TLS_CA").unwrap();
            execute_pinned(&format!("https://probe-fixture.invalid:{port}/authorized"),&pinned("probe-fixture.invalid",port,"127.0.0.1".parse().unwrap()),p.model,secret.value,Instant::now()+remaining,cancel,Some(&ca))
        }
    }
    #[test] fn actual_admission_vault_tls_roundtrip(){let a=FixtureAdmission{authorized:true,calls:Cell::new(0)};let v=FixtureVault(Cell::new(0));let s=FixtureSender(Cell::new(0));let receipt=execute_probe(&admitted_probe(true),&a,&v,&s,||false).unwrap();assert_eq!(receipt.observed_model,"synthetic-model");assert_eq!((a.calls.get(),v.0.get(),s.0.get()),(3,1,1))}
    #[test] fn denied_or_unsupported_never_reads_or_sends(){for (authorized,legacy,error) in [(false,true,"PROVIDER_CONSENT_REQUIRED"),(true,false,"PROVIDER_UNSUPPORTED")]{let a=FixtureAdmission{authorized,calls:Cell::new(0)};let v=FixtureVault(Cell::new(0));let s=FixtureSender(Cell::new(0));assert_eq!(execute_probe(&admitted_probe(legacy),&a,&v,&s,||false).err(),Some(error));assert_eq!((v.0.get(),s.0.get()),(0,0))}}
    #[test] fn production_sender_preflight_rejects_fixture_host_and_nonlegacy(){let mut p=admitted_probe(true);assert_eq!(NativeHttps.preflight(&p).err(),Some(INVALID));p.endpoint="https://api.openai.com/v1";p.legacy=false;assert_eq!(NativeHttps.preflight(&p).err(),Some("PROVIDER_UNSUPPORTED"));p.legacy=true;assert!(NativeHttps.preflight(&p).is_ok())}
}
#[cfg(all(test,aaos_synthetic_tls))]
pub(super) fn admission_fixture_roundtrip(path:&str,model:&str,secret:&[u8],remaining:Duration,cancel:&dyn Fn()->bool)->Result<ProbeResponse,&'static str>{
 let port=std::env::var("AAOS_TEST_TLS_PORT").unwrap().parse::<u16>().unwrap();let ca=std::env::var("AAOS_TEST_TLS_CA").unwrap();
 execute_pinned(&format!("https://probe-fixture.invalid:{port}/{path}"),&pinned("probe-fixture.invalid",port,"127.0.0.1".parse().unwrap()),model,secret,Instant::now()+remaining,cancel,Some(&ca))
}
