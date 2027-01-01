//! Explicit partial Mac Host integration. Windows uses its original implementation.
use crate::{core_bridge,ui_host_bridge,model_inventory,macos_host_session::{BoundResources,Session,read_only}};
use serde_json::{json,Value};
use std::sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}};
use tauri::{AppHandle,Emitter,Manager,State,WebviewUrl,WebviewWindowBuilder,WindowEvent};
const UNAVAILABLE:&str="MAC_HOST_CAPABILITY_UNAVAILABLE";
#[derive(Default)] struct Inner {session:Option<Session>,code:&'static str,starting:bool}
#[derive(Clone,Default)] struct MacHost {inner:Arc<Mutex<Inner>>,exiting:Arc<AtomicBool>,close:Arc<Mutex<Close>>}
#[derive(Default)] struct Close {seq:u64,pending:Option<String>}
fn main_only(window:&tauri::Window)->Result<(),String>{if window.label()=="main"{Ok(())}else{Err("MAC_HOST_WINDOW_FORBIDDEN".into())}}
fn unavailable()->Value{json!({"code":UNAVAILABLE,"status":"unavailable","qualified":false})}
fn refresh(inner:&mut Inner){if inner.session.as_mut().is_some_and(|s|!s.alive()){inner.session.take();inner.code="MAC_CORE_EXITED";}}
fn status(host:&MacHost, inspect_backups:bool)->Result<Value,String>{let mut inner=host.inner.lock().map_err(|_|UNAVAILABLE)?;refresh(&mut inner);let actual=json!({"state":if inner.starting{"booting"}else if inner.session.is_some(){"ready"}else{"failed"},"safe_mode":false,"backend_available":inner.session.is_some(),"message":inner.code,"backups":[],"external_dev":false,"mac_host_scope":"partial_material_notes_picker","recovery_backups_status":"unavailable"});
    let listing=if inspect_backups&&!host.exiting.load(Ordering::SeqCst){inner.session.as_mut().and_then(|session|crate::mac_workspace_recovery::list(session).ok())}else{None};
    let mut actual=actual;actual["recovery_backups_status"]=json!(if listing.is_some(){"listed"}else{"unavailable"});
    crate::mac_workspace_recovery::annotate_status(actual,listing.as_ref().map(|r|(r.status,&r.body))).map_err(str::to_owned)
}
fn execute(host:&MacHost, request:core_bridge::Request)->Result<core_bridge::Reply,String>{
    if !crate::macos_material::supports(&request.operation)&&!crate::mac_workspace_recovery::supports(&request.operation){return Ok(core_bridge::Reply{status:503,body:unavailable()});}
    if host.exiting.load(Ordering::SeqCst){return Err("CORE_SHUTDOWN_IN_PROGRESS".into())}
    let mut inner=host.inner.lock().map_err(|_|UNAVAILABLE)?;refresh(&mut inner);
    let session=inner.session.as_mut().ok_or("CORE_UNAVAILABLE")?;
    if crate::mac_workspace_recovery::supports(&request.operation){return crate::mac_workspace_recovery::execute(session,request)}
    crate::macos_material::execute(session,request)
}
#[tauri::command] async fn core_command(window:tauri::Window,state:State<'_,MacHost>,request:core_bridge::Request)->Result<core_bridge::Reply,String>{main_only(&window)?;let host=state.inner().clone();tauri::async_runtime::spawn_blocking(move||execute(&host,request)).await.map_err(|_|UNAVAILABLE.to_owned())?}
#[tauri::command] async fn ui_host_command(window:tauri::Window,state:State<'_,MacHost>,request:ui_host_bridge::contract::Request)->Result<ui_host_bridge::contract::Response,String>{
    use ui_host_bridge::contract::Outcome;main_only(&window)?;let host=state.inner().clone();tauri::async_runtime::spawn_blocking(move||{
        let Some(mapped)=ui_host_bridge::mapped(&request)? else{return Ok(ui_host_bridge::reply(&request,Outcome::Unavailable,Some("HOST_CONTRACT_MISSING"),None,None))};
        if !read_only(&mapped.operation){return Ok(ui_host_bridge::reply(&request,Outcome::Unavailable,Some(UNAVAILABLE),None,None))}
        let identity=||core_bridge::Request{operation:core_bridge::Operation::UiStateRead,payload:json!({})};
        if !execute(&host,identity()).as_ref().is_ok_and(|v|ui_host_bridge::workspace_matches(&request,v)){return Ok(ui_host_bridge::reply(&request,Outcome::Rejected,Some("WORKSPACE_CHANGED"),None,None))}
        let result=execute(&host,mapped);
        if !execute(&host,identity()).as_ref().is_ok_and(|v|ui_host_bridge::workspace_matches(&request,v)){return Ok(ui_host_bridge::reply(&request,Outcome::Unknown,Some("WORKSPACE_CHANGED"),None,None))}
        Ok(ui_host_bridge::project(&request,result))
    }).await.map_err(|_|UNAVAILABLE.to_owned())?
}
#[tauri::command] async fn model_inventory_read(window:tauri::Window,request:model_inventory::Request)->Result<model_inventory::Inventory,model_inventory::Failure>{
    if window.label()!="main"{return Err(model_inventory::failure("WINDOW_FORBIDDEN"))}
    tauri::async_runtime::spawn_blocking(move||model_inventory::read(request)).await.map_err(|_|model_inventory::failure("NETWORK_FAILURE"))?
}
#[tauri::command] fn backend_info(window:tauri::Window,state:State<'_,MacHost>)->Result<Option<Value>,String>{main_only(&window)?;let mut inner=state.inner.lock().map_err(|_|UNAVAILABLE)?;refresh(&mut inner);Ok(inner.session.as_ref().map(|_|json!({"ready":true})))}
#[tauri::command] async fn recovery_status(window:tauri::Window,state:State<'_,MacHost>)->Result<Value,String>{main_only(&window)?;let host=state.inner().clone();tauri::async_runtime::spawn_blocking(move||status(&host,true)).await.map_err(|_|UNAVAILABLE.to_owned())?}
#[tauri::command] fn recovery_log_tail(window:tauri::Window,state:State<'_,MacHost>)->Result<Value,String>{main_only(&window)?;let inner=state.inner.lock().map_err(|_|UNAVAILABLE)?;Ok(json!({"lines":[inner.code]}))}
#[tauri::command] async fn wait_for_core_exit(window:tauri::Window,state:State<'_,MacHost>)->Result<Value,String>{main_only(&window)?;let host=state.inner().clone();tauri::async_runtime::spawn_blocking(move||{loop{let v=status(&host,false)?;if v["backend_available"]==false&&v["state"]!="booting"{return Ok(v)}std::thread::sleep(std::time::Duration::from_millis(200));}}).await.map_err(|_|UNAVAILABLE.to_owned())?}
// Explicit refusal: these native capabilities require separately qualified Mac
// adapters. No side-effect, fake success, generic shell, path or credential action.
macro_rules! unavailable_commands {($($name:ident),*$(,)?)=>{$(#[tauri::command] fn $name(window:tauri::Window)->Result<Value,Value>{if window.label()!="main"{return Err(json!({"code":"MAC_HOST_WINDOW_FORBIDDEN","status":"unavailable"}))}Err(unavailable())})*};}
unavailable_commands!(open_canvas_web_link,open_openmaic_html_preview,chatgpt_account,xiaoqi_voice,stop_xiaoqi_voice,enter_safe_mode,retry_backend,workspace_storage);
#[tauri::command] async fn workspace_restore_preview(window:tauri::Window,state:State<'_,MacHost>,backup_id:String,expected_sha256:String)->Result<Value,String>{
    main_only(&window)?;let host=state.inner().clone();
    tauri::async_runtime::spawn_blocking(move||{
        if host.exiting.load(Ordering::SeqCst){return Err("CORE_SHUTDOWN_IN_PROGRESS".into())}
        let mut inner=host.inner.lock().map_err(|_|UNAVAILABLE)?;refresh(&mut inner);
        let session=inner.session.as_mut().ok_or("CORE_UNAVAILABLE")?;
        crate::mac_workspace_recovery::preview(session,&backup_id,&expected_sha256)
    }).await.map_err(|_|UNAVAILABLE.to_owned())?
}
#[tauri::command] fn workspace_restore_confirm(window:tauri::Window,backup_id:String,expected_sha256:String)->Result<Value,String>{
    main_only(&window)?;let _=(backup_id,expected_sha256);crate::mac_workspace_recovery::reject_confirm().map_err(str::to_owned)
}
#[tauri::command] fn restore_backup(window:tauri::Window,name:String)->Result<Value,String>{
    main_only(&window)?;let _=name;crate::mac_workspace_recovery::reject_confirm().map_err(str::to_owned)
}
// Credentials use a native Keychain adapter, but Phase3 cannot persist the
// model profile or dispatch a credential-authenticated worker. Keep this
// surface explicitly unavailable until that separate end-to-end gate passes.
#[tauri::command] fn model_credential_create(window:tauri::Window,secret:String)->Result<String,String>{
    let mut bytes=secret.into_bytes();
    bytes.fill(0);
    if window.label()!="main"{return Err("CREDENTIAL_WINDOW_FORBIDDEN".into())}
    Err(UNAVAILABLE.into())
}
#[tauri::command] fn model_credential_remove(window:tauri::Window,reference:String)->Result<(),String>{
    if window.label()!="main"{return Err("CREDENTIAL_WINDOW_FORBIDDEN".into())}
    let _=reference;
    Err(UNAVAILABLE.into())
}
fn request_close(app:&AppHandle,label:&str){if label!="main"{return}let state=app.state::<MacHost>();if state.exiting.load(Ordering::SeqCst){return}let id=state.close.lock().ok().and_then(|mut close|{if let Some(id)=&close.pending{return Some(id.clone())}close.seq=close.seq.checked_add(1)?;let id=format!("close-{}",close.seq);close.pending=Some(id.clone());Some(id)});if let Some(id)=id{if let Some(window)=app.get_webview_window("main"){let _=window.emit("archeaxis-close-requested",json!({"request_id":id}));}}}
#[tauri::command] fn application_close_request(window:tauri::Window,state:State<'_,MacHost>)->Result<Option<Value>,String>{main_only(&window)?;Ok(state.close.lock().map_err(|_|UNAVAILABLE)?.pending.as_ref().map(|id|json!({"request_id":id})))}
#[tauri::command] fn application_close_response(window:tauri::Window,app:AppHandle,state:State<'_,MacHost>,request_id:String,dirty:bool)->Result<&'static str,String>{
    main_only(&window)?;{let mut close=state.close.lock().map_err(|_|UNAVAILABLE)?;if close.pending.as_deref()!=Some(&request_id){return Err("CLOSE_REQUEST_STALE".into())}close.pending=None;}
    if dirty{let _=window.emit("archeaxis-close-decision",json!({"request_id":request_id,"outcome":"cancelled"}));return Err("MAC_DIRTY_CLOSE_CONFIRMATION_UNAVAILABLE".into())}
    // No native destructive confirmation adapter yet. Dirty, unavailable or stale
    // frontend checks cannot approve exit. Normal clean close only.
    if state.inner.lock().map_err(|_|UNAVAILABLE)?.starting{let _=window.emit("archeaxis-close-decision",json!({"request_id":request_id,"outcome":"failed"}));return Err("MAC_CORE_STARTUP_IN_PROGRESS".into())}
    state.exiting.store(true,Ordering::SeqCst);let host=state.inner().clone();std::thread::spawn(move||{let result=host.inner.lock().ok().map(|mut inner|inner.session.take().is_none_or(|mut s|s.shutdown())).unwrap_or(false);app.exit(if result{0}else{1});});Ok("exiting")
}
#[tauri::command] fn exit_application(window:tauri::Window)->Result<(),String>{main_only(&window)?;request_close(window.app_handle(),window.label());Ok(())}
fn start(host:MacHost,resources:std::path::PathBuf,data:std::path::PathBuf){
    std::thread::spawn(move||{let launch=BoundResources::verify(&resources,&data).and_then(Session::launch);if let Ok(mut inner)=host.inner.lock(){inner.starting=false;if host.exiting.load(Ordering::SeqCst){if let Ok(mut session)=launch{let _=session.shutdown();}return}match launch{Ok(session)=>{inner.code="MAC_CORE_READY_PARTIAL_MATERIAL_NOTES_PICKER";inner.session=Some(session)},Err(code)=>{inner.code=match code.as_str(){"MAC_SIGNING_IDENTITY_UNCONFIGURED"=>"MAC_SIGNING_IDENTITY_UNCONFIGURED","MAC_BUNDLE_SIGNATURE_UNCONFIRMED"=>"MAC_BUNDLE_SIGNATURE_UNCONFIRMED","MAC_BUNDLE_IDENTITY_UNCONFIRMED"=>"MAC_BUNDLE_IDENTITY_UNCONFIRMED","MAC_DATA_ROOT_UNCONFIRMED"=>"MAC_DATA_ROOT_UNCONFIRMED","MAC_DATA_IDENTITY_UNCONFIRMED"=>"MAC_DATA_IDENTITY_UNCONFIRMED","MAC_BUNDLE_MANIFEST_IDENTITY_UNCONFIGURED"=>"MAC_BUNDLE_MANIFEST_IDENTITY_UNCONFIGURED","MAC_BUNDLE_MANIFEST_IDENTITY_UNCONFIRMED"=>"MAC_BUNDLE_MANIFEST_IDENTITY_UNCONFIRMED",_=>"MAC_RUNTIME_UNAVAILABLE"};}}}});
}
pub(crate) fn run(){
    let host=MacHost::default();let startup=host.clone();let exit_host=host.clone();
    let app=tauri::Builder::default().manage(host).invoke_handler(tauri::generate_handler![core_command,open_canvas_web_link,open_openmaic_html_preview,ui_host_command,model_credential_create,model_credential_remove,model_inventory_read,chatgpt_account,xiaoqi_voice,stop_xiaoqi_voice,backend_info,wait_for_core_exit,recovery_status,recovery_log_tail,enter_safe_mode,retry_backend,restore_backup,workspace_storage,workspace_restore_preview,workspace_restore_confirm,exit_application,application_close_request,application_close_response]).setup(move|app|{
        // Recovery/UI window exists even when verified resources are unavailable.
        WebviewWindowBuilder::new(app,"main",WebviewUrl::App("index.html".into())).title("星环知识系统（ArcheAxis Knowledge）").inner_size(1280.0,800.0).min_inner_size(640.0,480.0).center().build()?;
        let inputs=app.path().resource_dir().and_then(|r|app.path().app_local_data_dir().map(|d|(r,d)));
        if let Ok((r,d))=inputs{if let Ok(mut inner)=startup.inner.lock(){inner.starting=true;inner.code="MAC_BOOTING";}start(startup.clone(),r,d)}else if let Ok(mut inner)=startup.inner.lock(){inner.code="MAC_RUNTIME_UNAVAILABLE";}Ok(())
    }).on_window_event(|window,event|{if let WindowEvent::CloseRequested{api,..}=event{api.prevent_close();request_close(window.app_handle(),window.label());}}).build(tauri::generate_context!()).expect("Mac recovery Host unavailable");
    app.run(move|handle,event|{if let tauri::RunEvent::ExitRequested{api,..}=event{if !exit_host.exiting.load(Ordering::SeqCst){api.prevent_exit();request_close(handle,"main");}}});
}
