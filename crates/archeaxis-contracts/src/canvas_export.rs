//! Files accompanying a root JSON Canvas are addressed by their exact portable paths.
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_RESOURCE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_RESOURCES: usize = 128;

pub fn valid_resource_path(path: &str) -> bool {
    path.len() <= 1024
        && !path.contains(['\\', ':', '?', '%', '<', '>', '"', '|', '*', '#'])
        && !path.chars().any(char::is_control)
        && path.split('/').all(|part| {
            let stem = part
                .split('.')
                .next()
                .unwrap()
                .trim_end()
                .to_ascii_uppercase();
            !part.starts_with('.')
                && !part.is_empty()
                && part.encode_utf16().count() <= 255
                && !part.ends_with(['.', ' '])
                && !matches!(
                    stem.as_str(),
                    "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
                )
                && !stem
                    .strip_prefix("COM")
                    .or_else(|| stem.strip_prefix("LPT"))
                    .is_some_and(|n| {
                        matches!(
                            n,
                            "0" | "1"
                                | "2"
                                | "3"
                                | "4"
                                | "5"
                                | "6"
                                | "7"
                                | "8"
                                | "9"
                                | "¹"
                                | "²"
                                | "³"
                        )
                    })
        })
}

/// Treat case aliases and file/directory collisions as ambiguous on every host.
/// Repeated references to the same exact file are supported.
pub fn conflicting_paths<'a>(paths: impl IntoIterator<Item = &'a str>) -> BTreeSet<&'a str> {
    let mut files = BTreeMap::<String, BTreeSet<&str>>::new();
    let mut folders = BTreeMap::<String, &str>::new();
    let mut ambiguous_folders = BTreeSet::new();
    for path in paths
        .into_iter()
        .chain(["document.canvas", "manifest.json"])
    {
        files.entry(path.to_uppercase()).or_default().insert(path);
        for (index, _) in path.match_indices('/') {
            let part = &path[..index];
            let folded = part.to_uppercase();
            if *folders.entry(folded.clone()).or_insert(part) != part {
                ambiguous_folders.insert(folded);
            }
        }
    }
    let mut conflicts = BTreeSet::from(["document.canvas", "manifest.json"]);
    for (folded, names) in &files {
        if names.len() > 1 {
            conflicts.extend(names);
        }
        for (index, _) in folded.match_indices('/') {
            if ambiguous_folders.contains(&folded[..index]) {
                conflicts.extend(names);
            }
            if let Some(other) = files.get(&folded[..index]) {
                conflicts.extend(names);
                conflicts.extend(other);
            }
        }
    }
    conflicts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aliases_in_parent_directories_omit_all_affected_files() {
        let paths = [
            "Notes/a.md",
            "notes/b.md",
            "Docs/Sub/c.md",
            "Docs/sub/nested/d.md",
            "same/left.md",
            "same/right.md",
            "duplicate.md",
            "duplicate.md",
        ];
        let actual = conflicting_paths(paths);
        for path in &paths[..4] {
            assert!(actual.contains(path));
        }
        for path in &paths[4..] {
            assert!(!actual.contains(path));
        }
    }
}
