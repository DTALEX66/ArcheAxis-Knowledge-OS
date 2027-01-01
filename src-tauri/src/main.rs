#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod canvas_link;
#[cfg(any(windows, target_os = "macos"))]
mod core_bridge;
mod credentials;
mod model_inventory;
#[cfg(any(target_os = "macos", test))]
mod macos_host_layout;
#[cfg(target_os = "macos")]
mod macos_host_session;
#[cfg(target_os = "macos")]
mod macos_host;
#[cfg(target_os = "macos")]
mod macos_material;
#[cfg(target_os = "macos")]
mod macos_notes;
#[cfg(target_os = "macos")]
mod mac_workspace_recovery;
#[cfg(windows)]
mod openmaic_html_preview;
#[cfg(windows)]
mod siwc_auth;
#[cfg(any(windows, test))]
mod speech_policy;
#[cfg(any(windows, target_os = "macos"))]
mod ui_host_bridge;
#[cfg(windows)]
mod xiaoqi_voice;

// An explicit, process-local automation opt-in. WebView2 150+ ignores its
// environment switch overrides for elevated hosts; pass only a validated
// loopback debugging port through the native API. Ordinary launches omit it.
#[cfg(windows)]
fn webdriver_browser_args(port: Option<&str>) -> Result<Option<String>, &'static str> {
    let Some(port) = port else { return Ok(None) };
    if port.is_empty() || !port.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("WEBDRIVER_CDP_PORT_INVALID");
    }
    let port = port
        .parse::<u16>()
        .map_err(|_| "WEBDRIVER_CDP_PORT_INVALID")?;
    if port < 1024 {
        return Err("WEBDRIVER_CDP_PORT_INVALID");
    }
    Ok(Some(format!(
        "--remote-debugging-port={port} --remote-debugging-address=127.0.0.1"
    )))
}

#[cfg(windows)]
fn startup_window_size(work_area: Option<(f64, f64)>) -> (f64, f64) {
    // Logical pixels: leave room for native decorations and the taskbar at
    // higher display scaling, without changing any system display setting.
    let Some((width, height)) = work_area.filter(|(width, height)| {
        width.is_finite() && height.is_finite() && *width > 0.0 && *height > 0.0
    }) else {
        return (1280.0, 800.0);
    };
    (
        (width - 64.0).clamp(640.0, 1280.0),
        (height - 96.0).clamp(480.0, 800.0),
    )
}

#[cfg(all(test, windows))]
mod startup_window_tests {
    #[test]
    fn ordinary_and_scaled_work_areas_keep_the_window_inside_usable_space() {
        for (physical_width, physical_height, scale) in [
            (2560.0, 1400.0, 1.0),
            (1920.0, 1040.0, 1.5),
            (1920.0, 1040.0, 2.0),
            (1366.0, 728.0, 1.0),
        ] {
            let available = (physical_width / scale, physical_height / scale);
            let (width, height) = super::startup_window_size(Some(available));
            assert!(width >= 640.0 && height >= 480.0);
            assert!(width + 64.0 <= available.0);
            // The declared 480px layout floor takes precedence on very short
            // work areas; normal desktop work areas retain decoration space.
            if available.1 >= 576.0 {
                assert!(height + 96.0 <= available.1);
            } else {
                assert!(height < available.1);
            }
            assert!(width <= 1280.0 && height <= 800.0);
        }
    }

    #[test]
    fn missing_or_invalid_monitor_information_keeps_a_usable_normal_window() {
        for area in [None, Some((f64::NAN, 800.0)), Some((0.0, 0.0))] {
            assert_eq!(super::startup_window_size(area), (1280.0, 800.0));
        }
    }
}

#[cfg(all(test, windows))]
mod webdriver_browser_args_tests {
    #[test]
    fn ordinary_launch_has_no_debugging_and_opt_in_is_loopback_only() {
        assert_eq!(super::webdriver_browser_args(None), Ok(None));
        assert_eq!(
            super::webdriver_browser_args(Some("43123")),
            Ok(Some(
                "--remote-debugging-port=43123 --remote-debugging-address=127.0.0.1".into()
            ))
        );
        for invalid in [
            "",
            "0",
            "1023",
            "65536",
            "-1",
            "43123 --remote-debugging-address=0.0.0.0",
            " 43123",
        ] {
            assert!(super::webdriver_browser_args(Some(invalid)).is_err());
        }
    }
}
#[cfg(windows)]
#[path = "recovery.rs"]
mod recovery;

#[cfg(all(test, windows))]
mod recovery_contract_tests {
    use super::recovery::{
        sanitize_recovery_message, validate_enumerated_backup_name, RecoveryLogTailDto,
        RecoveryState, RecoveryStatusDto,
    };
    use super::{
        try_operation_guard, try_refresh_if_idle, DesktopBackend,
        RECOVERY_CANONICAL_CORE_UNAVAILABLE, RECOVERY_OPERATION_IN_PROGRESS,
        RECOVERY_STATE_UNAVAILABLE,
    };
    use std::sync::{Arc, Mutex};

    const BACKUP_DISPLAY_NAME: &str = "cognitive_os_20260823T010203_000000Z.sqlite";

    fn idle_backend() -> DesktopBackend {
        DesktopBackend {
            process: Arc::new(Mutex::new(None)),
            runtime: Arc::new(Mutex::new(None)),
            resolver: Arc::new(Mutex::new(None)),
            recovery: Arc::new(Mutex::new(RecoveryState::booting(false))),
            operations: Arc::new(Mutex::new(())),
            exiting: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        }
    }

    #[test]
    fn recovery_reads_skip_refresh_and_writes_fail_fast_while_an_operation_runs() {
        let state = idle_backend();
        let operation = state.operations.lock().expect("operation lock");

        assert_eq!(try_refresh_if_idle(&state), Ok(false));
        assert!(matches!(
            try_operation_guard(&state),
            Err(error) if error == RECOVERY_OPERATION_IN_PROGRESS
        ));

        drop(operation);
        assert_eq!(try_refresh_if_idle(&state), Ok(true));
    }

    #[test]
    fn a_poisoned_operation_lock_is_not_reported_as_busy() {
        let state = idle_backend();
        let operations = state.operations.clone();
        let _ = std::thread::spawn(move || {
            let _operation = operations.lock().expect("operation lock");
            panic!("poison operation lock");
        })
        .join();

        assert_eq!(
            try_refresh_if_idle(&state),
            Err(RECOVERY_STATE_UNAVAILABLE.to_owned())
        );
        assert!(matches!(
            try_operation_guard(&state),
            Err(error) if error == RECOVERY_STATE_UNAVAILABLE
        ));
    }

    fn contains_forbidden_key(value: &serde_json::Value, forbidden: &str) -> bool {
        match value {
            serde_json::Value::Object(object) => object.iter().any(|(key, nested)| {
                key.eq_ignore_ascii_case(forbidden) || contains_forbidden_key(nested, forbidden)
            }),
            serde_json::Value::Array(items) => items
                .iter()
                .any(|nested| contains_forbidden_key(nested, forbidden)),
            _ => false,
        }
    }

    fn contains_forbidden_text(value: &serde_json::Value, forbidden: &str) -> bool {
        match value {
            serde_json::Value::String(text) => text.contains(forbidden),
            serde_json::Value::Object(object) => object
                .values()
                .any(|nested| contains_forbidden_text(nested, forbidden)),
            serde_json::Value::Array(items) => items
                .iter()
                .any(|nested| contains_forbidden_text(nested, forbidden)),
            _ => false,
        }
    }

    #[test]
    fn sanitization_is_bounded_and_removes_tokens_paths_and_http_bodies() {
        let input = format!(
            "token=launch-secret C:\\Users\\Alex\\private\\vault.db \\ \\\\server\\share \\ \
             http://127.0.0.1:4312/api body={{\"secret\":\"value\"}} {}",
            "x".repeat(512)
        );
        let sanitized = sanitize_recovery_message(&input);

        assert!(sanitized.len() <= 240);
        for forbidden in [
            "launch-secret",
            "C:\\Users\\Alex\\private\\vault.db",
            "\\\\server\\share",
            "http://127.0.0.1:4312/api",
            "\"secret\":\"value\"",
        ] {
            assert!(!sanitized.contains(forbidden), "leaked {forbidden}");
        }
    }

    #[test]
    fn missing_core_error_code_remains_visible_after_recovery_sanitization() {
        assert_eq!(
            sanitize_recovery_message(RECOVERY_CANONICAL_CORE_UNAVAILABLE),
            "CORE_UNAVAILABLE"
        );
        let status = RecoveryState::failed(RECOVERY_CANONICAL_CORE_UNAVAILABLE).status(Vec::new());
        assert_eq!(status.message, "CORE_UNAVAILABLE");
        assert!(!status.backend_available);
    }

    #[test]
    fn restore_selection_rejects_traversal_and_unknown_backup_names() {
        let backups = [BACKUP_DISPLAY_NAME];

        assert!(validate_enumerated_backup_name(backups, BACKUP_DISPLAY_NAME).is_ok());
        for invalid in [
            "../private.axbak",
            "C:\\private.axbak",
            "backup/child.axbak",
            "unknown.axbak",
        ] {
            assert!(
                validate_enumerated_backup_name(backups, invalid).is_err(),
                "accepted {invalid}"
            );
        }
        let private_path = "C:\\Users\\Alex\\private\\cognitive_os_20260823T010203_000000Z.sqlite";
        assert!(
            validate_enumerated_backup_name([private_path], private_path).is_err(),
            "accepted an enumerated private path"
        );
    }

    #[test]
    fn invalid_backup_selection_diagnostic_is_fixed_and_contains_no_user_value() {
        let malicious_selection = "../private-token.sqlite";
        let mut state = RecoveryState::failed("Core startup is unavailable");

        state.record_diagnostic(super::RECOVERY_BACKUP_SELECTION_REJECTED);
        let logs = state.log_tail();

        assert_eq!(
            logs.lines.last().map(String::as_str),
            Some(super::RECOVERY_BACKUP_SELECTION_REJECTED)
        );
        assert!(!logs
            .lines
            .iter()
            .any(|line| line.contains(malicious_selection)));
    }

    #[test]
    fn safe_mode_stops_core_and_preserves_recovery_operations() {
        let mut state = RecoveryState::failed("Core startup is unavailable");

        state.enter_safe_mode();

        assert!(state.safe_mode());
        assert!(!state.may_start_core());
        assert!(!state.may_run_migrations());
        assert!(state.recovery_operations_available());
    }

    #[test]
    fn exit_dispatch_does_not_wait_for_a_long_operation_guard() {
        let operations = std::sync::Mutex::new(());
        let _long_operation = operations.lock().expect("hold long operation");
        let (sent, received) = std::sync::mpsc::sync_channel(1);

        super::dispatch_exit_immediately(|code| {
            sent.send(code).expect("record exit dispatch");
        });

        assert_eq!(
            received
                .recv_timeout(std::time::Duration::from_millis(100))
                .expect("exit dispatch was blocked"),
            0
        );
    }

    #[test]
    fn exit_trace_detail_only_records_known_application_exit_codes() {
        for (code, expected) in [
            (None, serde_json::json!({"exit_code": null})),
            (Some(0), serde_json::json!({"exit_code": 0})),
            (Some(1), serde_json::json!({"exit_code": 1})),
            (Some(-1), serde_json::json!({"exit_code": null})),
            (Some(i32::MAX), serde_json::json!({"exit_code": null})),
        ] {
            assert_eq!(super::application_exit_trace_detail(code), expected);
        }
    }

    #[test]
    fn exit_waits_off_event_loop_and_prevents_new_operations() {
        let state = idle_backend();
        let operations = state.operations.clone();
        let guard = operations.lock().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let started = std::time::Instant::now();
        super::begin_backend_exit(state.clone(), move |report| {
            tx.send(report).unwrap();
        });
        let (duplicate_tx, duplicate_rx) = std::sync::mpsc::channel();
        super::begin_backend_exit(state.clone(), move |_| {
            duplicate_tx.send(()).unwrap();
        });
        assert!(
            duplicate_rx
                .recv_timeout(std::time::Duration::from_millis(20))
                .is_err(),
            "duplicate close started another teardown"
        );
        assert!(started.elapsed() < std::time::Duration::from_millis(100));
        assert!(
            rx.recv_timeout(std::time::Duration::from_millis(50))
                .is_err(),
            "host exited before owner released operation"
        );
        assert!(try_operation_guard(&state).is_err());
        drop(guard);
        assert_eq!(
            rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap()["outcome"],
            "NO_OWNED_CORE"
        );
        assert!(
            try_operation_guard(&state).is_err(),
            "exit must not permit late startup"
        );
    }

    #[test]
    fn recovery_dtos_exclude_tokens_paths_and_request_response_bodies() {
        let unsafe_message = "token=launch-secret C:\\Users\\Alex\\private\\vault.db \
            http://127.0.0.1:4312/api request={\"body\":\"response-secret\"}";
        let private_backup =
            "C:\\Users\\Alex\\private\\cognitive_os_20260823T010203_000000Z.sqlite";
        let status = RecoveryStatusDto::failed(
            unsafe_message,
            vec![BACKUP_DISPLAY_NAME.into(), private_backup.into()],
        );
        let logs = RecoveryLogTailDto::new(vec![unsafe_message.into()]);
        let status = serde_json::to_value(status).expect("status must serialize");
        let logs = serde_json::to_value(logs).expect("logs must serialize");

        let status_object = status.as_object().expect("status DTO must be an object");
        assert!(status_object
            .get("state")
            .is_some_and(serde_json::Value::is_string));
        assert!(status_object
            .get("safe_mode")
            .is_some_and(serde_json::Value::is_boolean));
        assert!(status_object
            .get("backend_available")
            .is_some_and(serde_json::Value::is_boolean));
        assert!(status_object
            .get("message")
            .is_some_and(serde_json::Value::is_string));
        let backup_names = status_object
            .get("backups")
            .and_then(serde_json::Value::as_array)
            .expect("status DTO must contain backup display names");
        assert_eq!(backup_names.len(), 1);
        assert_eq!(backup_names[0].as_str(), Some(BACKUP_DISPLAY_NAME));

        let logs_object = logs.as_object().expect("log DTO must be an object");
        assert!(logs_object
            .get("lines")
            .is_some_and(serde_json::Value::is_array));

        for dto in [&status, &logs] {
            let object = dto.as_object().expect("recovery DTO must be an object");
            for forbidden in ["token", "path", "body", "request", "response", "secret"] {
                assert!(!object.contains_key(forbidden), "DTO exposed {forbidden}");
                assert!(
                    !contains_forbidden_key(dto, forbidden),
                    "DTO exposed nested {forbidden}"
                );
            }
            for forbidden in [
                "launch-secret",
                "C:\\Users\\Alex\\private\\vault.db",
                private_backup,
                "http://127.0.0.1:4312/api",
                "response-secret",
            ] {
                assert!(
                    !contains_forbidden_text(dto, forbidden),
                    "DTO serialized private value {forbidden}"
                );
            }
        }
    }
}

#[cfg(windows)]
#[path = "../../desktop/src-tauri/src/backend.rs"]
mod backend;
#[cfg(windows)]
#[path = "../../desktop/src-tauri/src/job.rs"]
mod job;
#[cfg(windows)]
#[path = "../../desktop/src-tauri/src/protocol.rs"]
mod protocol;
#[cfg(windows)]
#[path = "../../desktop/src-tauri/src/runtime.rs"]
mod runtime;

#[cfg(windows)]
use backend::{run_canonical_restore_backup, BackendProcess, CoreSpec};
#[cfg(windows)]
use recovery::{
    enumerate_backups, stage_backup_for_restore, validate_enumerated_backup_name, EnumeratedBackup,
    RecoveryLogTailDto, RecoveryState, RecoveryStatusDto,
};
#[cfg(windows)]
use serde::Serialize;
#[cfg(windows)]
use std::path::PathBuf;
#[cfg(windows)]
use std::sync::{Arc, Mutex, MutexGuard, TryLockError};
#[cfg(windows)]
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

#[cfg(windows)]
const RECOVERY_STATE_UNAVAILABLE: &str = "RECOVERY_STATE_UNAVAILABLE";
#[cfg(windows)]
const RECOVERY_RUNTIME_UNAVAILABLE: &str = "RECOVERY_RUNTIME_UNAVAILABLE";
#[cfg(windows)]
const RECOVERY_CANONICAL_CORE_UNAVAILABLE: &str = "CORE_UNAVAILABLE";
#[cfg(windows)]
const RECOVERY_RETRY_FAILED: &str = "RECOVERY_RETRY_FAILED";
#[cfg(windows)]
const RECOVERY_OPERATION_IN_PROGRESS: &str = "RECOVERY_OPERATION_IN_PROGRESS";
#[cfg(windows)]
const RECOVERY_BACKUP_INVALID: &str = "RECOVERY_BACKUP_INVALID";
#[cfg(windows)]
const RECOVERY_RESTORE_FAILED: &str = "RECOVERY_RESTORE_FAILED";
#[cfg(windows)]
const RECOVERY_BACKUP_SELECTION_REJECTED: &str = "Backup selection was rejected";

#[cfg(windows)]
fn launch_product_backend(runtime: &runtime::RuntimeSpec) -> Result<BackendProcess, String> {
    let spec = CoreSpec::beside_runtime(runtime)
        .ok_or_else(|| RECOVERY_CANONICAL_CORE_UNAVAILABLE.to_owned())?;
    BackendProcess::launch_core(&spec)
}

#[cfg(windows)]
#[derive(Clone)]
struct RuntimeResolutionContext {
    manifest_dir: PathBuf,
    resource_dir: PathBuf,
    local_data_dir: PathBuf,
    portable_root: Option<PathBuf>,
}

#[cfg(windows)]
impl RuntimeResolutionContext {
    fn resolve(&self) -> Result<runtime::RuntimeSpec, String> {
        runtime::resolve_runtime_with_portable_root(
            &self.manifest_dir,
            &self.resource_dir,
            &self.local_data_dir,
            cfg!(debug_assertions),
            self.portable_root.as_deref(),
        )
    }
}

#[cfg(windows)]
#[derive(Clone)]
struct DesktopBackend {
    process: Arc<Mutex<Option<BackendProcess>>>,
    runtime: Arc<Mutex<Option<runtime::RuntimeSpec>>>,
    resolver: Arc<Mutex<Option<RuntimeResolutionContext>>>,
    recovery: Arc<Mutex<RecoveryState>>,
    operations: Arc<Mutex<()>>,
    exiting: Arc<std::sync::atomic::AtomicBool>,
}

// Correlates close requests only. Draft truth stays in the mounted App, not a
// periodically copied native dirty flag. A late answer cannot approve a new request.
#[cfg(windows)]
#[derive(Default)]
struct ApplicationCloseRequests(Mutex<CloseRequestState>);

#[cfg(windows)]
#[derive(Default)]
struct CloseRequestState {
    sequence: u64,
    pending: Option<String>,
    confirmation_started: bool,
}

#[cfg(windows)]
impl CloseRequestState {
    fn request(&mut self) -> Result<(String, bool), String> {
        if let Some(id) = &self.pending {
            return Ok((id.clone(), false));
        }
        self.sequence = self
            .sequence
            .checked_add(1)
            .ok_or("CLOSE_REQUEST_EXHAUSTED")?;
        let id = format!("close-{}", self.sequence);
        self.pending = Some(id.clone());
        self.confirmation_started = false;
        Ok((id, true))
    }

    fn begin_confirmation(&mut self, id: &str) -> bool {
        if self.pending.as_deref() != Some(id) || self.confirmation_started {
            return false;
        }
        self.confirmation_started = true;
        true
    }

    fn finish(&mut self, id: &str, from_confirmation: bool) -> bool {
        if self.pending.as_deref() != Some(id) || self.confirmation_started != from_confirmation {
            return false;
        }
        self.pending = None;
        self.confirmation_started = false;
        true
    }
}

#[cfg(all(test, windows))]
mod application_close_tests {
    use super::CloseRequestState;

    #[test]
    fn duplicate_close_reuses_one_request_and_confirmation() {
        let mut state = CloseRequestState::default();
        let (id, fresh) = state.request().unwrap();
        assert!(fresh);
        assert_eq!(state.request().unwrap(), (id.clone(), false));
        assert!(state.begin_confirmation(&id));
        assert!(!state.begin_confirmation(&id));
        assert!(
            !state.finish(&id, false),
            "late clean reply cannot bypass confirmation"
        );
        assert!(state.finish(&id, true));
        assert!(!state.finish(&id, true), "one-shot decision");
    }

    #[test]
    fn cancel_then_new_edit_cannot_replay_an_old_reply() {
        let mut state = CloseRequestState::default();
        let (old, _) = state.request().unwrap();
        assert!(state.begin_confirmation(&old));
        assert!(state.finish(&old, true)); // user cancelled; Core was not touched
        let (new, fresh) = state.request().unwrap();
        assert!(fresh);
        assert_ne!(old, new);
        assert!(!state.finish(&old, false));
        assert!(!state.begin_confirmation(&old));
        assert!(state.finish(&new, false));
    }

    #[test]
    fn missing_frontend_uses_explicit_confirmation_and_rejects_late_clean() {
        let mut state = CloseRequestState::default();
        let (id, _) = state.request().unwrap();
        assert!(state.begin_confirmation(&id)); // native fallback reserves once
        assert!(!state.finish(&id, false));
        assert!(!state.begin_confirmation(&id));
        assert!(state.finish(&id, true));
        assert!(!state.finish(&id, false));
    }

    #[test]
    fn only_main_window_can_answer_or_request_exit() {
        assert!(super::close_window_allowed("main").is_ok());
        for label in ["", "inspector", "main-2"] {
            assert!(super::close_window_allowed(label).is_err());
        }
    }
}

#[cfg(windows)]
#[derive(Serialize)]
struct BackendInfo {
    ready: bool,
}

#[cfg(windows)]
#[derive(Serialize)]
struct RestoreReceiptDto {
    status: &'static str,
}

#[cfg(windows)]
fn record_failure(state: &DesktopBackend, message: &str) {
    if let Ok(mut recovery) = state.recovery.lock() {
        recovery.record_failure(message);
    }
}

#[cfg(windows)]
fn try_operation_guard(state: &DesktopBackend) -> Result<MutexGuard<'_, ()>, String> {
    if state.exiting.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("CORE_SHUTDOWN_IN_PROGRESS".into());
    }
    match state.operations.try_lock() {
        Ok(guard) if !state.exiting.load(std::sync::atomic::Ordering::SeqCst) => Ok(guard),
        Ok(_) => Err("CORE_SHUTDOWN_IN_PROGRESS".into()),
        Err(TryLockError::WouldBlock) => Err(RECOVERY_OPERATION_IN_PROGRESS.to_owned()),
        Err(TryLockError::Poisoned(_)) => Err(RECOVERY_STATE_UNAVAILABLE.to_owned()),
    }
}

#[cfg(windows)]
fn try_refresh_if_idle(state: &DesktopBackend) -> Result<bool, String> {
    let _operation = match state.operations.try_lock() {
        Ok(guard) => guard,
        Err(TryLockError::WouldBlock) => return Ok(false),
        Err(TryLockError::Poisoned(_)) => return Err(RECOVERY_STATE_UNAVAILABLE.to_owned()),
    };
    refresh_backend_state(state)?;
    Ok(true)
}

#[cfg(windows)]
fn record_invalid_backup_selection(state: &DesktopBackend) {
    if let Ok(mut recovery) = state.recovery.lock() {
        recovery.record_diagnostic(RECOVERY_BACKUP_SELECTION_REJECTED);
    }
}

#[cfg(windows)]
fn refresh_backend_state(state: &DesktopBackend) -> Result<(), String> {
    let (diagnostic, removed_process) = {
        let mut process = state
            .process
            .lock()
            .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?;
        let diagnostic = match process.as_mut() {
            Some(process) => process.exit_diagnostic(),
            None => return Ok(()),
        };
        match diagnostic {
            Ok(Some(message)) => {
                let removed = process.take();
                (Some(message), removed)
            }
            Ok(None) => (None, None),
            Err(message) => {
                let removed = process.take();
                (Some(message), removed)
            }
        }
    };
    drop(removed_process);
    if let Some(message) = diagnostic {
        record_failure(state, &message);
    }
    Ok(())
}

#[cfg(windows)]
fn current_runtime(state: &DesktopBackend) -> Result<Option<runtime::RuntimeSpec>, String> {
    state
        .runtime
        .lock()
        .map(|runtime| runtime.clone())
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())
}

#[cfg(windows)]
fn fresh_backups(runtime: Option<&runtime::RuntimeSpec>) -> Result<Vec<EnumeratedBackup>, String> {
    let Some(runtime) = runtime else {
        return Ok(Vec::new());
    };
    enumerate_backups(&runtime.data_dir)
}

#[cfg(windows)]
fn recovery_status_dto(
    state: &DesktopBackend,
    runtime: Option<&runtime::RuntimeSpec>,
) -> Result<RecoveryStatusDto, String> {
    let backups = match fresh_backups(runtime) {
        Ok(backups) => backups,
        Err(error) => {
            if let Ok(mut recovery) = state.recovery.lock() {
                recovery.record_diagnostic(&error);
            }
            Vec::new()
        }
    };
    let names = backups.into_iter().map(|backup| backup.name).collect();
    state
        .recovery
        .lock()
        .map(|recovery| recovery.status(names))
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())
}

#[cfg(windows)]
fn recovery_status_snapshot(state: &DesktopBackend) -> Result<RecoveryStatusDto, String> {
    state
        .recovery
        .lock()
        .map(|recovery| recovery.status(Vec::new()))
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())
}

#[cfg(windows)]
#[tauri::command]
async fn wait_for_core_exit(state: State<'_, DesktopBackend>) -> Result<RecoveryStatusDto, String> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};

    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || loop {
        // Inspect the current slot under the same operation lock as retry and
        // restore. A signal from a replaced child only prompts a fresh read.
        let handle = {
            let _operation = state
                .operations
                .lock()
                .map_err(|_| RECOVERY_STATE_UNAVAILABLE)?;
            refresh_backend_state(&state)?;
            let process = state
                .process
                .lock()
                .map_err(|_| RECOVERY_STATE_UNAVAILABLE)?;
            match process.as_ref() {
                Some(process) => process
                    .exit_wait_handle()
                    .map_err(|_| RECOVERY_STATE_UNAVAILABLE)?,
                None => return recovery_status_snapshot(&state),
            }
        };
        // The duplicate keeps the kernel object alive without holding a host
        // lock or preventing the child from shutting down during a restore.
        if unsafe { WaitForSingleObject(HANDLE(handle.as_raw_handle()), INFINITE) } != WAIT_OBJECT_0
        {
            return Err(RECOVERY_STATE_UNAVAILABLE.to_owned());
        }
    })
    .await
    .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
#[tauri::command]
fn backend_info(state: State<'_, DesktopBackend>) -> Result<Option<BackendInfo>, String> {
    if !try_refresh_if_idle(&state)? {
        return Ok(None);
    }
    let backend = state
        .process
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?;
    Ok(backend.as_ref().map(|_| BackendInfo { ready: true }))
}

#[cfg(windows)]
#[tauri::command]
async fn ui_host_command(
    state: State<'_, DesktopBackend>,
    request: ui_host_bridge::contract::Request,
) -> Result<ui_host_bridge::contract::Response, String> {
    use ui_host_bridge::contract::Outcome;
    let Some(mapped) = ui_host_bridge::mapped(&request)? else {
        return Ok(ui_host_bridge::reply(
            &request,
            Outcome::Unavailable,
            Some("HOST_CONTRACT_MISSING"),
            None,
            None,
        ));
    };
    let identity = || core_bridge::Request {
        operation: core_bridge::Operation::UiStateRead,
        payload: serde_json::json!({}),
    };
    let before = core_command(state.clone(), identity()).await;
    if !before
        .as_ref()
        .is_ok_and(|value| ui_host_bridge::workspace_matches(&request, value))
    {
        return Ok(ui_host_bridge::reply(
            &request,
            Outcome::Rejected,
            Some("WORKSPACE_CHANGED"),
            None,
            None,
        ));
    }
    let result = core_command(state.clone(), mapped).await;
    let after = core_command(state, identity()).await;
    if !after
        .as_ref()
        .is_ok_and(|value| ui_host_bridge::workspace_matches(&request, value))
    {
        return Ok(ui_host_bridge::reply(
            &request,
            Outcome::Unknown,
            Some("WORKSPACE_CHANGED"),
            None,
            None,
        ));
    }
    Ok(ui_host_bridge::project(&request, result))
}
#[cfg(windows)]
#[tauri::command]
async fn model_inventory_read(
    window: tauri::Window,
    request: model_inventory::Request,
) -> Result<model_inventory::Inventory, model_inventory::Failure> {
    if window.label() != "main" {
        return Err(model_inventory::failure("WINDOW_FORBIDDEN"));
    }
    tauri::async_runtime::spawn_blocking(move || model_inventory::read(request))
        .await
        .map_err(|_| model_inventory::failure("NETWORK_FAILURE"))?
}

#[cfg(windows)]
#[tauri::command]
fn model_credential_create(window: tauri::Window, secret: String) -> Result<String, String> {
    if window.label() != "main" {
        return Err("CREDENTIAL_WINDOW_FORBIDDEN".into());
    }
    credentials::create(&credentials::NativeVault, secret.into_bytes()).map_err(str::to_owned)
}
#[cfg(windows)]
#[tauri::command]
fn model_credential_remove(window: tauri::Window, reference: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("CREDENTIAL_WINDOW_FORBIDDEN".into());
    }
    credentials::Vault::remove(&credentials::NativeVault, &reference).map_err(str::to_owned)
}

#[cfg(windows)]
#[tauri::command]
async fn core_command(
    state: State<'_, DesktopBackend>,
    request: core_bridge::Request,
) -> Result<core_bridge::Reply, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        // Concurrent reader commands share a brief state refresh. Wait for that
        // refresh instead of treating ordinary parallel reads as recovery work.
        let operation = state
            .operations
            .lock()
            .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?;
        if state.exiting.load(std::sync::atomic::Ordering::SeqCst) {
            return Err("CORE_SHUTDOWN_IN_PROGRESS".into());
        }
        refresh_backend_state(&state)?;
        let save_export = matches!(
            request.operation,
            core_bridge::Operation::DocumentExportSave
        );
        let export_binding = save_export.then(|| request.payload.clone());
        // Keep an export bound to the same workspace through both fetch and publication.
        let (port, token) = {
            let backend = state
                .process
                .lock()
                .map_err(|_| RECOVERY_STATE_UNAVAILABLE)?;
            let process = backend.as_ref().ok_or(RECOVERY_RUNTIME_UNAVAILABLE)?;
            (process.port, process.token.clone())
        };
        let _export_operation = if save_export {
            Some(operation)
        } else {
            drop(operation);
            None
        };
        let reply = core_bridge::execute(port, &token, request)?;
        {
            let backend = state
                .process
                .lock()
                .map_err(|_| RECOVERY_STATE_UNAVAILABLE)?;
            if backend
                .as_ref()
                .is_none_or(|process| process.port != port || process.token != token)
            {
                return Err("CORE_WORKSPACE_CHANGED".into());
            }
        }
        if save_export {
            let runtime = current_runtime(&state)?.ok_or(RECOVERY_RUNTIME_UNAVAILABLE)?;
            let body = core_bridge::save_export_for_request(
                &runtime.data_dir,
                &reply,
                export_binding.as_ref().unwrap(),
            )?;
            Ok(core_bridge::Reply { status: 200, body })
        } else {
            Ok(reply)
        }
    })
    .await
    .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
#[tauri::command]
async fn retry_backend(state: State<'_, DesktopBackend>) -> Result<BackendInfo, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || retry_backend_blocking(state))
        .await
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
fn retry_backend_blocking(state: DesktopBackend) -> Result<BackendInfo, String> {
    let _operation = try_operation_guard(&state)?;
    retry_backend_unlocked(state.clone())
}

#[cfg(windows)]
fn retry_backend_unlocked(state: DesktopBackend) -> Result<BackendInfo, String> {
    refresh_backend_state(&state)?;
    if let Some(existing) = state
        .process
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .as_ref()
    {
        let _ = existing;
        return Ok(BackendInfo { ready: true });
    }
    state
        .recovery
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .begin_retry();
    let runtime = match current_runtime(&state)? {
        Some(runtime) => runtime,
        None => {
            let resolver = state
                .resolver
                .lock()
                .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
                .clone()
                .ok_or_else(|| RECOVERY_RUNTIME_UNAVAILABLE.to_owned())?;
            match resolver.resolve() {
                Ok(runtime) => {
                    *state
                        .runtime
                        .lock()
                        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())? =
                        Some(runtime.clone());
                    state
                        .recovery
                        .lock()
                        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
                        .set_external_dev(runtime.external_dev);
                    runtime
                }
                Err(error) => {
                    record_failure(&state, &error);
                    return Err(RECOVERY_RUNTIME_UNAVAILABLE.to_owned());
                }
            }
        }
    };
    let launched = match launch_product_backend(&runtime) {
        Ok(process) => process,
        Err(error) => {
            record_failure(&state, &error);
            return Err(RECOVERY_RETRY_FAILED.to_owned());
        }
    };
    let info = BackendInfo { ready: true };
    *state
        .process
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())? = Some(launched);
    state
        .recovery
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .mark_ready();
    Ok(info)
}

#[cfg(windows)]
#[tauri::command]
fn recovery_status(state: State<'_, DesktopBackend>) -> Result<RecoveryStatusDto, String> {
    if !try_refresh_if_idle(&state)? {
        return recovery_status_snapshot(&state);
    }
    let runtime = current_runtime(&state)?;
    recovery_status_dto(&state, runtime.as_ref())
}

#[cfg(windows)]
#[tauri::command]
fn recovery_log_tail(state: State<'_, DesktopBackend>) -> Result<RecoveryLogTailDto, String> {
    try_refresh_if_idle(&state)?;
    state
        .recovery
        .lock()
        .map(|recovery| recovery.log_tail())
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())
}

#[cfg(windows)]
#[tauri::command]
async fn enter_safe_mode(state: State<'_, DesktopBackend>) -> Result<RecoveryStatusDto, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || enter_safe_mode_blocking(state))
        .await
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
fn enter_safe_mode_blocking(state: DesktopBackend) -> Result<RecoveryStatusDto, String> {
    let _operation = try_operation_guard(&state)?;
    state
        .recovery
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .enter_safe_mode();
    let process = state
        .process
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .take();
    if let Some(mut process) = process {
        process.shutdown();
    }
    let runtime = current_runtime(&state)?;
    recovery_status_dto(&state, runtime.as_ref())
}

#[cfg(windows)]
#[tauri::command]
async fn restore_backup(
    state: State<'_, DesktopBackend>,
    name: String,
) -> Result<RestoreReceiptDto, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || restore_backup_blocking(state, name))
        .await
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
fn restore_backup_blocking(
    state: DesktopBackend,
    name: String,
) -> Result<RestoreReceiptDto, String> {
    let _operation = try_operation_guard(&state)?;
    restore_backup_checked(state.clone(), name, None)
}

#[cfg(windows)]
// Caller must hold state.operations throughout restore and optional restart/readback.
fn restore_backup_checked(
    state: DesktopBackend,
    name: String,
    expected: Option<String>,
) -> Result<RestoreReceiptDto, String> {
    let runtime =
        current_runtime(&state)?.ok_or_else(|| RECOVERY_RUNTIME_UNAVAILABLE.to_owned())?;
    if expected.is_some() && runtime.external_dev {
        return Err("WORKSPACE_RESTORE_REQUIRES_OWNED_CANONICAL_CORE".into());
    }
    // Resolve once, before stopping the current Core or staging a backup.
    // The selected Core is passed to the Rust-only restore path even if the
    // executable later disappears; no Python fallback may write the workspace.
    let core = CoreSpec::beside_runtime(&runtime).ok_or_else(|| {
        if expected.is_some() {
            "WORKSPACE_RESTORE_REQUIRES_OWNED_CANONICAL_CORE".to_owned()
        } else {
            RECOVERY_CANONICAL_CORE_UNAVAILABLE.to_owned()
        }
    })?;
    if let Some(ref sha) = expected {
        let id = name
            .strip_suffix(".sqlite")
            .ok_or(RECOVERY_BACKUP_INVALID)?;
        workspace_preview_blocking(&state, id, sha)?;
    }
    let backups = enumerate_backups(&runtime.data_dir).map_err(|error| {
        if let Ok(mut recovery) = state.recovery.lock() {
            recovery.record_diagnostic(&error);
        }
        RECOVERY_BACKUP_INVALID.to_owned()
    })?;
    if validate_enumerated_backup_name(backups.iter().map(|backup| backup.name.as_str()), &name)
        .is_err()
    {
        record_invalid_backup_selection(&state);
        return Err(RECOVERY_BACKUP_INVALID.to_owned());
    }
    let initially_selected = match backups.into_iter().find(|backup| backup.name == name) {
        Some(selected) => selected,
        None => {
            record_invalid_backup_selection(&state);
            return Err(RECOVERY_BACKUP_INVALID.to_owned());
        }
    };
    state
        .recovery
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .enter_safe_mode();
    let process = state
        .process
        .lock()
        .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
        .take();
    if let Some(mut process) = process {
        process.shutdown();
    }
    let fresh_backups = enumerate_backups(&runtime.data_dir).map_err(|error| {
        if let Ok(mut recovery) = state.recovery.lock() {
            recovery.record_safe_mode_failure(&error);
        }
        RECOVERY_BACKUP_INVALID.to_owned()
    })?;
    let selected = match fresh_backups.into_iter().find(|backup| backup.name == name) {
        Some(selected) => selected,
        None => {
            record_invalid_backup_selection(&state);
            return Err(RECOVERY_BACKUP_INVALID.to_owned());
        }
    };
    if !initially_selected.same_source_identity(&selected) {
        record_invalid_backup_selection(&state);
        return Err(RECOVERY_BACKUP_INVALID.to_owned());
    }
    let mut staged = stage_backup_for_restore(&runtime.data_dir, &selected).map_err(|_| {
        record_invalid_backup_selection(&state);
        RECOVERY_BACKUP_INVALID.to_owned()
    })?;
    if let Some(ref expected) = expected {
        let id = name
            .strip_suffix(".sqlite")
            .ok_or(RECOVERY_BACKUP_INVALID)?;
        staged
            .seal_for_canonical_restore(id, expected)
            .map_err(|_| RECOVERY_BACKUP_INVALID.to_owned())?;
    }
    staged.revalidate_for_restore().map_err(|_| {
        record_invalid_backup_selection(&state);
        RECOVERY_BACKUP_INVALID.to_owned()
    })?;
    match run_canonical_restore_backup(&runtime, &core, staged.backup_path()) {
        Ok(()) => {
            state
                .recovery
                .lock()
                .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
                .mark_restore_success();
            Ok(RestoreReceiptDto { status: "restored" })
        }
        Err(error) => {
            if let Ok(mut recovery) = state.recovery.lock() {
                recovery.record_safe_mode_failure(&error);
            }
            Err(RECOVERY_RESTORE_FAILED.to_owned())
        }
    }
}

#[cfg(windows)]
fn workspace_preview_blocking(
    state: &DesktopBackend,
    backup_id: &str,
    expected_sha256: &str,
) -> Result<serde_json::Value, String> {
    if backup_id.len() != 32
        || expected_sha256.len() != 64
        || !backup_id
            .bytes()
            .chain(expected_sha256.bytes())
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err(RECOVERY_BACKUP_INVALID.into());
    }
    let (port, token) = {
        let process = state
            .process
            .lock()
            .map_err(|_| RECOVERY_STATE_UNAVAILABLE)?;
        let process = process.as_ref().ok_or(RECOVERY_RUNTIME_UNAVAILABLE)?;
        (process.port, process.token.clone())
    };
    let reply = core_bridge::execute(
        port,
        &token,
        core_bridge::Request {
            operation: core_bridge::Operation::WorkspaceRestorePreview,
            payload: serde_json::json!({"body":{"backup_id":backup_id,"expected_sha256":expected_sha256}}),
        },
    )?;
    if reply.status != 200
        || reply.body["schema"] != "archeaxis.workspace-restore-preview/v2"
        || reply.body["backup_id"] != backup_id
        || reply.body["sha256"] != expected_sha256
        || reply.body["verified"] != true
        || reply.body["compatible"] != true
    {
        return Err("WORKSPACE_RESTORE_PREFLIGHT_REJECTED".into());
    }
    Ok(reply.body)
}

#[cfg(windows)]
#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum StorageView {
    Summary,
    Location,
}

#[cfg(windows)]
fn owned_storage_root(state: &DesktopBackend) -> Result<PathBuf, String> {
    use recovery::storage::UNAVAILABLE;
    refresh_backend_state(state)?;
    if state.process.lock().map_err(|_| UNAVAILABLE)?.is_none() {
        return Err(UNAVAILABLE.into());
    }
    let runtime = current_runtime(state)?.ok_or(UNAVAILABLE)?;
    let resolver = state.resolver.lock().map_err(|_| UNAVAILABLE)?;
    let current = resolver
        .as_ref()
        .ok_or(UNAVAILABLE)?
        .resolve()
        .map_err(|_| UNAVAILABLE)?;
    if runtime.external_dev
        || !runtime.isolated
        || runtime != current
        || runtime.cwd != runtime.data_dir
    {
        return Err(UNAVAILABLE.into());
    }
    Ok(runtime.data_dir)
}

#[cfg(windows)]
#[tauri::command]
async fn workspace_storage(
    window: tauri::Window,
    state: State<'_, DesktopBackend>,
    view: StorageView,
) -> Result<Option<recovery::storage::Summary>, String> {
    use recovery::storage::UNAVAILABLE;
    if window.label() != "main" {
        return Err("WORKSPACE_STORAGE_WINDOW_FORBIDDEN".into());
    }
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        // Limit concurrent clicks. Never keep recovery or shutdown waiting for
        // someone to dismiss a native message box.
        static VIEW: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _view = VIEW.try_lock().map_err(|_| UNAVAILABLE)?;
        let root = {
            let _guard = try_operation_guard(&state)?;
            let root = owned_storage_root(&state)?;
            if matches!(view, StorageView::Summary) {
                let result = recovery::storage::measure(&root)?;
                if owned_storage_root(&state)? != root {
                    return Err(UNAVAILABLE.into());
                }
                return Ok(Some(result));
            }
            recovery::storage::check_location(&root)?;
            root
        };
        // Only the owned native window receives the location. Never put it in
        // a webview result, exception, browser log, or clipboard operation.
        let handle = window.hwnd().map_err(|_| UNAVAILABLE)?;
        let mut owner = 0;
        unsafe { GetWindowThreadProcessId(handle.0, &mut owner) };
        if owner != std::process::id() {
            return Err(UNAVAILABLE.into());
        }
        let location = root.to_str().ok_or(UNAVAILABLE)?;
        if location.chars().any(|ch| ch.is_control() || matches!(ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) {
            return Err(UNAVAILABLE.into());
        }
        let text: Vec<u16> = format!(
            "四个业务库共用这个资料目录。\n\n{location}\n\n请通过“数据与备份”创建一致备份。运行时请勿直接移动、修改或删除目录中的文件。"
        ).encode_utf16().chain(Some(0)).collect();
        let title: Vec<u16> = "当前资料位置".encode_utf16().chain(Some(0)).collect();
        if unsafe { MessageBoxW(handle.0, text.as_ptr(), title.as_ptr(), 0x40) } == 0 {
            return Err(UNAVAILABLE.into());
        }
        Ok(None)
    })
    .await
    .map_err(|_| UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
#[tauri::command]
async fn workspace_restore_preview(
    window: tauri::Window,
    state: State<'_, DesktopBackend>,
    backup_id: String,
    expected_sha256: String,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("WORKSPACE_RESTORE_WINDOW_FORBIDDEN".into());
    }
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = try_operation_guard(&state)?;
        workspace_preview_blocking(&state, &backup_id, &expected_sha256)
    })
    .await
    .map_err(|_| RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
#[tauri::command]
async fn workspace_restore_confirm(
    window: tauri::Window,
    state: State<'_, DesktopBackend>,
    backup_id: String,
    expected_sha256: String,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("WORKSPACE_RESTORE_WINDOW_FORBIDDEN".into());
    }
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move||{
        // One guard spans preflight, shutdown, restore, restart and content readback.
        let _operation=try_operation_guard(&state)?;
        restore_backup_checked(state.clone(),format!("{backup_id}.sqlite"),Some(expected_sha256))?;
        retry_backend_unlocked(state.clone()).map_err(|_|"WORKSPACE_RESTORED_RESTART_REQUIRED".to_owned())?;
        let (port,token)={let process=state.process.lock().map_err(|_|RECOVERY_STATE_UNAVAILABLE)?;let process=process.as_ref().ok_or(RECOVERY_RUNTIME_UNAVAILABLE)?;(process.port,process.token.clone())};
        let reply=core_bridge::execute(port,&token,core_bridge::Request{operation:core_bridge::Operation::SystemVersion,payload:serde_json::json!({})})?;
        if reply.status!=200 || reply.body["runtime"]!="archeaxis-api" {return Err("WORKSPACE_RESTORED_READBACK_REQUIRED".into());}
        let sources=core_bridge::execute(port,&token,core_bridge::Request{operation:core_bridge::Operation::SourcesList,payload:serde_json::json!({})})?;
        let documents=core_bridge::execute(port,&token,core_bridge::Request{operation:core_bridge::Operation::DocumentsList,payload:serde_json::json!({})})?;
        if sources.status!=200 || !sources.body["sources"].is_array() || documents.status!=200 || !documents.body["documents"].is_array() {return Err("WORKSPACE_RESTORED_OBJECT_READBACK_REQUIRED".into());}
        // Read an actual restored document version, rather than counting a schema handshake as content readback.
        if let Some(document)=documents.body["documents"].as_array().and_then(|rows|rows.first()) {
            let restored=core_bridge::execute(port,&token,core_bridge::Request{operation:core_bridge::Operation::DocumentGet,payload:serde_json::json!({"document_id":document["document_id"]})})?;
            if restored.status!=200 || restored.body["document_id"]!=document["document_id"] || !restored.body["blocks"].is_array() {return Err("WORKSPACE_RESTORED_DOCUMENT_READBACK_REQUIRED".into());}
        }
        Ok(serde_json::json!({"schema":"archeaxis.workspace-restore-result/v2","backup_id":backup_id,"restored":true,"restarted":true,"readback":reply.body}))
    }).await.map_err(|_|RECOVERY_STATE_UNAVAILABLE.to_owned())?
}

#[cfg(windows)]
fn dispatch_exit_immediately<F>(exit: F)
where
    F: FnOnce(i32),
{
    exit(0);
}

#[cfg(windows)]
fn begin_backend_exit(
    state: DesktopBackend,
    finish: impl FnOnce(serde_json::Value) + Send + 'static,
) {
    use std::sync::atomic::Ordering;
    if state.exiting.swap(true, Ordering::SeqCst) {
        return;
    }
    // Never wait on Tauri's event loop or the UI's long-operation mutex.
    std::thread::spawn(move || {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(8);
        let result = loop {
            match state.operations.try_lock() {
                Ok(_operation) => match state.process.try_lock() {
                    Ok(mut slot) => {
                        let process = slot.take();
                        drop(slot);
                        break if let Some(mut process) = process {
                            serde_json::to_value(process.shutdown_with_timeout(
                                deadline.saturating_duration_since(std::time::Instant::now()),
                            ))
                            .unwrap_or_else(|_| serde_json::json!({"outcome":"UNKNOWN"}))
                        } else {
                            serde_json::json!({"outcome":"NO_OWNED_CORE","wait_reaped":false})
                        };
                    }
                    Err(TryLockError::Poisoned(_)) => {
                        break serde_json::json!({"outcome":"UNKNOWN","reason":"process_lock_poisoned"})
                    }
                    Err(TryLockError::WouldBlock) => (),
                },
                Err(TryLockError::Poisoned(_)) => {
                    break serde_json::json!({"outcome":"UNKNOWN","reason":"operation_lock_poisoned"})
                }
                Err(TryLockError::WouldBlock) => (),
            }
            if std::time::Instant::now() >= deadline {
                break serde_json::json!({"outcome":"UNKNOWN","reason":"operation_owner_not_released"});
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        };
        finish(result);
    });
}

#[cfg(windows)]
fn cleanup_backend_on_exit(state: DesktopBackend) {
    // OS/WM_CLOSE retains its native fallback; no normal-exit qualification.
    if state
        .exiting
        .swap(true, std::sync::atomic::Ordering::SeqCst)
    {
        return;
    }
    std::thread::spawn(move || {
        let process = state
            .process
            .lock()
            .ok()
            .and_then(|mut process| process.take());
        if let Some(mut process) = process {
            process.shutdown();
        }
    });
}

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn GetWindowThreadProcessId(window: *mut std::ffi::c_void, process_id: *mut u32) -> u32;
    fn PostMessageW(
        window: *mut std::ffi::c_void,
        message: u32,
        wparam: usize,
        lparam: isize,
    ) -> i32;
    fn MessageBoxW(
        window: *mut std::ffi::c_void,
        text: *const u16,
        caption: *const u16,
        flags: u32,
    ) -> i32;
}

#[cfg(windows)]
fn cancel_owned_window_menu(window: *mut std::ffi::c_void) -> bool {
    if window.is_null() {
        return false;
    }
    let mut owner = 0;
    // A stale/foreign handle must never receive cancellation; no broadcast HWND is used.
    unsafe { GetWindowThreadProcessId(window, &mut owner) };
    if owner != std::process::id() {
        return false;
    }
    // An active Windows popup runs a nested menu loop. app.exit alone can remain
    // queued after Core has stopped; cancel that menu before requesting host exit.
    unsafe {
        PostMessageW(window, 0x001F /* WM_CANCELMODE */, 0, 0) != 0
    }
}

#[cfg(windows)]
fn cancel_main_window_menu(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if let Ok(handle) = window.hwnd() {
            if !cancel_owned_window_menu(handle.0) {
                eprintln!("ACTIVE_MENU_CANCEL_NOT_POSTED");
            }
        }
    }
}

#[cfg(all(test, windows))]
mod menu_exit_tests {
    use std::ffi::c_void;

    #[repr(C)]
    struct Message {
        window: *mut c_void,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        point: [i32; 2],
        private: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn CreateWindowExW(
            ex: u32,
            class: *const u16,
            title: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: *mut c_void,
            menu: *mut c_void,
            instance: *mut c_void,
            parameter: *mut c_void,
        ) -> *mut c_void;
        fn DestroyWindow(window: *mut c_void) -> i32;
        fn GetDesktopWindow() -> *mut c_void;
        fn PeekMessageW(
            message: *mut Message,
            window: *mut c_void,
            first: u32,
            last: u32,
            remove: u32,
        ) -> i32;
    }

    #[test]
    fn cancellation_is_posted_only_to_an_owned_window() {
        let null = std::ptr::null_mut();
        assert!(!super::cancel_owned_window_menu(null));
        assert!(!super::cancel_owned_window_menu(unsafe {
            GetDesktopWindow()
        }));
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let window = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                class.as_ptr(),
                0,
                0,
                0,
                1,
                1,
                null,
                null,
                null,
                null,
            )
        };
        assert!(!window.is_null(), "hidden test window creation");
        struct OwnedWindow(*mut c_void);
        impl Drop for OwnedWindow {
            fn drop(&mut self) {
                unsafe {
                    DestroyWindow(self.0);
                }
            }
        }
        let owned = OwnedWindow(window);
        assert!(super::cancel_owned_window_menu(owned.0));
        let mut message: Message = unsafe { std::mem::zeroed() };
        assert_ne!(
            unsafe { PeekMessageW(&mut message, owned.0, 0x001F, 0x001F, 1) },
            0
        );
        assert_eq!(message.window, owned.0);
        assert_eq!(message.message, 0x001F);
    }
}

#[cfg(windows)]
fn trace_application_close(
    app: &AppHandle,
    stage: &'static str,
    request_id: Option<&str>,
    detail: serde_json::Value,
) {
    // Bounded diagnostic only: no draft text, paths, URLs or raw exceptions.
    // The process start marker prevents a previous Host's receipt being reused.
    static START: std::sync::OnceLock<u128> = std::sync::OnceLock::new();
    static CLOCK: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
    static PATH: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    static EVENTS: Mutex<Vec<serde_json::Value>> = Mutex::new(Vec::new());
    let start = START.get_or_init(|| {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    });
    let Ok(mut events) = EVENTS.try_lock() else {
        return;
    };
    let request_id = request_id.filter(|id| {
        id.strip_prefix("close-").is_some_and(|digits| {
            !digits.is_empty()
                && digits.len() <= 20
                && digits.bytes().all(|byte| byte.is_ascii_digit())
        })
    });
    let elapsed_ms = CLOCK
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_millis();
    events.push(serde_json::json!({"stage":stage,"request_id":request_id,"elapsed_ms":elapsed_ms,"detail":detail}));
    if events.len() > 64 {
        events.remove(0);
    }
    if PATH.get().is_none() {
        let state = app.state::<DesktopBackend>();
        if let Ok(runtime) = state.runtime.try_lock() {
            if let Some(runtime) = runtime.as_ref() {
                let _ = PATH.set(runtime.data_dir.join("host-close-trace.json"));
            }
        };
    }
    let Some(path) = PATH.get() else { return };
    let receipt = serde_json::json!({"schema":"archeaxis/host-close-trace/v1","host_pid":std::process::id(),"host_trace_started_unix_ms":start,"events":*events});
    if let Ok(bytes) = serde_json::to_vec(&receipt) {
        // Keep event serialization ordered, but never hold a runtime/process
        // lock across filesystem IO. Diagnostics cannot change close decisions.
        let _ = std::fs::write(path, bytes);
    }
}

#[cfg(windows)]
fn application_exit_trace_detail(code: Option<i32>) -> serde_json::Value {
    serde_json::json!({"exit_code": code.filter(|code| matches!(code, 0 | 1))})
}

#[cfg(windows)]
fn finish_application_exit(app: AppHandle, request_id: String) {
    trace_application_close(
        &app,
        "BACKEND_EXIT_REQUESTED",
        Some(&request_id),
        serde_json::json!({}),
    );
    let state = app.state::<DesktopBackend>().inner().clone();
    cancel_main_window_menu(&app);
    dispatch_exit_immediately(|_| {
        begin_backend_exit(state, move |report| {
            trace_application_close(
                &app,
                "BACKEND_EXIT_RETURNED",
                Some(&request_id),
                serde_json::json!({"core_pid":report["pid"],"outcome":report["outcome"],"return_code":report["return_code"]}),
            );
            eprintln!("Core shutdown: {report}");
            let code = if matches!(
                report["outcome"].as_str(),
                Some("GRACEFUL" | "NO_OWNED_CORE")
            ) {
                0
            } else {
                1
            };
            trace_application_close(
                &app,
                "APP_EXIT_REQUESTED",
                Some(&request_id),
                serde_json::json!({"exit_code":code}),
            );
            app.exit(code);
            trace_application_close(
                &app,
                "APP_EXIT_DISPATCH_RETURNED",
                Some(&request_id),
                application_exit_trace_detail(Some(code)),
            );
        })
    });
}

#[cfg(windows)]
fn close_window_allowed(label: &str) -> Result<(), String> {
    if label == "main" {
        Ok(())
    } else {
        Err("CLOSE_WINDOW_FORBIDDEN".into())
    }
}

#[cfg(windows)]
fn confirm_owned_application_close(app: AppHandle, id: String, unresponsive: bool) {
    trace_application_close(
        &app,
        "CONFIRMATION_STARTED",
        Some(&id),
        serde_json::json!({"unresponsive":unresponsive}),
    );
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let decision = window.hwnd().ok().and_then(|handle| {
        let mut owner = 0;
        unsafe { GetWindowThreadProcessId(handle.0, &mut owner) };
        if owner != std::process::id() { return None; }
        let message = if unresponsive {
            "界面尚未响应退出检查，可能仍有未保存文字。\n\n选择“是”将放弃尚未保存的页面内容并退出。\n选择“否”继续保留当前窗口。"
        } else {
            "还有未保存的草稿。\n\n选择“是”将放弃尚未保存的页面内容并退出。\n选择“否”返回保存或保留文字。"
        };
        let text: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
        let title: Vec<u16> = "确认退出星环知识系统".encode_utf16().chain(Some(0)).collect();
        // YES/NO + warning + default NO. No timeout or automatic approval.
        Some(unsafe { MessageBoxW(handle.0, text.as_ptr(), title.as_ptr(), 0x134) })
    });
    let accepted = app
        .state::<ApplicationCloseRequests>()
        .0
        .lock()
        .map(|mut state| state.finish(&id, true))
        .unwrap_or(false);
    trace_application_close(
        &app,
        "CONFIRMATION_RETURNED",
        Some(&id),
        serde_json::json!({"accepted":accepted,"yes":decision == Some(6)}),
    );
    if !accepted {
        return;
    }
    if decision == Some(6) {
        finish_application_exit(app, id);
    } else {
        let outcome = if decision.is_some_and(|value| value != 0) {
            "cancelled"
        } else {
            "failed"
        };
        let _ = window.emit(
            "archeaxis-close-decision",
            serde_json::json!({"request_id":id,"outcome":outcome}),
        );
    }
}

#[cfg(windows)]
fn request_application_close(window: &tauri::Window) {
    if close_window_allowed(window.label()).is_err() {
        return;
    }
    let app = window.app_handle().clone();
    trace_application_close(&app, "CLOSE_EVENT", None, serde_json::json!({}));
    if app
        .state::<DesktopBackend>()
        .exiting
        .load(std::sync::atomic::Ordering::SeqCst)
    {
        trace_application_close(&app, "ALREADY_EXITING", None, serde_json::json!({}));
        return;
    }
    cancel_main_window_menu(&app);
    let request = app
        .state::<ApplicationCloseRequests>()
        .0
        .lock()
        .ok()
        .and_then(|mut state| state.request().ok());
    let Some((id, fresh)) = request else { return };
    trace_application_close(
        &app,
        "FRONTEND_CHECK_REQUESTED",
        Some(&id),
        serde_json::json!({"fresh":fresh}),
    );
    let _ = window.emit(
        "archeaxis-close-requested",
        serde_json::json!({"request_id":id}),
    );
    if fresh {
        std::thread::spawn(move || {
            // A missing, crashed or not-yet-registered frontend never silently
            // authorizes close. The same one-shot native confirmation is fallback.
            std::thread::sleep(std::time::Duration::from_secs(2));
            let reserved = app
                .state::<ApplicationCloseRequests>()
                .0
                .lock()
                .map(|mut state| state.begin_confirmation(&id))
                .unwrap_or(false);
            if reserved {
                trace_application_close(
                    &app,
                    "FALLBACK_CONFIRMATION",
                    Some(&id),
                    serde_json::json!({}),
                );
                confirm_owned_application_close(app, id, true);
            }
        });
    }
}

#[cfg(windows)]
#[tauri::command]
fn application_close_request(
    window: tauri::Window,
    app: AppHandle,
) -> Result<Option<serde_json::Value>, String> {
    close_window_allowed(window.label())?;
    let state = app.state::<ApplicationCloseRequests>();
    let locked = state.0.lock().map_err(|_| "CLOSE_STATE_UNAVAILABLE")?;
    Ok(locked
        .pending
        .as_ref()
        .map(|id| serde_json::json!({"request_id":id})))
}

#[cfg(windows)]
#[tauri::command]
fn application_close_response(
    window: tauri::Window,
    app: AppHandle,
    request_id: String,
    dirty: bool,
) -> Result<&'static str, String> {
    close_window_allowed(window.label())?;
    trace_application_close(
        &app,
        "FRONTEND_RESPONSE",
        Some(&request_id),
        serde_json::json!({"dirty":dirty}),
    );
    let action = {
        let state = app.state::<ApplicationCloseRequests>();
        let mut locked = state.0.lock().map_err(|_| "CLOSE_STATE_UNAVAILABLE")?;
        if locked.pending.as_deref() != Some(&request_id) {
            return Err("CLOSE_REQUEST_STALE".into());
        }
        if locked.confirmation_started {
            return Ok("awaiting_confirmation");
        }
        if dirty {
            locked.begin_confirmation(&request_id);
            true
        } else {
            if !locked.finish(&request_id, false) {
                return Err("CLOSE_REQUEST_STALE".into());
            }
            false
        }
    };
    if action {
        std::thread::spawn(move || confirm_owned_application_close(app, request_id, false));
        Ok("awaiting_confirmation")
    } else {
        finish_application_exit(app, request_id);
        Ok("exiting")
    }
}

#[cfg(windows)]
#[tauri::command]
fn exit_application(window: tauri::Window, app: AppHandle) -> Result<(), String> {
    close_window_allowed(window.label())?;
    trace_application_close(&app, "EXIT_COMMAND", None, serde_json::json!({}));
    cancel_main_window_menu(&app);
    // Menu/recovery exits take exactly the window X / Alt+F4 confirmation route.
    window.close().map_err(|_| "CLOSE_REQUEST_FAILED".into())
}

#[cfg(windows)]
fn main() {
    let backend = DesktopBackend {
        process: Arc::new(Mutex::new(None)),
        runtime: Arc::new(Mutex::new(None)),
        resolver: Arc::new(Mutex::new(None)),
        recovery: Arc::new(Mutex::new(RecoveryState::booting(false))),
        operations: Arc::new(Mutex::new(())),
        exiting: Arc::new(std::sync::atomic::AtomicBool::new(false)),
    };
    let startup_backend = backend.clone();
    let exit_backend = backend.clone();
    let app = tauri::Builder::default()
        .manage(backend)
        .manage(ApplicationCloseRequests::default())
        .invoke_handler(tauri::generate_handler![
            core_command,
            canvas_link::open_canvas_web_link,
            openmaic_html_preview::open_openmaic_html_preview,
            ui_host_command,
            model_credential_create,
            model_credential_remove,
            model_inventory_read,
            siwc_auth::chatgpt_account,
            xiaoqi_voice::xiaoqi_voice,
            xiaoqi_voice::stop_xiaoqi_voice,
            backend_info,
            wait_for_core_exit,
            recovery_status,
            recovery_log_tail,
            enter_safe_mode,
            retry_backend,
            restore_backup,
            workspace_storage,
            workspace_restore_preview,
            workspace_restore_confirm,
            exit_application,
            application_close_request,
            application_close_response,
        ])
        .setup(move |app| {
            let resources = app
                .path()
                .resource_dir()
                .map_err(|_| std::io::Error::other("RECOVERY_RESOURCE_DIR_UNAVAILABLE"))?;
            let local_data = app
                .path()
                .app_local_data_dir()
                .map_err(|_| std::io::Error::other("RECOVERY_DATA_DIR_UNAVAILABLE"))?;
            let legacy_manifest =
                PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../desktop/src-tauri");
            let portable_root = match std::env::current_exe() {
                Ok(executable) => runtime::portable_root_for_executable(&executable),
                Err(error) => {
                    if let Ok(mut recovery) = startup_backend.recovery.lock() {
                        recovery.record_diagnostic(&error.to_string());
                    }
                    None
                }
            };
            let resolver = RuntimeResolutionContext {
                manifest_dir: legacy_manifest,
                resource_dir: resources,
                local_data_dir: local_data.clone(),
                portable_root,
            };
            *startup_backend
                .resolver
                .lock()
                .map_err(|_| std::io::Error::other(RECOVERY_STATE_UNAVAILABLE))? =
                Some(resolver.clone());
            let resolved_runtime = resolver.resolve();
            let webview_data_dir = resolved_runtime
                .as_ref()
                .map(|resolved| resolved.data_dir.clone())
                .unwrap_or_else(|_| local_data.clone());
            // Create the packaged Recovery WebView before migration/Core startup.
            // Backend launch can take up to the migration + readiness timeout;
            // it must never leave the user staring at an absent window.
            let pending_runtime = match resolved_runtime {
                Ok(runtime) => {
                    *startup_backend
                        .runtime
                        .lock()
                        .map_err(|_| std::io::Error::other(RECOVERY_STATE_UNAVAILABLE))? =
                        Some(runtime.clone());
                    *startup_backend
                        .recovery
                        .lock()
                        .map_err(|_| std::io::Error::other(RECOVERY_STATE_UNAVAILABLE))? =
                        RecoveryState::booting(runtime.external_dev);
                    Some(runtime)
                }
                Err(error) => {
                    record_failure(&startup_backend, &error);
                    None
                }
            };
            let work_area = app.primary_monitor().ok().flatten().map(|monitor| {
                let size = monitor
                    .work_area()
                    .size
                    .to_logical::<f64>(monitor.scale_factor());
                (size.width, size.height)
            });
            let (startup_width, startup_height) = startup_window_size(work_area);
            let mut window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("星环知识系统（ArcheAxis Knowledge）")
                    .inner_size(startup_width, startup_height)
                    .maximized(false)
                    .center()
                    // 保留 Windows 原生标题栏与窗口调整；应用内主控台另在背景上内缩。
                    .decorations(true)
                    .resizable(true)
                    .maximizable(true)
                    .minimizable(true)
                    // The formal host had no minimum while the recovery entry declared one, so
                    // the product window could be dragged below the shell's layout floor: at a
                    // 520px viewport the measured scrollWidth is 640, i.e. 120px of the reading
                    // column sits outside the window. 640x480 is the smallest size the browser
                    // gate verifies as overlap-free and overflow-free.
                    .min_inner_size(640.0, 480.0)
                    .data_directory(webview_data_dir);
            let port = std::env::var("ARCHEAXIS_WEBDRIVER_CDP_PORT").ok();
            if let Some(args) =
                webdriver_browser_args(port.as_deref()).map_err(std::io::Error::other)?
            {
                window = window.additional_browser_args(&args);
            }
            window
                .build()
                .map_err(|_| std::io::Error::other("RECOVERY_WINDOW_CREATE_FAILED"))?;
            if let Some(runtime) = pending_runtime {
                let launch_state = startup_backend.clone();
                std::thread::spawn(move || {
                    let Ok(_operation) = launch_state.operations.lock() else {
                        record_failure(&launch_state, RECOVERY_STATE_UNAVAILABLE);
                        return;
                    };
                    if launch_state
                        .exiting
                        .load(std::sync::atomic::Ordering::SeqCst)
                    {
                        return;
                    }
                    // The formal host requires the canonical Core. If it is absent,
                    // keep the recovery window available instead of starting a legacy writer.
                    let launched = launch_product_backend(&runtime);
                    match launched {
                        Ok(process) => {
                            if let Ok(mut slot) = launch_state.process.lock() {
                                *slot = Some(process);
                            } else {
                                record_failure(&launch_state, RECOVERY_STATE_UNAVAILABLE);
                                return;
                            }
                            if let Ok(mut recovery) = launch_state.recovery.lock() {
                                recovery.mark_ready();
                            } else {
                                record_failure(&launch_state, RECOVERY_STATE_UNAVAILABLE);
                            }
                        }
                        Err(error) => record_failure(&launch_state, &error),
                    }
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == openmaic_html_preview::PREVIEW_LABEL {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Hold the window and Core until this request is checked. This
                // handler never blocks the event loop or mirrors draft truth.
                api.prevent_close();
                request_application_close(window);
            }
        })
        // Select the application-local runtime through Tauri's public Context
        // API. The bundle policy is `skip`: no Evergreen system installer is
        // needed. A release candidate carries the complete pinned Fixed Version
        // package and build qualification checks every member; a qualification
        // artifact built without it keeps the system Evergreen runtime.
        .build({
            let mut context = tauri::generate_context!();
            #[cfg(not(debug_assertions))]
            {
                // A candidate that ships the pinned Fixed Version package must use it.
                // An installer built without that package uses the machine's Evergreen
                // runtime instead of failing to create a window with no explanation -
                // the packaged CI qualification artifact has no fixed runtime folder.
                let packaged_fixed_runtime = std::env::current_exe()
                    .ok()
                    .and_then(|executable| {
                        executable
                            .parent()
                            .map(|root| root.join("runtime/webview2/msedgewebview2.exe"))
                    })
                    .is_some_and(|marker| marker.is_file());
                if packaged_fixed_runtime {
                    context.config_mut().bundle.windows.webview_install_mode =
                        tauri::utils::config::WebviewInstallMode::FixedRuntime {
                            path: std::path::PathBuf::from("runtime/webview2"),
                        };
                }
            }
            context
        })
        .expect("ArcheAxis Knowledge desktop shell startup failed");

    app.run(move |handle, event| {
        if let tauri::RunEvent::ExitRequested { code, .. } = event {
            trace_application_close(
                handle,
                "RUN_EXIT_REQUESTED_ENTER",
                None,
                application_exit_trace_detail(code),
            );
            let state = exit_backend.clone();
            // ExitRequested runs on Tauri's event loop. Keep its Core teardown
            // non-blocking; the Windows Job Object still owns the child if the
            // process exits before graceful shutdown ends.
            cleanup_backend_on_exit(state);
            trace_application_close(
                handle,
                "RUN_EXIT_REQUESTED_RETURN",
                None,
                application_exit_trace_detail(code),
            );
        } else if matches!(event, tauri::RunEvent::Exit) {
            trace_application_close(handle, "RUN_EXIT_ENTER", None, serde_json::json!({}));
        }
    });
}

#[cfg(target_os = "macos")]
fn main() { macos_host::run(); }

#[cfg(not(any(windows, target_os = "macos")))]
fn main() {
    panic!("ArcheAxis Knowledge desktop shell is supported only on Windows");
}

#[cfg(all(test, windows))]
mod canonical_backend_boundary_tests {
    use super::{
        launch_product_backend, recovery::RecoveryState, restore_backup_checked,
        runtime::RuntimeSpec, DesktopBackend, RECOVERY_CANONICAL_CORE_UNAVAILABLE,
    };
    use std::path::Path;
    use std::sync::{Arc, Mutex};

    fn runtime(root: &Path, external_dev: bool) -> RuntimeSpec {
        let python = root.join("runtime").join("python.exe");
        std::fs::create_dir_all(python.parent().unwrap()).unwrap();
        std::fs::write(&python, b"synthetic Python marker").unwrap();
        RuntimeSpec {
            python,
            cwd: root.to_path_buf(),
            data_dir: root.join("private-workspace"),
            isolated: !external_dev,
            external_dev,
            profile: if external_dev {
                "external-dev"
            } else {
                "installed-stable"
            },
        }
    }

    fn state(runtime: RuntimeSpec) -> DesktopBackend {
        let external_dev = runtime.external_dev;
        DesktopBackend {
            process: Arc::new(Mutex::new(None)),
            runtime: Arc::new(Mutex::new(Some(runtime))),
            resolver: Arc::new(Mutex::new(None)),
            recovery: Arc::new(Mutex::new(RecoveryState::booting(external_dev))),
            operations: Arc::new(Mutex::new(())),
            exiting: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        }
    }

    #[test]
    fn missing_core_never_launches_python_or_creates_a_workspace() {
        for external_dev in [false, true] {
            let temp = tempfile::tempdir().unwrap();
            let runtime = runtime(temp.path(), external_dev);
            let error = match launch_product_backend(&runtime) {
                Ok(_) => panic!("missing Core must not start a backend"),
                Err(error) => error,
            };
            assert_eq!(error, RECOVERY_CANONICAL_CORE_UNAVAILABLE);
            assert!(!runtime.data_dir.exists());
        }
    }

    #[test]
    fn missing_core_rejects_restore_before_workspace_or_recovery_changes() {
        for external_dev in [false, true] {
            for preview_bound in [false, true] {
                let temp = tempfile::tempdir().unwrap();
                let runtime = runtime(temp.path(), external_dev);
                let data_dir = runtime.data_dir.clone();
                let state = state(runtime);
                let before =
                    serde_json::to_value(state.recovery.lock().unwrap().status(Vec::new()))
                        .unwrap();
                let expected = preview_bound.then(|| "a".repeat(64));
                let error =
                    restore_backup_checked(state.clone(), "synthetic.sqlite".into(), expected)
                        .err()
                        .expect("missing Core must reject restore");
                assert_eq!(
                    error,
                    if preview_bound {
                        "WORKSPACE_RESTORE_REQUIRES_OWNED_CANONICAL_CORE"
                    } else {
                        RECOVERY_CANONICAL_CORE_UNAVAILABLE
                    }
                );
                assert!(!data_dir.exists());
                let after = serde_json::to_value(state.recovery.lock().unwrap().status(Vec::new()))
                    .unwrap();
                assert_eq!(after, before);
            }
        }
    }

    #[test]
    fn preview_bound_restore_still_rejects_external_dev_with_a_core() {
        let temp = tempfile::tempdir().unwrap();
        let runtime = runtime(temp.path(), true);
        let data_dir = runtime.data_dir.clone();
        let executable = temp.path().join("core").join("archeaxis-api.exe");
        std::fs::create_dir_all(executable.parent().unwrap()).unwrap();
        std::fs::write(&executable, b"synthetic Core marker").unwrap();
        let state = state(runtime);
        let error = restore_backup_checked(state, "synthetic.sqlite".into(), Some("a".repeat(64)))
            .err()
            .expect("preview-bound restore must reject external development");
        assert_eq!(error, "WORKSPACE_RESTORE_REQUIRES_OWNED_CANONICAL_CORE");
        assert!(!data_dir.exists());
    }
}

#[cfg(all(test, windows))]
mod candidate_runtime_tests {
    #[test]
    fn host_launches_the_core_with_the_candidate_profile_interpreter() {
        let repository = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("repository root");
        let candidate = std::env::var_os("ARCHEAXIS_TEST_RUNTIME_ROOT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| repository.join(".project-local/rt"));
        let data = tempfile::tempdir().expect("fresh candidate workspace");
        let runtime = crate::runtime::resolve_runtime_with_portable_root(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")),
            &candidate,
            data.path(),
            false,
            Some(data.path()),
        )
        .expect("resolve the actual product runtime");
        let profile: serde_json::Value = serde_json::from_slice(
            &std::fs::read(candidate.join("worker-profile.json")).expect("candidate profile"),
        )
        .expect("valid profile JSON");
        let expected = candidate.join(profile["python"].as_str().expect("profile interpreter"));
        assert_eq!(runtime.python, expected);
        let core = crate::backend::CoreSpec::beside_runtime(&runtime).expect("candidate Core");
        let worker = core.text_worker.as_ref().expect("runtime routes enabled");
        assert_eq!(worker["python"], expected.to_string_lossy().as_ref());
        assert!(!worker["python"].as_str().unwrap().starts_with(r"\\?\"));
        println!("host selected interpreter: {}", expected.display());
        let mut process = super::launch_product_backend(&runtime)
            .expect("real candidate Core readiness through product supervisor");
        assert!(process.exit_diagnostic().expect("Core state").is_none());
        process.shutdown();
        assert!(process
            .exit_diagnostic()
            .expect("Core exit state")
            .is_some());
        let mut restarted = super::launch_product_backend(&runtime)
            .expect("retry uses the same canonical Core selection");
        assert!(restarted
            .exit_diagnostic()
            .expect("restarted Core state")
            .is_none());
        restarted.shutdown();
    }
}
