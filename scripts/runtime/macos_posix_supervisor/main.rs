//! Isolated native POSIX Core supervisor candidate. No active Tauri registration.
//! A private control pipe remains open for the owning Host lifetime. The real Core
//! receives its existing bounded stdin launch document then EOF, as before.
//! This helper does not interpret or publish credentials and never declares readiness.
mod data_root;
use std::{io::{self, Read, Write}, os::fd::{OwnedFd,FromRawFd,AsRawFd}, path::{Path, PathBuf}, process::{Child, Command, Stdio},
          os::unix::process::{CommandExt, ExitStatusExt}, sync::mpsc, thread, time::{Duration, Instant}};
extern "C" {
    fn aak_child_exit_pending(child_pid: i32) -> i32;
    fn aak_cleanup_owned_group(child_pid: i32) -> i32;
    fn aak_reaped_group_absent(former_child_pid: i32) -> i32;
    fn aak_private_lease(ends:*mut i32)->i32;
    fn aak_child_inherit_lease(fd:i32)->i32;
    #[cfg(target_os = "macos")]
    fn aak_macos_owned_local_data(path: *const std::ffi::c_char) -> i32;
}
const MAX_LAUNCH: usize = 64 * 1024;
const START_INPUT_TIMEOUT: Duration = Duration::from_secs(5);
const READINESS_BOUND: Duration = Duration::from_secs(30);
const GRACEFUL_BOUND: Duration = Duration::from_secs(8);
const CLEANUP_BOUND: Duration = Duration::from_secs(3);
const POLL: Duration = Duration::from_millis(25);
// Matches the C helper's non-success observation state.
const GROUP_REAP_THEN_VERIFY_ABSENT: i32 = -2;

#[derive(Clone, Copy)] enum Control { HostObservedReady, RequestExit, LeaseLost, Invalid }
fn event(s: &str) { let _ = writeln!(io::stdout().lock(), "{s}"); }
fn failure(code: &str) -> i32 { event(&format!("{{\"state\":\"REFUSED\",\"code\":\"{code}\"}}")); 2 }

fn exact_leaf(path: &Path, executable: bool) -> Result<PathBuf, &'static str> {
    use std::os::unix::fs::PermissionsExt;
    if !path.is_absolute() || path.canonicalize().ok().as_deref() != Some(path) { return Err("PATH_UNCONFIRMED") }
    let meta = path.symlink_metadata().map_err(|_| "PATH_UNCONFIRMED")?;
    if meta.file_type().is_symlink() || !meta.is_file() || meta.len() == 0
        || (executable && meta.permissions().mode() & 0o100 == 0) { return Err("PATH_UNCONFIRMED") }
    Ok(path.to_path_buf())
}

// Match the Phase1 proposed bundle shape. No PATH resolution, suffix substitution,
// fallback interpreter, external-dev profile, or arbitrary program selection.
fn input_paths(core: &Path, data: &Path) -> Result<(PathBuf, PathBuf), &'static str> {
    let core = exact_leaf(core, true)?;
    let macos = core.parent().ok_or("PATH_UNCONFIRMED")?;
    let contents = macos.parent().ok_or("PATH_UNCONFIRMED")?;
    if core.file_name().and_then(|p| p.to_str()) != Some("archeaxis-api")
        || macos.file_name().and_then(|p| p.to_str()) != Some("MacOS")
        || contents.file_name().and_then(|p| p.to_str()) != Some("Contents")
        || contents.parent().and_then(|p| p.extension()).and_then(|p| p.to_str()) != Some("app")
        || !data.is_absolute() || data.canonicalize().ok().as_deref() != Some(data)
        || data.starts_with(contents) || contents.starts_with(data) { return Err("PATH_UNCONFIRMED") }
    let dm = data.symlink_metadata().map_err(|_| "PATH_UNCONFIRMED")?;
    if !dm.is_dir() || dm.file_type().is_symlink() { return Err("PATH_UNCONFIRMED") }
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::ffi::OsStrExt;
        let path = std::ffi::CString::new(data.as_os_str().as_bytes()).map_err(|_| "PATH_UNCONFIRMED")?;
        if unsafe { aak_macos_owned_local_data(path.as_ptr()) } != 1 { return Err("PATH_UNCONFIRMED") }
        data_root::verify_existing(data)?;
    }
    // Future native Host must establish signed bundle/held local data-root identity.
    // Here we don't create or migrate the workspace or open original materials.
    let workspace = data.join("archeaxis.sqlite");
    match workspace.symlink_metadata() {
        Ok(m) if !m.is_file() || m.file_type().is_symlink() => return Err("PATH_UNCONFIRMED"),
        Ok(_) => { exact_leaf(&workspace, false)?; }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {},
        Err(_) => return Err("PATH_UNCONFIRMED"),
    }
    Ok((core, workspace))
}

struct Owned { child: Child, pid: i32, reaped: bool, _lifetime: OwnedFd }
impl Owned {
    fn pending(&self) -> i32 { unsafe { aak_child_exit_pending(self.pid) } }
    fn cleanup_and_reap(&mut self) -> (i32, Option<std::process::ExitStatus>) {
        if self.reaped { return (-1, None); }
        let cleanup = unsafe { aak_cleanup_owned_group(self.pid) };
        if cleanup == GROUP_REAP_THEN_VERIFY_ABSENT {
            // Darwin may report EPERM even for an exited leader with no
            // living group member. Do not classify that error as success.
            // Reap the exact exited direct child before a read-only query.
            if self.pending() != 1 { return (-1, None); }
            let result = self.child.wait().ok();
            self.reaped = result.is_some();
            let verified = self.reaped
                && unsafe { aak_reaped_group_absent(self.pid) } == 1;
            return (if verified { 0 } else { -1 }, result);
        }
        if cleanup < 0 { return (cleanup, None); }
        let deadline = Instant::now() + CLEANUP_BOUND;
        while Instant::now() < deadline {
            match self.pending() {
                1 => { let result = self.child.wait().ok(); self.reaped = result.is_some(); return (cleanup, result); }
                0 => thread::sleep(POLL),
                _ => return (cleanup, None),
            }
        }
        (cleanup, None)
    }
}
impl Drop for Owned { fn drop(&mut self) { if !self.reaped { let _ = self.cleanup_and_reap(); } } }

fn supervise(core: PathBuf, workspace: PathBuf, port: u16, mut launch: Vec<u8>, controls: mpsc::Receiver<Control>) -> i32 {
    // Check the private lease before starting the child. The helper never launches
    // on an already-closed or malformed lease. A subsequent EOF is handled below.
    match controls.try_recv() {
        Ok(_) | Err(mpsc::TryRecvError::Disconnected) => { launch.fill(0); return failure("LEASE_NOT_ACTIVE"); }
        Err(mpsc::TryRecvError::Empty) => {}
    }
    let mut cmd = Command::new(core);
    cmd.arg(&workspace).arg(port.to_string()).current_dir(workspace.parent().unwrap())
        .env_clear().stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).process_group(0);
    // No inherited proxy, Python, model, credential, or path overrides. The
    // authenticated real Core receives exactly the trusted private launch bytes.
    // Host-generated scheduler/profile environment requires separate reviewed
    // integration; absent that qualification, this candidate is not product-ready.
    let mut ends=[-1i32;2];if unsafe{aak_private_lease(ends.as_mut_ptr())}<0 {launch.fill(0);return failure("CORE_LEASE_UNAVAILABLE");}
    let read=unsafe{OwnedFd::from_raw_fd(ends[0])};let write=unsafe{OwnedFd::from_raw_fd(ends[1])};let fd=read.as_raw_fd();if fd<3 {launch.fill(0);return failure("CORE_LEASE_UNAVAILABLE");}
    cmd.env("ARCHEAXIS_CORE_LIFETIME_FD",fd.to_string());
    unsafe{cmd.pre_exec(move||if aak_child_inherit_lease(fd)==0 {Ok(())}else{Err(io::Error::last_os_error())});}
    let spawned = cmd.spawn();drop(read);
    let mut child = match spawned { Ok(c) => c, Err(_) => { launch.fill(0); return failure("CORE_SPAWN_FAILED"); } };
    let Ok(pid) = i32::try_from(child.id()) else { let _ = child.kill(); let _ = child.wait(); launch.fill(0); return failure("CORE_PID_UNCONFIRMED") };
    let mut owned = Owned { child, pid, reaped: false, _lifetime:write };
    event(&format!("{{\"state\":\"SPAWNED_NOT_READY\",\"pid\":{pid}}}"));
    let stdin = owned.child.stdin.take();
    // A pipe write can block if a child never reads. Run it separately while the
    // owner observes the lease and bounded startup. Group cleanup closes the pipe.
    let (delivered_tx, delivered_rx) = mpsc::sync_channel(1);
    thread::spawn(move || {
        let result = stdin.is_some_and(|mut pipe| pipe.write_all(&launch).is_ok());
        launch.fill(0);
        let _ = delivered_tx.send(result);
    });
    let start_deadline = Instant::now() + START_INPUT_TIMEOUT;
    let mut delivered = false;
    let mut host_observed_ready = false;
    let readiness_deadline = Instant::now() + READINESS_BOUND;
    let mut exit_deadline = None;
    let reason = loop {
        match owned.pending() { 1 => break "CORE_EXIT_OBSERVED", 0 => {}, _ => break "CHILD_IDENTITY_UNCONFIRMED" }
        if !delivered {
            match delivered_rx.try_recv() {
                Ok(true) => { delivered = true; event("{\"state\":\"LAUNCH_STDIN_CLOSED_NOT_READY\"}"); }
                Ok(false) | Err(mpsc::TryRecvError::Disconnected) => break "LAUNCH_INPUT_FAILED",
                Err(mpsc::TryRecvError::Empty) if Instant::now() >= start_deadline => break "LAUNCH_INPUT_TIMEOUT",
                _ => {}
            }
        }
        match controls.recv_timeout(POLL) {
            Ok(Control::LeaseLost) | Err(mpsc::RecvTimeoutError::Disconnected) => break "HOST_LEASE_LOST",
            Ok(Control::Invalid) => break "CONTROL_INVALID",
            Ok(Control::HostObservedReady) if delivered => { host_observed_ready = true; }
            Ok(Control::HostObservedReady) => break "CONTROL_INVALID",
            Ok(Control::RequestExit) if exit_deadline.is_none() => exit_deadline = Some(Instant::now() + GRACEFUL_BOUND),
            Ok(Control::RequestExit) => {}, // no extension of the same deadline
            Err(mpsc::RecvTimeoutError::Timeout) => {},
        }
        if exit_deadline.is_some_and(|d| Instant::now() >= d) { break "EXIT_DEADLINE_EXPIRED"; }
        if !host_observed_ready && Instant::now() >= readiness_deadline { break "HOST_READINESS_NOT_OBSERVED"; }
    };
    let (cleanup, status) = owned.cleanup_and_reap();
    let code = status.as_ref().and_then(|s| s.code()).map(|n|n.to_string()).unwrap_or("null".into());
    let signal = status.as_ref().and_then(|s|s.signal()).map(|n|n.to_string()).unwrap_or("null".into());
    let reaped = status.is_some();
    // This is process observation only. Even natural exit 0 is not authenticated
    // graceful shutdown, readiness, persistence, or proof descendants reaped.
    event(&format!("{{\"state\":\"EXIT_OBSERVATION\",\"pid\":{pid},\"reason\":\"{reason}\",\"exit_code\":{code},\"signal\":{signal},\"group_cleanup_result\":{cleanup},\"direct_child_reaped\":{reaped},\"native_ready\":false,\"graceful_qualified\":false}}"));
    if !reaped || cleanup < 0 { 3 }
    else if reason == "CORE_EXIT_OBSERVED" && status.is_some_and(|s| s.code() == Some(0)) { 0 }
    else { 4 }
}

fn run() -> i32 {
    let mut args = std::env::args_os().skip(1).peekable();
    if args.peek().is_some_and(|a|a=="--prepare-data"||a=="--bind-data") {let mode=args.next().unwrap();let Some(path)=args.next()else{return failure("ARGUMENTS_INVALID")};if args.next().is_some(){return failure("ARGUMENTS_INVALID")}
        let result=if mode=="--prepare-data"{data_root::prepare(Path::new(&path))}else{data_root::bind(Path::new(&path))};return match result{Ok(value)=>{event(&value);0},Err(code)=>failure(code)};}

    let (Some(core), Some(data), Some(port), None) = (args.next(), args.next(), args.next(), args.next()) else { return failure("ARGUMENTS_INVALID") };
    let Some(port) = port.to_str().and_then(|text| text.parse::<u16>().ok()).filter(|p| *p != 0) else { return failure("PORT_INVALID") };
    let (core, workspace) = match input_paths(Path::new(&core), Path::new(&data)) { Ok(p) => p, Err(e) => return failure(e) };
    let (frame_tx, frame_rx) = mpsc::sync_channel(1);
    let (control_tx, control_rx) = mpsc::sync_channel(4);
    thread::spawn(move || {
        let mut input = io::stdin().lock();
        let mut length = [0u8; 4];
        if input.read_exact(&mut length).is_err() { return; }
        let length = u32::from_be_bytes(length) as usize;
        if length == 0 || length > MAX_LAUNCH { return; }
        let mut launch = vec![0u8; length];
        if input.read_exact(&mut launch).is_err() { launch.fill(0); return; }
        if frame_tx.send(launch).is_err() { return; }
        loop {
            let mut command = [0u8];
            let item = match input.read(&mut command) { Ok(1) if command[0] == b'S' => Control::RequestExit, Ok(1) if command[0] == b'R' => Control::HostObservedReady, Ok(0) => Control::LeaseLost, _ => Control::Invalid };
            if control_tx.send(item).is_err() || !matches!(item, Control::RequestExit | Control::HostObservedReady) { return; }
        }
    });
    match frame_rx.recv_timeout(START_INPUT_TIMEOUT) {
        Ok(frame) => supervise(core, workspace, port, frame, control_rx),
        Err(_) => failure("LAUNCH_FRAME_INVALID_OR_TIMEOUT"),
    }
}
fn main() { std::process::exit(run()) }
