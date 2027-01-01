//! Native Mac Host session, shared transport boundary. No path/secret exposure to the UI.
use serde_json::{json,Value};
use sha2::{Digest,Sha256};
use std::{collections::BTreeMap, fs, io::{BufRead,BufReader,Read,Write}, net::TcpListener,
    path::{Path,PathBuf}, process::{Child,ChildStdin,Command,Stdio}, sync::mpsc,
    thread,time::{Duration,Instant}};
use crate::macos_host_layout::{Observation,exact_regular_member};
const ROUTES: &str = include_str!("../../services/python-workers/routes.json");
const PROFILE_SCHEMA: &str = "archeaxis.macos-backend-runtime/v2";
const LIMIT: usize = 64*1024;
const READY_TIMEOUT: Duration = Duration::from_secs(25);
const STOP_TIMEOUT: Duration = Duration::from_secs(12);
const GUARDIAN: &str = "MacOS/aaos-posix-supervisor";
const REFUSED: &str = "MAC_RUNTIME_UNAVAILABLE";
pub(crate) fn read_only(operation:&crate::core_bridge::Operation)->bool{use crate::core_bridge::Operation::*;matches!(operation,SystemVersion|UiStateRead|SourcesList|SourceGet|DocumentsList|DocumentGet)}

#[derive(Debug,serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Member { bytes:u64, sha256:String }
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Seal { schema:String, files:BTreeMap<String,Member> }
#[derive(serde::Deserialize)]
struct Routes { schema:String, routes:BTreeMap<String,Vec<String>> }

#[derive(serde::Deserialize)]
#[serde(tag="state",deny_unknown_fields)]
enum DataAdmission { #[serde(rename="NEW")] New{device_id:String,bootstrap_nonce:String}, #[serde(rename="BOUND")] Bound{device_id:String,workspace_id:String,restore_epoch:String} }
pub(crate) struct BoundResources { observation:Observation, guardian:PathBuf, routes:Vec<Value>, admission:DataAdmission }
const DATA_REFUSED:&str="MAC_DATA_IDENTITY_UNCONFIRMED";
fn epoch_valid(value:&str)->bool{value=="initial"||valid_hex(value,32)}
fn prepare_data(guardian:&Path,data:&Path)->Result<DataAdmission,String>{
    let response=Command::new(guardian).arg("--prepare-data").arg(data).env_clear().stdin(Stdio::null()).stderr(Stdio::null()).output().map_err(|_|DATA_REFUSED)?;
    if !response.status.success()||response.stdout.len()>512{return Err(DATA_REFUSED.into());}
    let admission:DataAdmission=serde_json::from_slice(&response.stdout).map_err(|_|DATA_REFUSED)?;
    match &admission{DataAdmission::New{device_id,bootstrap_nonce} if valid_hex(device_id,32)&&valid_hex(bootstrap_nonce,32)=>{},DataAdmission::Bound{device_id,workspace_id,restore_epoch} if valid_hex(device_id,32)&&valid_hex(workspace_id,32)&&epoch_valid(restore_epoch)=>{},_=>return Err(DATA_REFUSED.into())}Ok(admission)
}
fn bind_data(guardian:&Path,data:&Path,admission:DataAdmission,workspace:&str,epoch:&str)->Result<(),String>{
    if !valid_hex(workspace,32)||!epoch_valid(epoch){return Err(DATA_REFUSED.into());}
    match admission {
        DataAdmission::Bound{workspace_id,restore_epoch,..}=>{if workspace_id!=workspace||restore_epoch!=epoch{return Err(DATA_REFUSED.into());}Ok(())},
        DataAdmission::New{device_id,bootstrap_nonce}=>{
            let mut child=Command::new(guardian).arg("--bind-data").arg(data).env_clear().stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_|DATA_REFUSED)?;
            let mut pipe=child.stdin.take().ok_or(DATA_REFUSED)?;let good=write!(pipe,"{device_id}\n{bootstrap_nonce}\n{workspace}\n{epoch}\n").is_ok();drop(pipe);
            let result=child.wait_with_output().map_err(|_|DATA_REFUSED)?;
            if !good||!result.status.success()||result.stdout.len()>128||serde_json::from_slice::<Value>(&result.stdout).ok()!=Some(json!({"state":"BOUND"})){return Err(DATA_REFUSED.into());}Ok(())
        }
    }
}
fn authenticate_workspace(port:u16,token:&str)->Result<(String,String),String>{
    let reply=crate::core_bridge::execute(port,token,crate::core_bridge::Request{operation:crate::core_bridge::Operation::UiStateRead,payload:json!({})})?;
    if reply.status!=200{return Err(DATA_REFUSED.into());}
    let id=reply.body["workspace_id"].as_str().filter(|v|valid_hex(v,32)).ok_or(DATA_REFUSED)?;
    let epoch=reply.body["restore_epoch"].as_str().filter(|v|epoch_valid(v)).ok_or(DATA_REFUSED)?;
    Ok((id.into(),epoch.into()))
}
fn valid_hex(s:&str,n:usize)->bool {s.len()==n&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
// v2 deliberately excludes the signed Host and the manifest itself from the
// runtime bytes closure. Their final relationship belongs to the external
// signed packaging receipt; the Host authenticates itself through Apple code
// signing, the expected Team/product and the pinned manifest below.
fn runtime_member_path(relative:&str)->bool{
    if relative.is_empty()||relative.contains(['\\',':','\0'])||relative.split('/').any(|p|p.is_empty()||p=="."||p==".."){return false}
    relative=="MacOS/archeaxis-api"||relative==GUARDIAN||
        relative.starts_with("Frameworks/Python.framework/")||
        relative.starts_with("Resources/workers/")||relative.starts_with("Resources/shared/")
}
fn validate_runtime_seal(seal:&Seal)->Result<(),String>{
    if seal.schema!=PROFILE_SCHEMA||seal.files.is_empty()||seal.files.iter().any(|(path,proof)|
        !runtime_member_path(path)||!valid_hex(&proof.sha256,64)||proof.bytes>512*1024*1024){return Err(REFUSED.into())}
    Ok(())
}
fn runtime_regular_member(root:&Path,relative:&str)->Result<PathBuf,String>{
    if !runtime_member_path(relative){return Err(REFUSED.into())}
    let mut path=root.to_path_buf();
    for part in relative.split('/'){
        path.push(part);let meta=fs::symlink_metadata(&path).map_err(|_|REFUSED)?;
        if meta.file_type().is_symlink(){return Err(REFUSED.into())}
    }
    let meta=fs::symlink_metadata(&path).map_err(|_|REFUSED)?;
    if !meta.is_file()||path.canonicalize().map_err(|_|REFUSED)?!=path{return Err(REFUSED.into())}
    Ok(path)
}
fn verify_declared_runtime_members(root:&Path,seal:&Seal)->Result<(),String>{
    validate_runtime_seal(seal)?;
    for relative in seal.files.keys(){
        let path=runtime_regular_member(root,relative)?;
        verify_member(root,&path,seal)?;
    }
    Ok(())
}
fn verify_member(root:&Path,path:&Path,seal:&Seal)->Result<(),String>{
    let relative=path.strip_prefix(root).map_err(|_|REFUSED)?.to_str().ok_or(REFUSED)?;
    let proof=seal.files.get(relative).ok_or(REFUSED)?;
    if !valid_hex(&proof.sha256,64)||proof.bytes>512*1024*1024 { return Err(REFUSED.into()); }
    let mut file=fs::File::open(path).map_err(|_|REFUSED)?; let meta=file.metadata().map_err(|_|REFUSED)?;
    if !meta.is_file()||meta.len()!=proof.bytes { return Err(REFUSED.into()); }
    let mut hash=Sha256::new(); let mut buf=[0u8;65536]; let mut total=0u64;
    loop { let n=file.read(&mut buf).map_err(|_|REFUSED)?; if n==0 {break} total+=n as u64;
        if total>proof.bytes { return Err(REFUSED.into()); } hash.update(&buf[..n]); }
    if total!=proof.bytes||format!("{:x}",hash.finalize())!=proof.sha256 { return Err(REFUSED.into()); } Ok(())
}
fn exact_routes(observation:&Observation,seal:&Seal)->Result<Vec<Value>,String>{
    let bytes=fs::read(&observation.routes).map_err(|_|REFUSED)?;
    // The staged Mac runtime cannot quietly substitute or omit an actual current source route.
    if bytes!=ROUTES.as_bytes(){return Err(REFUSED.into());}
    let parsed:Routes=serde_json::from_slice(&bytes).map_err(|_|REFUSED)?;
    if parsed.schema!="archeaxis.worker-routes/v1"||parsed.routes.len()!=18 {return Err(REFUSED.into());}
    let mut rows=Vec::new();
    for (cap,paths) in parsed.routes { if paths.len()!=1 {return Err(REFUSED.into());}
        let path=observation.observe_route_path(&paths[0]).map_err(str::to_owned)?;
        verify_member(&observation.contents,&path,seal)?;rows.push(json!({"capability":cap,"script":path})); }
    Ok(rows)
}
#[cfg(target_os="macos")]
fn verify_signed_bundle(observation:&Observation)->Result<(),String>{
    let team=option_env!("ARCHEAXIS_MAC_SIGNING_TEAM_ID").filter(|s|s.len()==10&&s.bytes().all(|b|b.is_ascii_uppercase()||b.is_ascii_digit())).ok_or("MAC_SIGNING_IDENTITY_UNCONFIGURED")?;
    let app=observation.contents.parent().ok_or(REFUSED)?;
    let status=Command::new("/usr/bin/codesign").args(["--verify","--deep","--strict"]).arg(app).env_clear().stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().map_err(|_|REFUSED)?;
    if !status.success(){return Err("MAC_BUNDLE_SIGNATURE_UNCONFIRMED".into());}
    let output=Command::new("/usr/bin/codesign").args(["-dv","--verbose=4"]).arg(app).env_clear().output().map_err(|_|REFUSED)?;
    let text=std::str::from_utf8(&output.stderr).map_err(|_|REFUSED)?;
    if !output.status.success()||!text.lines().any(|line|line==format!("TeamIdentifier={team}"))||!text.lines().any(|line|line=="Identifier=com.archeaxis.workspace") {return Err("MAC_BUNDLE_IDENTITY_UNCONFIRMED".into());}
    Ok(())
}
#[cfg(target_os="macos")]
impl BoundResources {
    pub(crate) fn verify(resources:&Path,data:&Path)->Result<Self,String>{
        let observation=Observation::from_bundle(resources,data).map_err(str::to_owned)?;
        if std::env::current_exe().map_err(|_|REFUSED)?.canonicalize().map_err(|_|REFUSED)?!=observation.host{return Err("MAC_HOST_EXECUTABLE_IDENTITY_UNCONFIRMED".into());}
        verify_signed_bundle(&observation)?;
        // The path is selected by Tauri app_local_data_dir only; this phase does not
        // provision or migrate a data root. Guardian independently checks local ownership.
        if data.file_name().and_then(|x|x.to_str())!=Some("com.archeaxis.workspace")||!data.is_absolute()||data.parent().is_none_or(|p|p.canonicalize().ok().as_deref()!=Some(p)){return Err("MAC_DATA_ROOT_UNCONFIRMED".into());}
        let guardian=exact_regular_member(&observation.contents,Path::new(GUARDIAN)).map_err(str::to_owned)?;
        let expected=option_env!("ARCHEAXIS_MAC_RUNTIME_MANIFEST_SHA256").filter(|v|valid_hex(v,64)).ok_or("MAC_BUNDLE_MANIFEST_IDENTITY_UNCONFIGURED")?;
        let mut bytes=Vec::new();fs::File::open(&observation.manifest).map_err(|_|REFUSED)?.take(16*1024*1024+1).read_to_end(&mut bytes).map_err(|_|REFUSED)?;
        if bytes.len()>16*1024*1024||format!("{:x}",Sha256::digest(&bytes))!=expected{return Err("MAC_BUNDLE_MANIFEST_IDENTITY_UNCONFIRMED".into());}
        let seal:Seal=serde_json::from_slice(&bytes).map_err(|_|REFUSED)?;
        verify_declared_runtime_members(&observation.contents,&seal)?;
        // These existing required paths were already observed as nonempty,
        // regular members; absence from the pinned v2 seal still refuses.
        for path in [&observation.core,&observation.python,&observation.routes,&observation.text_worker,&guardian] {verify_member(&observation.contents,path,&seal)?;}
        let routes=exact_routes(&observation,&seal)?;
        let admission=prepare_data(&guardian,data)?;
        Ok(Self{observation,guardian,routes,admission})
    }
}
fn token()->Result<String,String>{let mut bytes=[0u8;32];getrandom::fill(&mut bytes).map_err(|_|REFUSED)?;Ok(bytes.iter().map(|b|format!("{b:02x}")).collect())}
fn launch_document(resources:&BoundResources,human:&str,machine:&str,session:&str)->Result<Vec<u8>,String>{
    if !valid_hex(human,64)||!valid_hex(machine,64)||human==machine||!valid_hex(session,32){return Err(REFUSED.into());}
    let document=json!({"launch_token":human,"machine_token":machine,"session_id":session,"actor":"human","protocol":"archeaxis.desktop-launch/v2","text_worker":{"python":resources.observation.python,"script":resources.observation.text_worker,"staging":resources.observation.app_data.join("worker-staging"),"routes":resources.routes}});
    let bytes=serde_json::to_vec(&document).map_err(|_|REFUSED)?;if bytes.len()>LIMIT {return Err(REFUSED.into());}Ok(bytes)
}
fn client()->Result<reqwest::blocking::Client,String>{reqwest::blocking::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_millis(500)).build().map_err(|_|REFUSED.into())}
fn get_version(port:u16,token:&str)->Result<bool,String>{
    let response=client()?.get(format!("http://127.0.0.1:{port}/api/v1/system/version")).header("X-ArcheAxis-Launch-Token",token).send().map_err(|_|REFUSED)?;
    if response.status().as_u16()!=200{return Ok(false)} let mut bytes=Vec::new();response.take(4097).read_to_end(&mut bytes).map_err(|_|REFUSED)?;
    Ok(bytes.len()<=4096&&serde_json::from_slice::<Value>(&bytes).is_ok_and(|v|v["runtime"]=="archeaxis-api"&&v["schema_version"].is_number()))
}
fn ack_valid(v:&Value,session:&str)->bool{v["schema"]=="archeaxis.session-shutdown/v1"&&v["session_id"]==session&&v["state"]=="draining"}
fn exit_valid(v:&Value)->bool{v["state"]=="EXIT_OBSERVATION"&&v["reason"]=="CORE_EXIT_OBSERVED"&&v["exit_code"]==0&&v["signal"].is_null()&&v["direct_child_reaped"]==true&&v["group_cleanup_result"].as_i64().is_some_and(|n|n>=0)&&v["native_ready"]==false&&v["graceful_qualified"]==false}

pub(crate) struct Session { pub(crate) port:u16,pub(crate) token:String,session:String,bound:Option<(String,String)>,child:Child,lease:Option<ChildStdin>,events:mpsc::Receiver<Value> }
impl Session {
    pub(crate) fn launch(resources:BoundResources)->Result<Self,String>{
        let human=token()?;let machine=token()?;let session=token()?[..32].to_owned();let frame=launch_document(&resources,&human,&machine,&session)?;
        let port=TcpListener::bind(("127.0.0.1",0)).and_then(|s|s.local_addr().map(|a|a.port())).map_err(|_|REFUSED)?;
        let mut child=Command::new(&resources.guardian).arg(&resources.observation.core).arg(&resources.observation.app_data).arg(port.to_string()).env_clear().stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_|REFUSED)?;
        let Some(mut lease)=child.stdin.take() else{let _=child.kill();let _=child.wait();return Err(REFUSED.into())};let Some(output)=child.stdout.take() else{drop(lease);let _=child.wait();return Err(REFUSED.into())};
        let (tx,events)=mpsc::sync_channel(8);
        thread::spawn(move||{let mut reader=BufReader::new(output);loop{let mut line=String::new();match (&mut reader).take(4097).read_line(&mut line){Ok(n) if n>0&&n<=4096=>{},_=>break}let Ok(event)=serde_json::from_str::<Value>(&line) else {break};if tx.send(event).is_err(){break}}});
        let mut frame=frame;let delivered=lease.write_all(&(frame.len() as u32).to_be_bytes()).and_then(|_|lease.write_all(&frame)).and_then(|_|lease.flush()).is_ok();frame.fill(0);
        let mut state=Self{port,token:human,session,bound:None,child,lease:Some(lease),events};
        if !delivered{return Err(REFUSED.into());}
        let deadline=Instant::now()+READY_TIMEOUT;let mut stdin_closed=false;
        while Instant::now()<deadline&&state.alive(){
            while let Ok(e)=state.events.try_recv(){if e["state"]=="LAUNCH_STDIN_CLOSED_NOT_READY"{stdin_closed=true}else if e["state"]=="EXIT_OBSERVATION"||e["state"]=="REFUSED"{return Err(REFUSED.into())}}
            if stdin_closed&&get_version(port,&state.token).unwrap_or(false)&&state.alive(){let (workspace,epoch)=authenticate_workspace(port,&state.token)?;
                bind_data(&resources.guardian,&resources.observation.app_data,resources.admission,&workspace,&epoch)?;
                state.bound=Some((workspace,epoch));state.lease.as_mut().ok_or(REFUSED)?.write_all(b"R").map_err(|_|REFUSED)?;return Ok(state)}
            thread::sleep(Duration::from_millis(50));
        }Err(REFUSED.into())
    }
    pub(crate) fn alive(&mut self)->bool{matches!(self.child.try_wait(),Ok(None))}
    pub(crate) fn check_identity(&mut self)->Result<(),String>{
        if !self.alive(){return Err("CORE_WORKSPACE_CHANGED".into())}
        let actual=authenticate_workspace(self.port,&self.token)?;
        if self.bound.as_ref()!=Some(&actual)||!self.alive(){return Err("CORE_WORKSPACE_CHANGED".into())}
        Ok(())
    }
    pub(crate) fn shutdown(&mut self)->bool{
        let ack=client().and_then(|client|{let response=client.post(format!("http://127.0.0.1:{}/api/v1/system/shutdown",self.port)).header("X-ArcheAxis-Launch-Token",&self.token).json(&json!({"session_id":self.session})).send().map_err(|_|REFUSED)?;if response.status().as_u16()!=202{return Ok(false)}let mut bytes=Vec::new();response.take(4097).read_to_end(&mut bytes).map_err(|_|REFUSED)?;Ok(bytes.len()<=4096&&serde_json::from_slice::<Value>(&bytes).is_ok_and(|v|ack_valid(&v,&self.session)))}).unwrap_or(false);
        if ack{if let Some(pipe)=self.lease.as_mut(){let _=pipe.write_all(b"S");}}else{self.lease.take();}
        let deadline=Instant::now()+STOP_TIMEOUT;let mut exit=false;
        while Instant::now()<deadline {while let Ok(e)=self.events.try_recv(){exit|=exit_valid(&e);}if let Ok(Some(status))=self.child.try_wait(){while let Ok(e)=self.events.recv_timeout(Duration::from_millis(100)){exit|=exit_valid(&e);}self.lease.take();return ack&&exit&&status.success();}thread::sleep(Duration::from_millis(25));}
        self.lease.take();false
    }
}
impl Drop for Session{fn drop(&mut self){self.lease.take();let deadline=Instant::now()+Duration::from_secs(4);while Instant::now()<deadline{match self.child.try_wait(){Ok(Some(_))|Err(_)=>break,Ok(None)=>thread::sleep(Duration::from_millis(25))}}self.token.clear();self.session.clear();}}

#[cfg(test)] mod tests{use super::*;#[test]fn rejects_wrong_or_stale_shutdown_identity(){let good=json!({"schema":"archeaxis.session-shutdown/v1","session_id":"s","state":"draining"});assert!(ack_valid(&good,"s"));assert!(!ack_valid(&good,"other"));assert!(!ack_valid(&json!({"session_id":"s","state":"draining"}),"s"));}#[test]fn rejects_forced_or_unreaped_process_as_graceful(){let mut event=json!({"state":"EXIT_OBSERVATION","reason":"CORE_EXIT_OBSERVED","exit_code":0,"signal":null,"direct_child_reaped":true,"group_cleanup_result":1,"native_ready":false,"graceful_qualified":false});assert!(exit_valid(&event));event["direct_child_reaped"]=json!(false);assert!(!exit_valid(&event));event["direct_child_reaped"]=json!(true);event["reason"]=json!("HOST_LEASE_LOST");assert!(!exit_valid(&event));}#[test]fn token_shape_and_uniqueness(){let a=token().unwrap();let b=token().unwrap();assert!(valid_hex(&a,64)&&valid_hex(&b,64)&&a!=b);}}

#[cfg(test)]
#[test]
#[ignore = "owned historical Linux Core fixture, not Mac product qualification"]
fn actual_guardian_session_with_current_route_document() {
    let root=PathBuf::from(std::env::var_os("AAOS_PHASE3_HISTORICAL_FIXTURE").expect("private fixture"));
    let observation=Observation::from_bundle(&root.join("AAOS.app/Contents/Resources"),&root.join("com.archeaxis.workspace")).unwrap();
    let parsed:Routes=serde_json::from_str(ROUTES).unwrap();
    let mut routes=Vec::new();
    for (cap,path) in parsed.routes { assert_eq!(path.len(),1); routes.push(json!({"capability":cap,"script":observation.observe_route_path(&path[0]).unwrap()})); }
    assert_eq!(routes.len(),18);
    let guardian=exact_regular_member(&observation.contents,Path::new(GUARDIAN)).unwrap();
    // Test-only construction omits the Mac code-signature gate. All selected Core, guardian, Python and worker files actually exist.
    let admission=prepare_data(&guardian,&observation.app_data).unwrap();
    let mut session=Session::launch(BoundResources{observation,guardian,routes,admission}).expect("historical Core actual Host session");
    assert!(session.alive());assert!(get_version(session.port,&session.token).unwrap());assert!(!get_version(session.port,&"0".repeat(64)).unwrap());
    assert!(session.shutdown());assert!(!session.alive());assert!(root.join("com.archeaxis.workspace/archeaxis.sqlite").is_file());
}

#[cfg(test)]
#[test]
fn exact_host_operation_enum_read_only_subset() {
    use crate::core_bridge::Operation::*;
    for op in [SystemVersion,UiStateRead,SourcesList,SourceGet,DocumentsList,DocumentGet] { assert!(read_only(&op)); }
    for op in [SourceImport,DocumentCreate,DocumentDraft,DocumentRestore,DocumentExportSave,KnowledgeReview,UiStateRecover,WorkspaceRestorePreview] { assert!(!read_only(&op)); }
}

#[cfg(test)]
#[test]
#[ignore = "owned actual route fixture; read-only digest evidence"]
fn actual_current_route_digest_closure_refuses_wrong_identity() {
    let root=PathBuf::from(std::env::var_os("AAOS_PHASE3_HISTORICAL_FIXTURE").expect("private fixture"));
    let observation=Observation::from_bundle(&root.join("AAOS.app/Contents/Resources"),&root.join("data")).unwrap();
    let parsed:Routes=serde_json::from_str(ROUTES).unwrap();let mut files=BTreeMap::new();
    for paths in parsed.routes.values(){let path=observation.observe_route_path(&paths[0]).unwrap();let bytes=fs::read(&path).unwrap();let member=path.strip_prefix(&observation.contents).unwrap().to_str().unwrap().to_owned();files.insert(member,Member{bytes:bytes.len() as u64,sha256:format!("{:x}",Sha256::digest(&bytes))});}
    let mut seal=Seal{schema:PROFILE_SCHEMA.into(),files};assert_eq!(exact_routes(&observation,&seal).unwrap().len(),18);
    seal.files.values_mut().next().unwrap().sha256="0".repeat(64);assert!(exact_routes(&observation,&seal).is_err());
}

#[cfg(test)]
#[test]
#[ignore = "owned historical Linux projection/text-worker fixture; native Mac NOT_RUN"]
fn actual_first_and_reopen_device_workspace_binding() {
    let root=PathBuf::from(std::env::var_os("AAOS_PHASE4A_HISTORICAL_FIXTURE").unwrap());
    let data=root.join("com.archeaxis.workspace");assert!(!data.exists());let resources=root.join("AAOS.app/Contents/Resources");
    let observation=Observation::from_bundle(&resources,&data).unwrap();let guardian=exact_regular_member(&observation.contents,Path::new(GUARDIAN)).unwrap();
    let admission=prepare_data(&guardian,&data).unwrap();let device=match &admission{DataAdmission::New{device_id,..}=>device_id.clone(),_=>panic!("fixture unexpectedly bound")};
    let mut first=Session::launch(BoundResources{observation,guardian:guardian.clone(),routes:vec![],admission}).unwrap();
    let first_identity=authenticate_workspace(first.port,&first.token).unwrap();assert!(first.shutdown());
    let admission=prepare_data(&guardian,&data).unwrap();match &admission{DataAdmission::Bound{device_id,workspace_id,restore_epoch}=>{assert_eq!(device_id,&device);assert_eq!((workspace_id.clone(),restore_epoch.clone()),first_identity)},_=>panic!("binding missing")};
    let observation=Observation::from_bundle(&resources,&data).unwrap();let mut second=Session::launch(BoundResources{observation,guardian,routes:vec![],admission}).unwrap();
    assert_eq!(authenticate_workspace(second.port,&second.token).unwrap(),first_identity);assert!(second.shutdown());
}

#[cfg(test)]
#[test]
fn v2_runtime_seal_refuses_self_reference_legacy_and_unrelated_paths(){
    let member=||Member{bytes:1,sha256:"1".repeat(64)};
    let mut seal=Seal{schema:PROFILE_SCHEMA.into(),files:BTreeMap::from([("MacOS/archeaxis-api".into(),member())])};
    assert!(validate_runtime_seal(&seal).is_ok());
    for path in ["MacOS/ArcheAxis","Resources/backend-runtime-manifest.json","Resources/workers/../bad","Resources/workers//bad","Frameworks/Python.framework/../other","MacOS/other","Resources/workers/a\\b"]{
        seal.files.insert(path.into(),member());assert!(validate_runtime_seal(&seal).is_err());seal.files.remove(path);
    }
    seal.schema="archeaxis.macos-backend-runtime/v1".into();assert!(validate_runtime_seal(&seal).is_err());
}

#[cfg(test)]
#[test]
fn v2_runtime_seal_checks_all_declared_members_and_empty_regular_files(){
    let temp=tempfile::tempdir().unwrap();let root=temp.path().canonicalize().unwrap();
    fs::create_dir_all(root.join("Resources/shared")).unwrap();
    fs::write(root.join("Resources/shared/empty.py"),[]).unwrap();
    fs::write(root.join("Resources/shared/module.py"),b"exact").unwrap();
    let files=BTreeMap::from([
        ("Resources/shared/empty.py".into(),Member{bytes:0,sha256:format!("{:x}",Sha256::digest([]))}),
        ("Resources/shared/module.py".into(),Member{bytes:5,sha256:format!("{:x}",Sha256::digest(b"exact"))})]);
    let seal=Seal{schema:PROFILE_SCHEMA.into(),files};assert!(verify_declared_runtime_members(&root,&seal).is_ok());
    fs::write(root.join("Resources/shared/module.py"),b"drift").unwrap();assert!(verify_declared_runtime_members(&root,&seal).is_err());
}
