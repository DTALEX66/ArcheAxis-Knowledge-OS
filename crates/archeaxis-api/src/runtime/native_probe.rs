//! Mac-specific private launch-authenticated fixed text native probe.
//! Core owns all admission/lease/concurrency/cancellation/terminal receipt.
//! No API key or provider body is accepted or returned.
use super::*;
use archeaxis_application::executor::{ModelPermit,provider_error_code};
use archeaxis_domain::model_configuration::{ModelProbe,ProbeRequest};
use std::time::{Duration,Instant};
#[path="native_probe/lifecycle.rs"]
mod lifecycle;
use lifecycle::{Life,Terminal};

pub(super) struct Slot { probe:ModelProbe, lease:MachineLease, _permit:ModelPermit, life:Life }
pub(super) type Registry=Arc<std::sync::Mutex<HashMap<String,Slot>>>;
pub(super) fn mount(router:Router<Runtime>)->Router<Runtime>{
    router.merge(Router::new()
        .route("/api/v1/native-host/model-probe/begin",post(begin))
        .route("/api/v1/native-host/model-probe/check",post(check))
        .route("/api/v1/native-host/model-probe/status",post(status))
        .route("/api/v1/native-host/model-probe/finish",post(finish))
        .layer(axum::extract::DefaultBodyLimit::max(2048)))
}
fn error(status:StatusCode,code:&str)->Response{(status,Json(json!({"error":code}))).into_response()}
fn fail(code:&str)->Response{
    let status=match code{
        "MODEL_CONFIGURATION_CHANGED"|"MODEL_PROBE_REQUEST_CONFLICT"|"PROVIDER_CANCELLED"|"PROVIDER_BUSY"=>StatusCode::CONFLICT,
        "PROVIDER_CONSENT_REQUIRED"|"machine_answer_disabled"|"human_authorization_required"=>StatusCode::FORBIDDEN,
        "PROVIDER_TIMEOUT"=>StatusCode::GATEWAY_TIMEOUT,
        "PROVIDER_RATE_LIMITED"=>StatusCode::TOO_MANY_REQUESTS,
        "PROVIDER_UNAVAILABLE"=>StatusCode::SERVICE_UNAVAILABLE,
        "PROVIDER_INVALID_REQUEST"|"PROVIDER_UNSUPPORTED"=>StatusCode::UNPROCESSABLE_ENTITY,
        _=>StatusCode::BAD_GATEWAY
    };error(status,code)
}
fn human(headers:&HeaderMap,auth:&Option<axum::Extension<crate::launch::NativeHostAuthorization>>)->bool{auth.is_some()&&crate::request_actor(headers)==Ok("human")}
fn token(id:&str)->bool{!id.is_empty()&&id.len()<=128&&id.bytes().all(|b|b.is_ascii_alphanumeric()||b"_-".contains(&b))}
fn operation(request:&str,operation:&str)->bool{token(request)&&super::model_probe::key(request)==operation}
fn narrow(probe:&ModelProbe)->bool{
    probe.request.operation=="inference"&&probe.request.feature.as_deref().unwrap_or("text")=="text"
    &&probe.request.external_confirmed&&probe.request.usage_confirmed
    &&probe.profile.protocol=="openai-buffered"&&probe.profile.credential_ref.as_deref().is_some_and(|r|r.strip_prefix("aak_cred_").is_some_and(|x|x.len()==32&&x.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))))
    &&probe.provider.is_none()&&probe.options.is_none()&&probe.profile.timeout_s>0&&probe.profile.timeout_s<=60
}
async fn current(runtime:&Runtime,probe:ModelProbe)->Result<(),&'static str>{
    match runtime.executor.store().submit_wait(move|conn|{
        probe.assert_current(conn)?;
        if !archeaxis_store_sqlite::capability_settings::is_enabled(conn,"machine.answer")?{return Err(rusqlite::Error::InvalidParameterName("machine_answer_disabled".into()))}
        Ok(())
    }).await{
        Ok(Ok(()))=>Ok(()),
        Ok(Err(rusqlite::Error::InvalidParameterName(code))) if code=="machine_answer_disabled"=>Err("machine_answer_disabled"),
        Ok(Err(_))=>Err("MODEL_CONFIGURATION_CHANGED"),
        Err(_)=>Err("PROVIDER_UNAVAILABLE")
    }
}
async fn begin(State(runtime):State<Runtime>,headers:HeaderMap,auth:Option<axum::Extension<crate::launch::NativeHostAuthorization>>,body:Result<Json<ProbeRequest>,axum::extract::rejection::JsonRejection>)->Response{
    if !human(&headers,&auth){return fail("human_authorization_required")}
    let Ok(Json(body))=body else{return fail("PROVIDER_INVALID_REQUEST")};
    if !token(&body.request_id){return fail("PROVIDER_INVALID_REQUEST")}
    let claim=super::model_probe::key(&body.request_id);let claim_id=claim.clone();
    let admission=runtime.executor.store().submit_wait(move|conn|{
        let pinned=ModelProbe::pin(conn,body)?;
        if !narrow(&pinned){return Err(rusqlite::Error::InvalidParameterName("PROVIDER_UNSUPPORTED".into()))}
        if !archeaxis_store_sqlite::capability_settings::is_enabled(conn,"machine.answer")?{return Err(rusqlite::Error::InvalidParameterName("machine_answer_disabled".into()))}
        execution_claim::admit(conn,&claim_id,&json!(pinned.request)).map_err(|e|match e{rusqlite::Error::InvalidParameterName(_)=>rusqlite::Error::InvalidParameterName("MODEL_PROBE_REQUEST_CONFLICT".into()),other=>other})?;
        Ok(pinned)
    }).await;
    let probe=match admission{
        Ok(Ok(p))=>p,
        Ok(Err(rusqlite::Error::InvalidParameterName(code)))=>return fail(match code.as_str(){
            "MODEL_CONFIGURATION_CHANGED"=>"MODEL_CONFIGURATION_CHANGED","MODEL_PROBE_REQUEST_CONFLICT"=>"MODEL_PROBE_REQUEST_CONFLICT",
            "machine_answer_disabled"=>"machine_answer_disabled","PROVIDER_CONSENT_REQUIRED"=>"PROVIDER_CONSENT_REQUIRED","PROVIDER_UNSUPPORTED"=>"PROVIDER_UNSUPPORTED",_=>"PROVIDER_INVALID_REQUEST"
        }),
        _=>return fail("PROVIDER_UNAVAILABLE")
    };
    let lease=match colearning::machine_lease(&runtime,&claim,&claim).await{Ok(l)=>l,Err(_)=>return fail("PROVIDER_UNAVAILABLE")};
    let permit=match runtime.executor.model_permit(&probe.request.profile_id,probe.options.as_ref()){Ok(p)=>p,Err(e)=>return fail(e)};
    let _admission=runtime.admission.lock().await;
    if let Err(e)=current(&runtime,probe.clone()).await{return fail(e)}
    if lease.cancel.is_cancelled(){return fail("PROVIDER_CANCELLED")}
    let deadline=Instant::now()+Duration::from_secs(probe.profile.timeout_s);
    let grant=json!({"operation_id":claim,"request_id":probe.request.request_id,"workspace_id":probe.request.workspace_id,
        "restore_epoch":probe.request.restore_epoch,"revision":probe.request.revision,"profile_id":probe.request.profile_id,
        "endpoint":probe.profile.endpoint,"model":probe.profile.model,"credential_ref":probe.profile.credential_ref,
        "timeout_ms":probe.profile.timeout_s*1000});
    {
        let Ok(mut slots)=runtime.native_probe_slots.lock() else{return fail("PROVIDER_UNAVAILABLE")};
        if slots.contains_key(&claim){return fail("MODEL_PROBE_REQUEST_CONFLICT")}
        slots.insert(claim.clone(),Slot{probe,lease,_permit:permit,life:Life::new(deadline)});
    }
    let expired_runtime=runtime.clone();let expired_claim=claim.clone();
    tokio::spawn(async move{
        tokio::time::sleep_until(tokio::time::Instant::from_std(deadline)).await;
        let _=settle(expired_runtime,expired_claim,Outcome::Failure{code:"PROVIDER_TIMEOUT".into()}).await;
    });
    Json(grant).into_response()
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Op{operation_id:String,request_id:String}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stage{operation_id:String,request_id:String,stage:u8}
async fn status(State(runtime):State<Runtime>,headers:HeaderMap,auth:Option<axum::Extension<crate::launch::NativeHostAuthorization>>,Json(body):Json<Op>)->Response{
    if !human(&headers,&auth){return fail("human_authorization_required")}
    if !operation(&body.request_id,&body.operation_id){return fail("PROVIDER_INVALID_REQUEST")}
    let Ok(slots)=runtime.native_probe_slots.lock() else{return fail("PROVIDER_UNAVAILABLE")};
    let Some(slot)=slots.get(&body.operation_id) else{return fail("MODEL_PROBE_REQUEST_CONFLICT")};
    match slot.life.remaining(Instant::now(),slot.lease.cancel.is_cancelled()){Ok(d)=>Json(json!({"active":true,"remaining_ms":d.as_millis() as u64})).into_response(),Err(e)=>fail(e)}
}
async fn check(State(runtime):State<Runtime>,headers:HeaderMap,auth:Option<axum::Extension<crate::launch::NativeHostAuthorization>>,Json(body):Json<Stage>)->Response{
    if !human(&headers,&auth){return fail("human_authorization_required")}
    if !operation(&body.request_id,&body.operation_id)||!(1..=3).contains(&body.stage){return fail("PROVIDER_INVALID_REQUEST")}
    let _admission=runtime.admission.lock().await;
    let probe={
        let Ok(slots)=runtime.native_probe_slots.lock() else{return fail("PROVIDER_UNAVAILABLE")};
        let Some(slot)=slots.get(&body.operation_id) else{return fail("MODEL_PROBE_REQUEST_CONFLICT")};
        if let Err(e)=slot.life.remaining(Instant::now(),slot.lease.cancel.is_cancelled()){return fail(e)}
        slot.probe.clone()
    };
    if let Err(e)=current(&runtime,probe).await{return fail(e)}
    let Ok(mut slots)=runtime.native_probe_slots.lock() else{return fail("PROVIDER_UNAVAILABLE")};
    let Some(slot)=slots.get_mut(&body.operation_id) else{return fail("MODEL_PROBE_REQUEST_CONFLICT")};
    match slot.life.advance(body.stage,Instant::now(),slot.lease.cancel.is_cancelled()){
        Ok(d)=>Json(json!({"authorized":true,"stage":body.stage,"remaining_ms":d.as_millis() as u64})).into_response(),
        Err(e)=>fail(e),
    }
}
#[derive(Deserialize)]
#[serde(tag="status",rename_all="snake_case",deny_unknown_fields)]
enum Outcome{Success{observed_model:String},Failure{code:String}}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Finish{operation_id:String,request_id:String,outcome:Outcome}
async fn finish(State(runtime):State<Runtime>,headers:HeaderMap,auth:Option<axum::Extension<crate::launch::NativeHostAuthorization>>,Json(body):Json<Finish>)->Response{
    if !human(&headers,&auth){return fail("human_authorization_required")}
    if !operation(&body.request_id,&body.operation_id){return fail("PROVIDER_INVALID_REQUEST")}
    settle(runtime,body.operation_id,body.outcome).await
}
async fn settle(runtime:Runtime,claim:String,outcome:Outcome)->Response{
    let _publication=runtime.admission.lock().await;
    let mut slot={
        let Ok(mut slots)=runtime.native_probe_slots.lock() else{return fail("PROVIDER_UNAVAILABLE")};
        match slots.remove(&claim){Some(s)=>s,None=>return fail("MODEL_PROBE_REQUEST_CONFLICT")}
    };
    let cancelled=slot.lease.close().unwrap_or(true);
    let life=slot.life.finish(matches!(&outcome,Outcome::Success{..}),Instant::now(),cancelled);
    let result=match (life,outcome){
        (Ok(Terminal::Completed),Outcome::Success{observed_model}) if observed_model==slot.probe.profile.model=>{
            let probe=&slot.probe;
            let receipt=json!({"operation":probe.request.operation,"profile_id":probe.request.profile_id,"revision":probe.request.revision,"status":"INFERENCE_PASSED","models":[],"observed_model":observed_model,"usage":null});
            match runtime.executor.validate_native_probe_receipt(probe,&receipt){Ok(())=>Ok(receipt),Err(_)=>Err("PROVIDER_INVALID_RESPONSE")}
        }
        (Ok(Terminal::Cancelled),_)=>Err("PROVIDER_CANCELLED"),
        (Ok(Terminal::Expired),_)=>Err("PROVIDER_TIMEOUT"),
        (Ok(Terminal::Failed),Outcome::Failure{code})=>Err(provider_error_code(&code).unwrap_or("PROVIDER_UNAVAILABLE")),
        _=>Err("PROVIDER_INVALID_RESPONSE")
    };
    let receipt=match &result{Ok(value)=>json!({"status":value["status"],"usage":value["usage"]}),Err(code)=>json!({"error":code,"provider_stop_state":"UNKNOWN"})};
    // Same as the existing model probe publication; if identity/permissions
    // changed or commit failed, claim remains IN_FLIGHT/UNKNOWN. No retry.
    let probe=slot.probe.clone();
    let saved=runtime.executor.store().submit_wait(move|conn|{
        probe.assert_current(conn)?;
        if !archeaxis_store_sqlite::capability_settings::is_enabled(conn,"machine.answer")?{return Err(rusqlite::Error::InvalidParameterName("machine_answer_disabled".into()))}
        execution_claim::finish_probe(conn,&claim,&receipt)
    }).await;
    // Keep lease/permit through publication, then release on every path.
    drop(slot);
    match saved{
        Ok(Ok(()))=>match result{Ok(value)=>Json(value).into_response(),Err(code)=>fail(code)},
        Ok(Err(rusqlite::Error::InvalidParameterName(_)))=>fail("MODEL_CONFIGURATION_CHANGED"),
        _=>fail("PROVIDER_UNAVAILABLE")
    }
}
