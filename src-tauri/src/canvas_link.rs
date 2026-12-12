use url::Url;
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

fn web_url(address: &str) -> Option<Url> {
    let (scheme, remainder) = address.split_once("://")?;
    let authority = remainder.split(['/', '?', '#']).next()?;
    if !(scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http"))
        || address
            .bytes()
            .any(|byte| byte <= b' ' || byte == 0x7f || byte == b'\\')
        || authority.is_empty()
        || authority.contains('@')
    {
        return None;
    }
    let url = Url::parse(address).ok()?;
    url.has_host().then_some(url)
}

#[tauri::command]
pub fn open_canvas_web_link(window: tauri::Window, address: String) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("CANVAS_LINK_UNAVAILABLE");
    }
    let url = web_url(&address).ok_or("CANVAS_LINK_INVALID")?;
    let target = HSTRING::from(url.as_str());
    // Pass a web URL to the registered handler without a command line or arguments.
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &target,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize > 32 {
        Ok(())
    } else {
        Err("CANVAS_LINK_OPEN_FAILED")
    }
}

#[cfg(test)]
mod tests {
    use super::web_url;

    #[test]
    fn canvas_link_admits_only_explicit_web_urls_without_credentials() {
        for address in [
            "https://example.org/path?q=s#heading",
            "HTTP://example.org:8080/",
        ] {
            assert!(web_url(address).is_some(), "{address}");
        }
        for address in [
            "file:///C:/private",
            "javascript:alert(1)",
            "example.org/path",
            "https://alice:secret@example.org/",
            "https://@example.org/",
            "https://exa\nmple.org/",
            "//example.org/",
            "https://",
            "https:////example.org/",
        ] {
            assert!(web_url(address).is_none(), "{address}");
        }
    }
}
