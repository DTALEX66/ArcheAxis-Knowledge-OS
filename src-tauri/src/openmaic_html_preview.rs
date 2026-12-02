use sha2::{Digest, Sha256};
use std::{
    cell::Cell,
    rc::Rc,
    sync::mpsc::{sync_channel, SyncSender},
    time::Duration,
};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::{
    take_pwstr, DownloadStartingEventHandler, ExecuteScriptCompletedHandler,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Settings3, ICoreWebView2_13, ICoreWebView2_22, ICoreWebView2_4,
        COREWEBVIEW2_PERMISSION_STATE_DENY, COREWEBVIEW2_WEB_RESOURCE_CONTEXT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
    },
    NavigationCompletedEventHandler, NavigationStartingEventHandler,
    PermissionRequestedEventHandler, WebResourceRequestedEventHandler,
};
use windows_webview2::{
    core::{w, Error, Interface, BOOL, HSTRING, PWSTR},
    Win32::{Foundation::E_FAIL, System::Com::IStream, UI::Shell::SHCreateMemStream},
};

pub(crate) const PREVIEW_LABEL: &str = "openmaic-html-preview";
const PREVIEW_TITLE: &str = "OpenMAIC · 隔离互动预览";
const REFUSED: &str = "OPENMAIC_HTML_PREVIEW_REFUSED";
const UNAVAILABLE: &str = "OPENMAIC_HTML_PREVIEW_UNAVAILABLE";
const ALREADY_OPEN: &str = "OPENMAIC_HTML_PREVIEW_ALREADY_OPEN";
const BLANK: &str = "about:blank";
const PREVIEW_URL: &str = "https://openmaic-preview.invalid/activity";
const RAW_SHA256: &str = "ea1caf198bab5cf3aeed7432a8b72d00209a5f2b3ea016bbb84de4ea20826767";
const NORMALIZED_SHA256: &str = "dc6931eb95b6a5b54be8cdea2c85b28c38bab99ac8747960bf148accfff222c8";
const CONTENT_POLICY: &str = concat!(
    "default-src 'none'; script-src 'sha256-zWVigVO2WCFNPi03+zswNkfot10nFnoV3+/BdO0JpF4='; ",
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-scripts",
);
const READINESS_CHECK: &str = r#"(() => {
    const activity = document.getElementById('experiment');
    const observation = activity?.querySelector('script[type="application/json"][data-maic-observation]');
    if (activity?.querySelector('#value')?.type !== 'range'
        || activity?.querySelector('#pause')?.type !== 'checkbox'
        || activity?.querySelector('#draw')?.tagName !== 'BUTTON'
        || activity?.querySelector('#result')?.textContent !== '1'
        || !observation?.textContent) return false;
    const state = JSON.parse(observation.textContent);
    return state.version === 1 && state.current?.revision === 0
        && state.rendered?.status === 'known' && state.rendered?.basedOnRevision === 0;
})()"#;

fn reviewed_html(html: &str) -> bool {
    let expected = match html.len() {
        1251 => RAW_SHA256,
        1236 => NORMALIZED_SHA256,
        _ => return false,
    };
    format!("{:x}", Sha256::digest(html.as_bytes())) == expected
}

fn is_preview_document(
    context: COREWEBVIEW2_WEB_RESOURCE_CONTEXT,
    uri: &str,
    method: &str,
) -> bool {
    context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT && uri == PREVIEW_URL && method == "GET"
}

#[tauri::command]
pub(crate) async fn open_openmaic_html_preview(
    window: WebviewWindow,
    html: String,
) -> Result<(), String> {
    if window.label() != "main" || !reviewed_html(&html) {
        return Err(REFUSED.into());
    }
    let app = window.app_handle();
    if app.get_webview_window(PREVIEW_LABEL).is_some() {
        return Err(ALREADY_OPEN.into());
    }
    let profile_dir = app
        .path()
        .app_cache_dir()
        .map_err(|_| UNAVAILABLE)?
        .join(PREVIEW_LABEL);
    let preview = WebviewWindowBuilder::new(
        app,
        PREVIEW_LABEL,
        WebviewUrl::External(BLANK.parse().map_err(|_| UNAVAILABLE)?),
    )
    .title(PREVIEW_TITLE)
    .owner(&window)
    .map_err(|_| UNAVAILABLE)?
    .inner_size(720.0, 520.0)
    .visible(false)
    .incognito(true)
    .data_directory(profile_dir)
    .devtools(false)
    .on_navigation(|url| matches!(url.as_str(), BLANK | PREVIEW_URL))
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .build()
    .map_err(|_| UNAVAILABLE)?;

    let (ready, result) = sync_channel(1);
    let initializing = preview.with_webview(move |platform| {
        if configure_preview(platform, html.as_bytes(), ready.clone()).is_err() {
            let _ = ready.try_send(false);
        }
    });
    if initializing.is_err()
        // Wry tracks child WebView visibility separately from the top-level window.
        || preview.as_ref().show().is_err()
        || !tauri::async_runtime::spawn_blocking(move || {
            result.recv_timeout(Duration::from_secs(10)) == Ok(true)
        })
        .await
        .unwrap_or(false)
        || preview.show().is_err()
    {
        let _ = preview.destroy();
        return Err(UNAVAILABLE.into());
    }
    let _ = preview.set_focus();
    Ok(())
}

fn configure_preview(
    platform: tauri::webview::PlatformWebview,
    page: &[u8],
    ready: SyncSender<bool>,
) -> windows_webview2::core::Result<()> {
    // with_webview runs this callback on the Windows event loop, which owns these COM interfaces.
    unsafe {
        let view = platform.controller().CoreWebView2()?;
        let mut private = BOOL::default();
        view.cast::<ICoreWebView2_13>()?
            .Profile()?
            .IsInPrivateModeEnabled(&mut private)?;
        if !private.as_bool() {
            return Err(Error::from_hresult(E_FAIL));
        }

        let settings = view.Settings()?;
        settings.SetIsWebMessageEnabled(false)?;
        settings.SetAreHostObjectsAllowed(false)?;
        settings.SetAreDevToolsEnabled(false)?;
        settings.SetAreDefaultContextMenusEnabled(false)?;
        settings.SetIsBuiltInErrorPageEnabled(false)?;
        settings
            .cast::<ICoreWebView2Settings3>()?
            .SetAreBrowserAcceleratorKeysEnabled(false)?;

        let environment = platform.environment();
        let stream = SHCreateMemStream(Some(page)).ok_or_else(|| Error::from_hresult(E_FAIL))?;
        let headers = HSTRING::from(format!(
            "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: {CONTENT_POLICY}\r\n"
        ));
        let document = environment.CreateWebResourceResponse(&stream, 200, w!("OK"), &headers)?;
        let blocked = environment.CreateWebResourceResponse(
            None::<&IStream>,
            403,
            w!("Forbidden"),
            w!("Cache-Control: no-store\r\nContent-Type: text/plain\r\n"),
        )?;
        // The event subscriptions belong to this controller and expire with the preview window.
        let mut token = 0;
        let navigation_id = Rc::new(Cell::new(None));
        let started_navigation = Rc::clone(&navigation_id);
        view.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut uri = PWSTR::null();
                args.Uri(&mut uri)?;
                let uri = take_pwstr(uri);
                let mut redirected = BOOL::default();
                args.IsRedirected(&mut redirected)?;
                if uri == PREVIEW_URL && !redirected.as_bool() && started_navigation.get().is_none()
                {
                    let mut id = 0;
                    args.NavigationId(&mut id)?;
                    started_navigation.set(Some(id));
                } else {
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        let served = Rc::new(Cell::new(false));
        let document_served = Rc::clone(&served);
        let requested_navigation = Rc::clone(&navigation_id);
        view.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                // Establish a local denial before reading request details.
                args.SetResponse(&blocked)?;
                if document_served.get() || requested_navigation.get().is_none() {
                    return Ok(());
                }
                let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
                args.ResourceContext(&mut context)?;
                if context != COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                    return Ok(());
                }
                let request = args.Request()?;
                let mut uri = PWSTR::null();
                request.Uri(&mut uri)?;
                let uri = take_pwstr(uri);
                let mut method = PWSTR::null();
                request.Method(&mut method)?;
                if is_preview_document(context, &uri, &take_pwstr(method)) {
                    args.SetResponse(&document)?;
                    document_served.set(true);
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_22>()?
            .AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
        view.add_FrameNavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
            &DownloadStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetHandled(true)?;
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |view, args| {
                let (Some(view), Some(args)) = (view, args) else {
                    return Ok(());
                };
                let mut id = 0;
                args.NavigationId(&mut id)?;
                if navigation_id.get() != Some(id) {
                    return Ok(());
                }
                let mut success = BOOL::default();
                args.IsSuccess(&mut success)?;
                if !success.as_bool() || !served.get() {
                    let _ = ready.try_send(false);
                    return Ok(());
                }
                let mut source = PWSTR::null();
                view.Source(&mut source)?;
                if take_pwstr(source) != PREVIEW_URL {
                    let _ = ready.try_send(false);
                    return Ok(());
                }
                let checked = ready.clone();
                view.ExecuteScript(
                    &HSTRING::from(READINESS_CHECK),
                    &ExecuteScriptCompletedHandler::create(Box::new(move |result, value| {
                        let _ = checked.try_send(result.is_ok() && value == "true");
                        Ok(())
                    })),
                )
            })),
            &mut token,
        )?;
        view.Navigate(&HSTRING::from(PREVIEW_URL))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine as _};

    fn donor_fixture() -> String {
        include_str!("../../services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/e2e/fixtures/interactive-state.ts")
            .replace("\r\n", "\n")
            .split_once("const INTERACTIVE_HTML = `")
            .unwrap()
            .1
            .split_once("`;")
            .unwrap()
            .0
            .to_owned()
    }

    #[test]
    fn reviewed_raw_and_normalized_documents_match_the_response_csp() {
        let raw = donor_fixture();
        let normalized = raw.strip_prefix("<!doctype html>").unwrap();
        for html in [raw.as_str(), normalized] {
            assert!(reviewed_html(html));
        }
        let script = raw
            .split_once("<script>")
            .unwrap()
            .1
            .split_once("</script>")
            .unwrap()
            .0;
        let script_hash = STANDARD.encode(Sha256::digest(script.as_bytes()));
        assert!(CONTENT_POLICY.contains(&format!("script-src 'sha256-{script_hash}'")));
    }

    #[test]
    fn same_length_edits_and_other_html_are_refused_before_window_creation() {
        let raw = donor_fixture();
        let edited = raw.replacen("<body>", "<BODY>", 1);
        assert_eq!(edited.len(), raw.len());
        assert_ne!(edited, raw);
        assert!(!reviewed_html(&edited));
        assert!(!reviewed_html("<!doctype html><script>void 0</script>"));
        assert!(!reviewed_html(&format!("{raw}\n")));
    }

    #[test]
    fn response_gate_accepts_only_the_exact_get_document() {
        let document = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT;
        assert!(is_preview_document(document, PREVIEW_URL, "GET"));
        assert!(!is_preview_document(document, PREVIEW_URL, "POST"));
        assert!(!is_preview_document(document, BLANK, "GET"));
        assert!(!is_preview_document(
            document,
            &format!("{PREVIEW_URL}?x"),
            "GET"
        ));
        assert!(!is_preview_document(
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            PREVIEW_URL,
            "GET"
        ));
    }
}
