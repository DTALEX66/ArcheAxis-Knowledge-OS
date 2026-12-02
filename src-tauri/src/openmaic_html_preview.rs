use sha2::{Digest, Sha256};
use std::{sync::mpsc::sync_channel, time::Duration};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::{
    DownloadStartingEventHandler,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Settings3, ICoreWebView2_13, ICoreWebView2_22, ICoreWebView2_4,
        COREWEBVIEW2_PERMISSION_STATE_DENY, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
    },
    NavigationStartingEventHandler, PermissionRequestedEventHandler,
    WebResourceRequestedEventHandler,
};
use windows_webview2::{
    core::{w, Error, Interface, BOOL, HRESULT, HSTRING},
    Win32::System::Com::IStream,
};

pub(crate) const PREVIEW_LABEL: &str = "openmaic-html-preview";
const PREVIEW_TITLE: &str = "OpenMAIC · 隔离互动预览";
const REFUSED: &str = "OPENMAIC_HTML_PREVIEW_REFUSED";
const UNAVAILABLE: &str = "OPENMAIC_HTML_PREVIEW_UNAVAILABLE";
const ALREADY_OPEN: &str = "OPENMAIC_HTML_PREVIEW_ALREADY_OPEN";
const BLANK: &str = "about:blank";
const RAW_SHA256: &str = "ea1caf198bab5cf3aeed7432a8b72d00209a5f2b3ea016bbb84de4ea20826767";
const NORMALIZED_SHA256: &str = "dc6931eb95b6a5b54be8cdea2c85b28c38bab99ac8747960bf148accfff222c8";
const PREVIEW_PREFIX: &str = concat!(
    "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"",
    "default-src 'none'; script-src 'sha256-zWVigVO2WCFNPi03+zswNkfot10nFnoV3+/BdO0JpF4='; ",
    "base-uri 'none'; form-action 'none'\">",
);

fn reviewed_html(html: &str) -> Option<String> {
    let expected = match html.len() {
        1251 => RAW_SHA256,
        1236 => NORMALIZED_SHA256,
        _ => return None,
    };
    (format!("{:x}", Sha256::digest(html.as_bytes())) == expected)
        .then(|| format!("{PREVIEW_PREFIX}{html}"))
}

#[tauri::command]
pub(crate) async fn open_openmaic_html_preview(
    window: WebviewWindow,
    html: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err(REFUSED.into());
    }
    let page = reviewed_html(&html).ok_or(REFUSED)?;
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
    .on_navigation(|url| url.as_str() == BLANK)
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .build()
    .map_err(|_| UNAVAILABLE)?;

    let (ready, result) = sync_channel(1);
    let initializing = preview.with_webview(move |platform| {
        let configured = configure_preview(platform, &page).is_ok();
        let _ = ready.send(configured);
    });
    if initializing.is_err()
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
    page: &str,
) -> windows_webview2::core::Result<()> {
    // with_webview runs this callback on the Windows event loop, which owns these COM interfaces.
    unsafe {
        let view = platform.controller().CoreWebView2()?;
        let mut private = BOOL::default();
        view.cast::<ICoreWebView2_13>()?
            .Profile()?
            .IsInPrivateModeEnabled(&mut private)?;
        if !private.as_bool() {
            return Err(Error::from_hresult(HRESULT(0x80004005u32 as i32)));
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

        let blocked = platform.environment().CreateWebResourceResponse(
            None::<&IStream>,
            403,
            w!("Forbidden"),
            w!("Cache-Control: no-store\r\nContent-Type: text/plain\r\n"),
        )?;
        // The event subscriptions belong to this controller and expire with the preview window.
        let mut token = 0;
        view.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    args.SetResponse(&blocked)?;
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
        view.NavigateToString(&HSTRING::from(page))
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
    fn reviewed_raw_and_normalized_documents_keep_exact_bytes_after_the_csp() {
        let raw = donor_fixture();
        let normalized = raw.strip_prefix("<!doctype html>").unwrap();
        for html in [raw.as_str(), normalized] {
            assert_eq!(
                reviewed_html(html).unwrap().strip_prefix(PREVIEW_PREFIX),
                Some(html)
            );
        }
        let script = raw
            .split_once("<script>")
            .unwrap()
            .1
            .split_once("</script>")
            .unwrap()
            .0;
        let script_hash = STANDARD.encode(Sha256::digest(script.as_bytes()));
        assert!(PREVIEW_PREFIX.contains(&format!("script-src 'sha256-{script_hash}'")));
    }

    #[test]
    fn same_length_edits_and_other_html_are_refused_before_window_creation() {
        let raw = donor_fixture();
        let edited = raw.replacen("<body>", "<BODY>", 1);
        assert_eq!(edited.len(), raw.len());
        assert_ne!(edited, raw);
        assert!(reviewed_html(&edited).is_none());
        assert!(reviewed_html("<!doctype html><script>void 0</script>").is_none());
        assert!(reviewed_html(&format!("{raw}\n")).is_none());
    }
}
