//! Product-specific, user-bound DPAPI storage. One atomic encrypted snapshot
//! preserves rotating token sets without splitting them across credential slots.
use super::{Accounts, Result, UNAVAILABLE};
use std::{
    fs::{File, OpenOptions},
    io::{ErrorKind, Read, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Component, Path, PathBuf, Prefix},
};
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{LocalFree, HLOCAL},
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    },
};

const STORE: &str = "chatgpt-accounts.dpapi";
const MAX: usize = 8 * 1024 * 1024;
const OPEN_REPARSE: u32 = 0x0020_0000;
const BACKUP_SEMANTICS: u32 = 0x0200_0000;
const REPARSE: u32 = 0x400;

fn protect(data: &mut [u8], encrypt: bool) -> Result<Vec<u8>> {
    if data.is_empty() || data.len() > MAX {
        return Err(UNAVAILABLE);
    }
    let src = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_mut_ptr(),
    };
    let mut salt = *b"ArcheAxis.Knowledge.ChatGPT.OSS.v1";
    let entropy = CRYPT_INTEGER_BLOB {
        cbData: salt.len() as u32,
        pbData: salt.as_mut_ptr(),
    };
    let mut out = CRYPT_INTEGER_BLOB::default();
    // Safety: DPAPI reads only these bounded buffers and returns a LocalAlloc
    // buffer. No machine-wide flag, UI or unprotected fallback is permitted.
    unsafe {
        if encrypt {
            CryptProtectData(
                &src,
                PCWSTR::null(),
                Some(&entropy),
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &src,
                None,
                Some(&entropy),
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        }
        .map_err(|_| UNAVAILABLE)?;
        if out.pbData.is_null() {
            return Err(UNAVAILABLE);
        }
        let bytes = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let result = if bytes.is_empty() || bytes.len() > MAX {
            Err(UNAVAILABLE)
        } else {
            Ok(bytes.to_vec())
        };
        bytes.fill(0);
        let _ = LocalFree(Some(HLOCAL(out.pbData.cast())));
        result
    }
}

fn directory(root: &Path) -> Result<File> {
    // The owning host supplies the data root. Reject UNC, traversal and
    // redirection, and hold the directory against replacement during updates.
    if !root.is_absolute()
        || !matches!(root.components().next(),Some(Component::Prefix(prefix))
        if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        || root.components().any(|c| c == Component::ParentDir)
    {
        return Err(UNAVAILABLE);
    }
    for path in root.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let meta = path.symlink_metadata().map_err(|_| UNAVAILABLE)?;
        if !meta.is_dir() || meta.file_attributes() & REPARSE != 0 {
            return Err(UNAVAILABLE);
        }
    }
    let handle = OpenOptions::new()
        .read(true)
        .share_mode(3)
        .custom_flags(OPEN_REPARSE | BACKUP_SEMANTICS)
        .open(root)
        .map_err(|_| UNAVAILABLE)?;
    if handle
        .metadata()
        .map_err(|_| UNAVAILABLE)?
        .file_attributes()
        & REPARSE
        != 0
    {
        return Err(UNAVAILABLE);
    }
    Ok(handle)
}

pub(super) fn read(root: &Path) -> Result<Accounts> {
    let _directory = directory(root)?;
    load(root)
}

fn load(root: &Path) -> Result<Accounts> {
    let file = match OpenOptions::new()
        .read(true)
        .custom_flags(OPEN_REPARSE)
        .open(root.join(STORE))
    {
        Ok(file) => file,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Accounts::default()),
        Err(_) => return Err(UNAVAILABLE),
    };
    let meta = file.metadata().map_err(|_| UNAVAILABLE)?;
    if !meta.is_file() || meta.file_attributes() & REPARSE != 0 || meta.len() > MAX as u64 {
        return Err(UNAVAILABLE);
    }
    let mut bytes = Vec::new();
    file.take(MAX as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| UNAVAILABLE)?;
    let mut plain = protect(&mut bytes, false)?;
    let accounts = serde_json::from_slice::<Accounts>(&plain);
    plain.fill(0);
    let accounts = accounts.map_err(|_| UNAVAILABLE)?;
    accounts.validate()?;
    Ok(accounts)
}

pub(super) struct Vault {
    root: PathBuf,
    _directory: File,
    _exclusive: File,
}

impl Vault {
    pub fn lock(root: &Path) -> Result<Self> {
        let held = directory(root)?;
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .share_mode(0)
            .custom_flags(OPEN_REPARSE)
            .open(root.join("chatgpt-accounts.lock"))
            .map_err(|e| {
                if e.raw_os_error() == Some(32) {
                    "ACCOUNT_BUSY"
                } else {
                    UNAVAILABLE
                }
            })?;
        let meta = lock.metadata().map_err(|_| UNAVAILABLE)?;
        if !meta.is_file() || meta.file_attributes() & REPARSE != 0 {
            return Err(UNAVAILABLE);
        }
        Ok(Self {
            root: root.into(),
            _directory: held,
            _exclusive: lock,
        })
    }

    pub fn load(&self) -> Result<Accounts> {
        load(&self.root)
    }

    pub fn save(&self, accounts: &Accounts) -> Result<()> {
        accounts.validate()?;
        let mut plain = serde_json::to_vec(accounts).map_err(|_| UNAVAILABLE)?;
        let cipher = protect(&mut plain, true);
        plain.fill(0);
        let mut tmp = tempfile::NamedTempFile::new_in(&self.root).map_err(|_| UNAVAILABLE)?;
        tmp.write_all(&cipher?).map_err(|_| UNAVAILABLE)?;
        tmp.as_file().sync_all().map_err(|_| UNAVAILABLE)?;
        tmp.persist(self.root.join(STORE))
            .map_err(|_| UNAVAILABLE)?;
        Ok(())
    }
}
