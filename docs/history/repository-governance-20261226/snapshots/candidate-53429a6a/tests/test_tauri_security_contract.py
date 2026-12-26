from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_native_modal_scroll_lock_only_allows_its_qualified_fixed_stylesheet() -> None:
    """The native zero-gap react-remove-scroll-bar sheet was blocked by style-src.

    This exact hash permits only the observed CSS, not arbitrary inline styles.
    Dependency, stylesheet or scrollbar-gap changes require a new real native
    qualification; do not replace this allowlist with unsafe-inline or a wildcard.
    """
    config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    security = config["app"]["security"]
    directives = {part.split()[0]: part.split()[1:]
                  for part in security["csp"].split(";") if part.strip()}
    assert set(directives["style-src"]) == {
        "'self'", "'sha256-nzTgYzXYDNe6BAHiiI7NNlfK8n/auuOAhh2t92YvuXo='",
    }
    assert "style-src-elem" not in directives and "style-src-attr" not in directives
    assert directives["script-src"] == ["'self'"]
    assert directives["default-src"] == ["'self'"]
    assert directives["object-src"] == ["'none'"]
    assert not security.get("dangerousDisableAssetCspModification", False)


def test_native_ipc_csp_keeps_an_exact_local_transport_allowlist() -> None:
    config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    directives = {part.split()[0]: part.split()[1:]
                  for part in config["app"]["security"]["csp"].split(";") if part.strip()}
    # Official Tauri IPC origins; no arbitrary HTTP(S), remote host or proxy route.
    assert set(directives["connect-src"]) == {
        "'self'", "ipc:", "http://ipc.localhost", "http://127.0.0.1:*",
    }


def test_root_tauri_config_has_restrictive_csp_and_no_legacy_product_name() -> None:
    config = json.loads((ROOT / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))
    assert config["productName"] == "ArcheAxis Knowledge"
    csp = config["app"]["security"]["csp"]
    assert isinstance(csp, str) and csp
    assert "default-src 'self'" in csp
    assert "object-src 'none'" in csp
    assert "unsafe-inline" not in csp
    assert "http://127.0.0.1:*" in csp
    connect_source = csp.split("connect-src", 1)[1].split(";", 1)[0]
    assert "connect-src *" not in csp
    assert "https:" not in connect_source
    frame_source = csp.split("frame-src", 1)[1].split(";", 1)[0]
    assert "blob:" in frame_source
    assert "http:" not in frame_source and "https:" not in frame_source


def test_root_desktop_keeps_the_recovery_ui_alive_and_retries_core_locally() -> None:
    source = (ROOT / "src-tauri" / "src" / "main.rs").read_text(encoding="utf-8")
    assert "fn retry_backend" in source
    setup = source[source.index(".setup(move |app|") : source.index(".on_window_event")]
    assert setup.index("WebviewWindowBuilder::new") < setup.index("std::thread::spawn")
    assert setup.index("std::thread::spawn") < setup.index("launch_product_backend(&runtime)")
    helper = source[
        source.index("fn launch_product_backend(") : source.index("struct RuntimeResolutionContext")
    ]
    assert "CoreSpec::beside_runtime(runtime)" in helper
    assert "BackendProcess::launch_core(&spec)" in helper
    assert "RECOVERY_CANONICAL_CORE_UNAVAILABLE" in helper
    assert "BackendProcess::launch(runtime)" not in helper
    retry = source[source.index("fn retry_backend_blocking(") : source.index("fn recovery_status(")]
    assert "launch_product_backend(&runtime)" in retry
    assert "Create the packaged Recovery WebView before migration/Core startup" in source


def test_formal_restore_passes_one_selected_core_to_rust_only_restore() -> None:
    source = (ROOT / "src-tauri/src/main.rs").read_text(encoding="utf-8")
    restore = source[
        source.index("fn restore_backup_checked(") : source.index("fn workspace_preview_blocking(")
    ]
    selection = "CoreSpec::beside_runtime(&runtime)"
    canonical_restore = "run_canonical_restore_backup(&runtime, &core, staged.backup_path())"
    assert restore.count(selection) == 1
    assert restore.index(selection) < restore.index("workspace_preview_blocking(")
    assert restore.index(selection) < restore.index("enumerate_backups(")
    assert restore.index(selection) < restore.index(".enter_safe_mode()")
    assert restore.index(selection) < restore.index("stage_backup_for_restore(")
    assert canonical_restore in restore
    assert "run_restore_backup(" not in restore
    assert "expected.is_some() && runtime.external_dev" in restore
    assert "WORKSPACE_RESTORE_REQUIRES_OWNED_CANONICAL_CORE" in restore


def test_recovery_reads_never_wait_for_the_long_backend_launch_operation() -> None:
    source = (ROOT / "src-tauri/src/main.rs").read_text(encoding="utf-8")
    status = source[source.index("fn recovery_status(") : source.index("fn recovery_log_tail(")]
    log_tail = source[
        source.index("fn recovery_log_tail(") : source.index("async fn enter_safe_mode(")
    ]
    backend_info = source[
        source.index("fn backend_info(") : source.index("async fn retry_backend(")
    ]
    retry = source[source.index("fn retry_backend_blocking(") : source.index("fn recovery_status(")]
    safe_mode = source[
        source.index("fn enter_safe_mode_blocking(") : source.index("fn restore_backup_blocking(")
    ]

    restore = source[
        source.index("fn restore_backup_blocking(") : source.index("fn dispatch_exit_immediately")
    ]

    assert "fn try_refresh_if_idle" in source
    assert "TryLockError::WouldBlock" in source
    assert "TryLockError::Poisoned" in source
    for read_only_command in (status, log_tail, backend_info):
        assert "try_refresh_if_idle" in read_only_command
    assert "return recovery_status_snapshot(&state);" in status
    for write_command in (retry, safe_mode, restore):
        assert "try_operation_guard" in write_command
    assert safe_mode.index(".enter_safe_mode()") < safe_mode.index("process.shutdown()")
    assert restore.index(".enter_safe_mode()") < restore.index("process.shutdown()")
    assert "RECOVERY_OPERATION_IN_PROGRESS" in source


def test_root_desktop_registers_the_complete_narrow_recovery_command_surface() -> None:
    source = (ROOT / "src-tauri" / "src" / "main.rs").read_text(encoding="utf-8")
    handler = re.search(
        r"invoke_handler\s*\(\s*tauri::generate_handler!\s*\[([^\]]+)\]",
        source,
        flags=re.DOTALL,
    )
    assert handler is not None, "Tauri command dispatcher is required"
    registered = {command.strip() for command in handler.group(1).split(",") if command.strip()}
    required = {
        "backend_info",
        "core_command",
        "recovery_status",
        "recovery_log_tail",
        "enter_safe_mode",
        "retry_backend",
        "restore_backup",
        "exit_application",
        "application_close_request",
        "application_close_response",
    }
    assert required <= registered, (
        "the webview must receive recovery data and operations only through "
        "the narrow Tauri command surface"
    )


def test_close_protocol_is_window_scoped_one_shot_and_uses_existing_event_permission() -> None:
    source = (ROOT / "src-tauri/src/main.rs").read_text(encoding="utf-8")
    for name in ("application_close_request", "application_close_response", "exit_application"):
        body = source.split(f"fn {name}(", 1)[1].split("\n}\n", 1)[0]
        assert "window: tauri::Window" in body
        assert "close_window_allowed(window.label())?" in body
    assert 'if label == "main"' in source
    assert "locked.pending.as_deref() != Some(&request_id)" in source
    assert "if locked.confirmation_started" in source
    assert "locked.finish(&request_id, false)" in source
    config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    capability = config["app"]["security"]["capabilities"][0]
    assert capability["windows"] == ["main"]
    assert "core:event:default" in capability["permissions"]


def test_fullscreen_permission_is_limited_to_the_local_main_window() -> None:
    config = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    capabilities = config["app"]["security"]["capabilities"]
    grants = [c for c in capabilities if "core:window:allow-set-fullscreen" in c["permissions"]]
    assert len(grants) == 1
    assert grants[0]["windows"] == ["main"]
    assert "remote" not in grants[0]
    assert "webviews" not in grants[0]


def test_desktop_keeps_launch_credentials_in_host_and_projects_only_ready() -> None:
    source = (ROOT / "src-tauri" / "src" / "main.rs").read_text(encoding="utf-8")
    backend_source = (ROOT / "desktop" / "src-tauri" / "src" / "backend.rs").read_text(
        encoding="utf-8"
    )
    info = re.search(r"struct BackendInfo\s*\{([^}]+)\}", source)
    assert info is not None
    assert re.findall(r"(\w+)\s*:", info.group(1)) == ["ready"]
    assert "ready: bool" in info.group(1)
    assert "ARCHEAXIS_DESKTOP_WRITE_SCOPES" in backend_source
    bridge = (ROOT / "src-tauri/src/core_bridge.rs").read_text(encoding="utf-8")
    request = re.search(
        r"#\[serde\(deny_unknown_fields\)\]\s*pub struct Request\s*\{([^}]+)\}", bridge
    )
    assert request is not None
    assert re.findall(r"pub (\w+)\s*:", request.group(1)) == ["operation", "payload"]
    assert "pub operation: Operation" in request.group(1)
    operation = re.search(r"pub enum Operation\s*\{([^}]+)\}", bridge)
    assert operation is not None
    assert not {"Http", "Request", "Url", "Shell", "ExecuteCommand"} & set(
        re.findall(r"\b\w+\b", operation.group(1))
    )
    # Core allows bounded archive member job IDs; other path identifiers keep
    # their narrower contract. A job-only exception must not relax all IDs.
    assert 'let job_id = key == "job_id"' in bridge
    assert "value.len() > if job_id { 200 } else { 128 }" in bridge
    assert "c.is_ascii_alphanumeric() || c == b'-' || c == b'_'" in bridge
    assert "(job_id && c == b'.')" in bridge
    assert 'matches!(value, "." | "..")' in bridge
    assert '"CORE_COMMAND_ID_INVALID"' in bridge
    assert "> request_byte_limit(&request.operation)" in bridge and '"CORE_COMMAND_BODY_TOO_LARGE"' in bridge
    limits = bridge[bridge.index("fn request_byte_limit"):bridge.index("pub fn execute(")]
    assert "Operation::SourceImport" in limits and "90 * 1024 * 1024" in limits
    assert "8 * 1024 * 1024" in limits
    assert "Operation::SourceOriginal" in limits and "24 * 1024 * 1024" in limits
    assert ".no_proxy()" in bridge and "reqwest::redirect::Policy::none()" in bridge
    assert 'format!("http://127.0.0.1:{port}{path}")' in bridge
    assert '.header("X-ArcheAxis-Launch-Token", token)' in bridge
    command = source[
        source.index("async fn core_command(") : source.index("async fn retry_backend(")
    ]
    assert "process.port != port || process.token != token" in command
    assert '"CORE_WORKSPACE_CHANGED"' in command
    assert command.index("drop(operation)") < command.index(
        "core_bridge::execute(port, &token, request)"
    )
    assert command.index('"CORE_WORKSPACE_CHANGED"') < command.index("core_bridge::save_export")
