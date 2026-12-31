//! Private, observation-only first step for a future native Mac Host.
//! It deliberately supplies no process launch, credential, IPC, or restore authority.
//! No platform-specific product code may use its paths until signed bundle identity,
//! manifest content and the process/recovery contracts have independently passed.
use std::path::{Path, PathBuf};

const INVALID: &str = "MAC_HOST_LAYOUT_UNCONFIRMED";
const BUNDLE_CONTENTS: &str = "Contents";
const HOST_EXECUTABLE: &str = "MacOS/ArcheAxis";
const CORE_EXECUTABLE: &str = "MacOS/archeaxis-api";
// Proposed sealed framework layout, not a claim about an existing Mac artifact.
const PYTHON_EXECUTABLE: &str = "Frameworks/Python.framework/Versions/3.12/bin/python3.12";
const WORKER_ROUTES: &str = "Resources/workers/routes.json";
const TEXT_WORKER: &str = "Resources/workers/transport/text_ndjson.py";
const MANIFEST: &str = "Resources/backend-runtime-manifest.json";

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Observation {
    pub(crate) contents: PathBuf,
    pub(crate) host: PathBuf,
    pub(crate) core: PathBuf,
    pub(crate) python: PathBuf,
    pub(crate) routes: PathBuf,
    pub(crate) text_worker: PathBuf,
    pub(crate) manifest: PathBuf,
    pub(crate) app_data: PathBuf,
}

// Accept only route paths already declared in the trusted worker manifest.
// The platform import must not use the old Windows backslash substitution.
fn safe_route(relative: &str) -> Result<PathBuf, &'static str> {
    if relative.is_empty() || relative.len() > 512 || relative.contains(['\\', ':', '\0']) {
        return Err(INVALID);
    }
    let mut output = PathBuf::new();
    for part in relative.split('/') {
        if part.is_empty() || part == "." || part == ".."
            || !part.bytes().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'_' | b'-' | b'.')) {
            return Err(INVALID);
        }
        output.push(part);
    }
    if output.extension().and_then(|part| part.to_str()) != Some("py") {
        return Err(INVALID);
    }
    Ok(output)
}

pub(crate) fn exact_regular_member(root: &Path, relative: &Path) -> Result<PathBuf, &'static str> {
    use std::path::Component;
    let mut candidate = root.to_path_buf();
    for component in relative.components() {
        let Component::Normal(name) = component else { return Err(INVALID) };
        candidate.push(name);
        let meta = std::fs::symlink_metadata(&candidate).map_err(|_| INVALID)?;
        if meta.file_type().is_symlink() { return Err(INVALID); }
    }
    let meta = std::fs::symlink_metadata(&candidate).map_err(|_| INVALID)?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() == 0 { return Err(INVALID); }
    let canonical = candidate.canonicalize().map_err(|_| INVALID)?;
    if canonical != candidate || !canonical.starts_with(root) { return Err(INVALID); }
    // Observation only. Actual staging/launch must bind held file identity,
    // signed code/manifest digest and parent ownership, revalidate before use.
    Ok(canonical)
}

impl Observation {
    pub(crate) fn from_bundle(resources: &Path, app_data: &Path) -> Result<Self, &'static str> {
        // Tauri's resolved Resources and app_local_data_dir are trusted inputs;
        // never accept a webview-supplied path or consult inherited env variables.
        if resources.file_name().and_then(|p| p.to_str()) != Some("Resources")
            || !resources.is_absolute() || !app_data.is_absolute()
            || app_data.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
            return Err(INVALID);
        }
        let declared = resources.parent().ok_or(INVALID)?;
        if declared.file_name().and_then(|p| p.to_str()) != Some(BUNDLE_CONTENTS)
            || declared.parent().and_then(|p| p.extension()).and_then(|p| p.to_str()) != Some("app") {
            return Err(INVALID);
        }
        let contents = declared.canonicalize().map_err(|_| INVALID)?;
        if contents != declared || app_data.starts_with(&contents) || contents.starts_with(app_data) {
            return Err(INVALID);
        }
        // A future platform-specific data-root verifier must establish local
        // storage identity, ownership and safe directory handles before writes.
        Ok(Self {
            host: exact_regular_member(&contents, Path::new(HOST_EXECUTABLE))?,
            core: exact_regular_member(&contents, Path::new(CORE_EXECUTABLE))?,
            python: exact_regular_member(&contents, Path::new(PYTHON_EXECUTABLE))?,
            routes: exact_regular_member(&contents, Path::new(WORKER_ROUTES))?,
            text_worker: exact_regular_member(&contents, Path::new(TEXT_WORKER))?,
            manifest: exact_regular_member(&contents, Path::new(MANIFEST))?,
            contents,
            app_data: app_data.to_path_buf(),
        })
    }

    pub(crate) fn observe_route_path(&self, declared: &str) -> Result<PathBuf, &'static str> {
        let relative = Path::new("Resources/workers").join(safe_route(declared)?);
        exact_regular_member(&self.contents, &relative)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn source_routes_are_relative_and_exact() {
        assert_eq!(safe_route("document/worker_pdf.py").unwrap(), PathBuf::from("document/worker_pdf.py"));
        assert_eq!(safe_route("learning/worker_schedule.py").unwrap(), PathBuf::from("learning/worker_schedule.py"));
    }
    #[test]
    fn ordinary_malformed_route_spellings_are_not_paths() {
        for route in ["", "/document/worker_pdf.py", "document/../worker_pdf.py", "./worker_pdf.py",
            "document//worker_pdf.py", "document\\worker_pdf.py", "document/worker_pdf.txt"] {
            assert!(safe_route(route).is_err(), "{route}");
        }
    }
    #[test]
    fn placeholder_bundle_layout_is_only_an_observation() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap().join("AAOS.app/Contents");
        for relative in [HOST_EXECUTABLE, CORE_EXECUTABLE, PYTHON_EXECUTABLE, WORKER_ROUTES,
            TEXT_WORKER, MANIFEST, "Resources/workers/document/worker_pdf.py"] {
            let path = root.join(relative);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            // Synthetic bytes test names only. No executable, manifest or native claim.
            fs::write(&path, b"layout fixture, not a signed artifact").unwrap();
        }
        let data = temp.path().canonicalize().unwrap().join("application-data");
        let observation = Observation::from_bundle(&root.join("Resources"), &data).unwrap();
        assert_eq!(observation.observe_route_path("document/worker_pdf.py").unwrap(), root.join("Resources/workers/document/worker_pdf.py"));
        assert!(!data.exists());
        assert!(Observation::from_bundle(&root.join("Resources"), &root.join("Resources/data")).is_err());
        fs::remove_file(root.join(CORE_EXECUTABLE)).unwrap();
        assert!(Observation::from_bundle(&root.join("Resources"), &data).is_err());
    }
    #[test]
    fn symlink_is_not_observed_as_a_bundle_member() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        fs::write(root.join("actual.txt"), b"fixture").unwrap();
        std::os::unix::fs::symlink(root.join("actual.txt"), root.join("alias.txt")).unwrap();
        assert!(exact_regular_member(&root, Path::new("alias.txt")).is_err());
    }
}
