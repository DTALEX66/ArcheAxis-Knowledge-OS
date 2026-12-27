//! P19 reads a bounded inventory of the live Core's own files.
//! No client path, directory traversal below object entries, content reads, or cleanup.
use super::{
    directory_object_identity, handle_information, open_data_directory, revalidate_directory_path,
    valid_hex, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT,
    FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
};
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::ErrorKind;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Component, Path, Prefix};
use std::time::{Duration, Instant};

const MAX_OBJECTS: u64 = 20_000;
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;
pub(crate) const UNAVAILABLE: &str = "WORKSPACE_STORAGE_UNAVAILABLE";
const LIMITED: &str = "WORKSPACE_STORAGE_LIMIT";

#[derive(Debug, Serialize)]
pub(crate) struct Summary {
    schema: &'static str,
    database_bytes: u64,
    wal_bytes: u64,
    shm_bytes: u64,
    original_files: u64,
    original_bytes: u64,
}

fn local_root(path: &Path) -> bool {
    // Never enumerate a network share or follow a redirect in an ancestor.
    path.is_absolute()
        && matches!(
            path.components().next(),
            Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        )
        && !path.components().any(|p| p == Component::ParentDir)
        && path
            .ancestors()
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .all(|part| {
                fs::symlink_metadata(part).is_ok_and(|meta| {
                    meta.is_dir() && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
                })
            })
}

fn length(path: &Path) -> Result<Option<u64>, &'static str> {
    // A zero access mask and full sharing avoid locking live SQLite files or
    // opening the contents of an original. Inspect the object on the held handle.
    let opened = OpenOptions::new()
        .access_mode(0)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path);
    let file = match opened {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(UNAVAILABLE),
    };
    let info = handle_information(&file).map_err(|_| UNAVAILABLE)?;
    if info.file_attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT) != 0
        || info.number_of_links != 1
    {
        return Err(UNAVAILABLE);
    }
    Ok(Some(
        (u64::from(info.file_size_high) << 32) | u64::from(info.file_size_low),
    ))
}

fn originals(dir: &Path, max: u64, deadline: Instant) -> Result<(u64, u64), &'static str> {
    match fs::symlink_metadata(dir) {
        // A workspace can be empty before its first original is written.
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok((0, 0)),
        Ok(meta) if meta.is_dir() && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0 => {
        }
        _ => return Err(UNAVAILABLE),
    }
    let (held, id) = open_data_directory(dir, true).map_err(|_| UNAVAILABLE)?;
    let mut count = 0;
    let mut bytes = 0_u64;
    for entry in fs::read_dir(dir).map_err(|_| UNAVAILABLE)? {
        if count == max || Instant::now() >= deadline {
            return Err(LIMITED);
        }
        let entry = entry.map_err(|_| UNAVAILABLE)?;
        if !entry
            .file_name()
            .to_str()
            .is_some_and(|name| valid_hex(name, 64))
        {
            // A write in progress or an unknown member prevents a complete count.
            return Err(UNAVAILABLE);
        }
        let size = length(&entry.path())?.ok_or(UNAVAILABLE)?;
        bytes = bytes.checked_add(size).ok_or(LIMITED)?;
        count += 1;
    }
    revalidate_directory_path(dir, id).map_err(|_| UNAVAILABLE)?;
    if directory_object_identity(&held).map_err(|_| UNAVAILABLE)? != id {
        return Err(UNAVAILABLE);
    }
    Ok((count, bytes))
}

pub(crate) fn check_location(root: &Path) -> Result<(), &'static str> {
    if !local_root(root) {
        return Err(UNAVAILABLE);
    }
    length(&root.join("archeaxis.sqlite"))?
        .filter(|&n| n > 0)
        .map(|_| ())
        .ok_or(UNAVAILABLE)
}

pub(crate) fn measure(root: &Path) -> Result<Summary, &'static str> {
    if !local_root(root) {
        return Err(UNAVAILABLE);
    }
    let (held, id) = open_data_directory(root, true).map_err(|_| UNAVAILABLE)?;
    let deadline = Instant::now() + Duration::from_secs(3);
    let (original_files, original_bytes) = originals(
        &root.join("archeaxis.sqlite.objects"),
        MAX_OBJECTS,
        deadline,
    )?;
    let database_bytes = length(&root.join("archeaxis.sqlite"))?
        .filter(|&n| n > 0)
        .ok_or(UNAVAILABLE)?;
    let wal_bytes = length(&root.join("archeaxis.sqlite-wal"))?.unwrap_or(0);
    let shm_bytes = length(&root.join("archeaxis.sqlite-shm"))?.unwrap_or(0);
    [database_bytes, wal_bytes, shm_bytes, original_bytes]
        .into_iter()
        .try_fold(0_u64, |n, value| n.checked_add(value))
        .filter(|sum| *sum <= MAX_SAFE_INTEGER)
        .ok_or(LIMITED)?;
    revalidate_directory_path(root, id).map_err(|_| UNAVAILABLE)?;
    if directory_object_identity(&held).map_err(|_| UNAVAILABLE)? != id || !local_root(root) {
        return Err(UNAVAILABLE);
    }
    if Instant::now() >= deadline {
        return Err(LIMITED);
    }
    Ok(Summary {
        schema: "archeaxis.workspace-storage/v1",
        database_bytes,
        wal_bytes,
        shm_bytes,
        original_files,
        original_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_managed_lengths_once_without_writing_or_returning_names() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        fs::write(dir.join("archeaxis.sqlite"), b"four").unwrap();
        let empty = measure(dir).unwrap();
        assert_eq!(empty.database_bytes, 4);
        assert_eq!((empty.original_files, empty.original_bytes), (0, 0));
        assert_eq!((empty.wal_bytes, empty.shm_bytes), (0, 0));
        let objects = dir.join("archeaxis.sqlite.objects");
        assert!(!objects.exists());
        assert_eq!(fs::read_dir(dir).unwrap().count(), 1);
        fs::create_dir(&objects).unwrap();
        fs::write(objects.join("1".repeat(64)), b"123").unwrap();
        fs::write(objects.join("a".repeat(64)), b"4567").unwrap();
        fs::write(dir.join("archeaxis.sqlite-wal"), b"12345678").unwrap();
        fs::write(dir.join("archeaxis.sqlite-shm"), b"12").unwrap();
        fs::create_dir(dir.join("backups")).unwrap();
        fs::write(dir.join("backups/private.sqlite"), b"other").unwrap();
        let value = serde_json::to_value(measure(dir).unwrap()).unwrap();
        assert_eq!(
            value,
            serde_json::json!({
                "schema":"archeaxis.workspace-storage/v1", "database_bytes":4,
                "original_files":2, "original_bytes":7, "wal_bytes":8, "shm_bytes":2
            })
        );
        assert_eq!(
            originals(&objects, 1, Instant::now() + Duration::from_secs(3)),
            Err(LIMITED)
        );
        assert_eq!(originals(&objects, 8, Instant::now()), Err(LIMITED));
        assert_eq!(
            fs::read(dir.join("archeaxis.sqlite-wal")).unwrap(),
            b"12345678"
        );
    }

    #[test]
    fn missing_primary_and_invalid_members_never_report_zero_or_partial_totals() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        assert_eq!(measure(dir).unwrap_err(), UNAVAILABLE);
        let db = dir.join("archeaxis.sqlite");
        fs::write(&db, b"").unwrap();
        assert_eq!(measure(dir).unwrap_err(), UNAVAILABLE);
        fs::write(&db, b"test").unwrap();
        let objects = dir.join("archeaxis.sqlite.objects");
        fs::create_dir(&objects).unwrap();
        let digest = objects.join("a".repeat(64));
        fs::hard_link(&db, digest).unwrap();
        assert_eq!(measure(dir).unwrap_err(), UNAVAILABLE);
        fs::write(objects.join("other"), b"unknown").unwrap();
        assert_eq!(
            originals(&objects, 3, Instant::now() + Duration::from_secs(3)),
            Err(UNAVAILABLE)
        );
        assert!(!local_root(Path::new("relative")));
        assert!(!local_root(Path::new(r"\\server\share\unavailable")));
    }

    #[test]
    fn unexpected_directory_or_in_progress_object_suppresses_summary() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        fs::write(dir.join("archeaxis.sqlite"), b"test").unwrap();
        let objects = dir.join("archeaxis.sqlite.objects");
        fs::create_dir(&objects).unwrap();
        fs::write(objects.join(".pending"), b"new original").unwrap();
        assert_eq!(measure(dir).unwrap_err(), UNAVAILABLE);
        fs::create_dir(dir.join("archeaxis.sqlite-shm")).unwrap();
        assert_eq!(length(&dir.join("archeaxis.sqlite-shm")), Err(UNAVAILABLE));
    }

    #[test]
    fn rejects_redirected_object_directory() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let other = tempfile::tempdir().unwrap();
        fs::write(dir.join("archeaxis.sqlite"), b"test").unwrap();
        let link = dir.join("archeaxis.sqlite.objects");
        let status = std::process::Command::new("cmd.exe")
            .args(["/d", "/c", "mklink", "/J"])
            .arg(&link)
            .arg(other.path())
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(measure(dir).unwrap_err(), UNAVAILABLE);
        assert!(!local_root(&link));
        assert_eq!(fs::read_dir(other.path()).unwrap().count(), 0);
    }
}
