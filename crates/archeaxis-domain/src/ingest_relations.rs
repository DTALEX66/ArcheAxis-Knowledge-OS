//! Original-CAS link adapter into existing versioned Document relations.
//! No vault registry, filesystem walk, knowledge admission or worker execution.
use crate::{
    canvas_export, document, ingest_batches as batches,
    object_reference::{self, Reference},
    research, vault,
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

const RELATION_SOURCE_BYTES: usize = 256 * 1024;
const PULL_SOURCE_BYTES: usize = 2 * 1024 * 1024;
const MAX_MOVED_MEMBERS: usize = 256;
const MAX_LATE_NOTES: usize = 256;
const VAULT_LATE_PROJECTION_ATTR: &str = "archeaxis_obsidian_late_note_projection";
const VAULT_LATE_PROJECTION_SCHEMA: &str = "archeaxis.obsidian-late-note-projection/v1";
const VAULT_LATE_MOVE_PROJECTION_ATTR: &str = "archeaxis_obsidian_late_move_projection";
const VAULT_REFRESHED_RELATIONS_ATTR: &str = "archeaxis_obsidian_refreshed_relations";
const VAULT_PATH_PROJECTION_ATTR: &str = "archeaxis_obsidian_vault_path_projection";
const HEADING_SECTIONS_ATTR: &str = "archeaxis_obsidian_heading_sections";
const HEADING_SECTIONS_SCHEMA: &str = "archeaxis.obsidian-heading-sections/v1";
const VAULT_PATH_PROJECTION_SCHEMA: &str = "archeaxis.obsidian-vault-path-projection/v1";

#[derive(Debug)]
pub enum Error {
    Invalid(&'static str),
    NotFound,
    Conflict(i64),
    ScopeConflict,
    Sql(rusqlite::Error),
}
impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sql(error)
    }
}
impl From<document::Error> for Error {
    fn from(error: document::Error) -> Self {
        match error {
            document::Error::Invalid(m) => Self::Invalid(m),
            document::Error::NotFound => Self::NotFound,
            document::Error::Conflict(v) => Self::Conflict(v),
            document::Error::Sql(e) => Self::Sql(e),
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentBinding {
    pub document_id: String,
    pub version: i64,
    pub content_sha256: String,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub ordinal: i64,
    pub source_id: String,
    pub source_revision: String,
    pub document: Option<DocumentBinding>,
}
/// A human-selected block, never an inferred heading slug or imported block ID.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct FragmentBinding {
    pub link_ordinal: usize,
    pub target_ordinal: i64,
    pub fragment: String,
    pub fragment_is_block: bool,
    pub block_id: String,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Apply {
    pub workspace_id: String,
    pub restore_epoch: String,
    pub source_id: String,
    pub source_revision: String,
    pub document_id: String,
    pub expected_version: i64,
    pub content_sha256: String,
    pub targets: Vec<Target>,
    #[serde(default)]
    pub fragment_bindings: Vec<FragmentBinding>,
    pub vault_pull: Option<VaultPull>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct VaultMove {
    pub ordinal: i64,
    pub current_path: String,
    pub proof_source_id: String,
    pub proof_sha256: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct VaultPull {
    pub source_id: String,
    pub source_revision: String,
    pub editor_json: Value,
    pub revision_basis: Value,
    pub visible_ordinals: BTreeSet<i64>,
    #[serde(default)]
    pub moved_members: Vec<VaultMove>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub late_notes: Vec<VaultLateNote>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub moved_late_notes: Vec<VaultLateMove>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_missing_links: Option<VaultMissingLinkRefresh>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct VaultMissingLinkRefresh {
    pub links: BTreeMap<usize, String>,
    pub added_documents: BTreeSet<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub discover: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct RefreshedVaultRelation {
    ordinal: usize,
    source_id: String,
    source_revision: String,
    relation: Value,
}

/// A note added after the original immutable directory manifest. Its original
/// Document v1 and Source origin alias supply the binding.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct VaultLateNote {
    pub document_id: String,
    pub path: String,
    pub source_id: String,
    pub source_revision: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct VaultLateMove {
    pub document_id: String,
    pub current_path: String,
    pub proof_source_id: String,
    pub proof_sha256: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct VaultLateProjection {
    schema: String,
    source_id: String,
    source_revision: String,
    visible_ordinals: BTreeSet<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    moved_members: Vec<VaultMove>,
    late_notes: Vec<VaultLateNote>,
}

/// Stored separately so older readers never parse a moved-owner source pin
/// using the immutable original path's projection schema.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct VaultLateMoveProjection {
    projection: VaultLateProjection,
    moved_late_notes: Vec<VaultLateMove>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct VaultPathProjection {
    schema: String,
    source_id: String,
    source_revision: String,
    visible_ordinals: BTreeSet<i64>,
    moved_members: Vec<VaultMove>,
}
fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}
fn batch_error(e: batches::Error) -> Error {
    match e {
        batches::Error::Invalid(m) => Error::Invalid(m),
        batches::Error::Conflict => Error::ScopeConflict,
        batches::Error::NotFound => Error::NotFound,
        batches::Error::Sql(e) => Error::Sql(e),
    }
}
fn note(path: &str) -> bool {
    path.to_lowercase().ends_with(".md") || path.to_lowercase().ends_with(".markdown")
}

fn bound_member(
    conn: &Connection,
    batch: &str,
    ordinal: i64,
    source: &str,
    revision: &str,
    total: &mut usize,
    origin: bool,
) -> Result<(batches::StoredMember, Vec<u8>), Error> {
    let member = batches::executable_member(conn, batch, ordinal).map_err(batch_error)?;
    if member.source_id.as_deref() != Some(source) || member.revision.as_deref() != Some(revision) {
        return Err(Error::Invalid(
            "source binding differs from imported batch member",
        ));
    }
    object_reference::validate(
        conn,
        &Reference::Source {
            source_id: source.into(),
            sha256: revision.into(),
        },
    )?;
    if member.byte_length < 0 || member.byte_length > 2 * 1024 * 1024 {
        return Err(Error::Invalid("relation input asset exceeds byte budget"));
    }
    *total += member.byte_length as usize;
    if *total > 8 * 1024 * 1024 {
        return Err(Error::Invalid(
            "relation input aggregate exceeds byte budget",
        ));
    }
    let bytes = archeaxis_store_sqlite::raw_objects::read_bounded(
        conn,
        revision,
        member.byte_length as usize,
    )?;
    if bytes.len() as i64 != member.byte_length || digest(&bytes) != revision {
        return Err(Error::Invalid("original CAS identity mismatch"));
    }
    // Raw Markdown can be consumed without scheduling a worker. An existing
    // note conversion must not be pending/failed or bound to another source.
    if note(&member.path) || (origin && member.path.to_ascii_lowercase().ends_with(".canvas")) {
        if let Some(job) = &member.job_id {
            let row: Option<(String, String)> = conn
                .query_row(
                    "SELECT state,input_ref FROM jobs WHERE job_id=?1",
                    [job],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            if row
                .as_ref()
                .is_none_or(|(state, input)| state != "succeeded" || input != source)
            {
                return Err(Error::Invalid(
                    "bound note conversion is incomplete or has a different input",
                ));
            }
        }
    }
    Ok((member, bytes))
}
fn bound_document(
    conn: &Connection,
    binding: &DocumentBinding,
    source: &str,
    revision: &str,
) -> Result<Value, Error> {
    object_reference::validate_shape(&Reference::Document {
        document_id: binding.document_id.clone(),
        version: binding.version,
        block_id: None,
    })?;
    let doc = document::read(conn, &binding.document_id, Some(binding.version))?;
    if doc["source_id"] != source
        || doc["source_revision"] != revision
        || doc["content_sha256"] != binding.content_sha256
    {
        return Err(Error::Invalid(
            "document snapshot does not match source and content identity",
        ));
    }
    Ok(doc)
}

struct CanvasResourceNode {
    id: String,
    has_subpath: bool,
    background: bool,
}

pub(crate) fn canvas_fragment(subpath: &str) -> Option<(&str, bool)> {
    let fragment = subpath.strip_prefix('#')?;
    if let Some(block) = fragment.strip_prefix('^') {
        return (!block.is_empty()
            && block
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'))
        .then_some((block, true));
    }
    (!fragment.trim().is_empty()
        && !fragment.contains('#')
        && !fragment.chars().any(char::is_control))
    .then_some((fragment, false))
}

fn normalized(base: &str, target: &str) -> Option<String> {
    if target.is_empty() || target.starts_with('/') || target.contains(['\\', ':', '\0', '?', '%'])
    {
        return None;
    }
    let mut parts: Vec<&str> = base.split('/').filter(|p| !p.is_empty()).collect();
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}
fn candidates(path: &str) -> Vec<String> {
    let mut names = vec![path.to_owned()];
    if !path.rsplit('/').next().unwrap_or("").contains('.') {
        names.push(format!("{path}.md"));
        names.push(format!("{path}.markdown"));
    }
    names
}
fn resolve<K: Clone + Ord>(
    link: &vault::Link,
    source_path: &str,
    paths: &BTreeMap<K, String>,
) -> Result<K, &'static str> {
    let target = &link.target;
    // This adapter does not parse Markdown titles or angle destinations. Do not
    // mistake their literal syntax for an existing member with a similar name.
    if link.syntax == "markdown"
        && (target.chars().any(char::is_whitespace) || target.contains(['<', '>', '\"', '\'']))
    {
        return Err("unsafe_or_unsupported_target");
    }
    if target.contains(':') || target.starts_with("//") {
        return Err("external_reference_not_followed");
    }
    if link.syntax == "canvas_file" {
        if normalized("", target).as_deref() != Some(target.as_str()) {
            return Err("unsafe_or_unsupported_target");
        }
        let folded = target.to_lowercase();
        let mut matches = paths
            .iter()
            .filter(|(_, path)| path.to_lowercase() == folded);
        let (ordinal, path) = matches.next().ok_or("missing_target")?;
        if matches.next().is_some() {
            return Err("ambiguous_target");
        }
        return if path == target {
            Ok(ordinal.clone())
        } else {
            Err("missing_target")
        };
    }
    let parent = source_path.rsplit_once('/').map(|(p, _)| p).unwrap_or("");
    let relative = normalized(parent, target).ok_or("unsafe_or_unsupported_target")?;
    let bare = !target.contains('/');
    // Dot segments explicitly select the current member's parent. They must
    // never be reinterpreted against the batch root (or shadowed by a root
    // member); normalized() has already refused any step above that root.
    let relative_dots = target.split('/').any(|part| matches!(part, "." | ".."));
    let names = if link.syntax == "wiki" && !bare && !relative_dots {
        let root = normalized("", target).ok_or("unsafe_or_unsupported_target")?;
        let root_names = candidates(&root);
        if paths
            .values()
            .any(|p| root_names.iter().any(|n| n.eq_ignore_ascii_case(p)))
        {
            root_names
        } else {
            candidates(&relative)
        }
    } else if link.syntax == "wiki" && bare {
        candidates(target)
    } else {
        candidates(&relative)
    };
    // Case-only collisions and basename collisions are ambiguous even on a
    // case-sensitive machine. Never choose whichever row happened to come first.
    let matches: Vec<_> = paths
        .iter()
        .filter(|(_, p)| {
            let p = if link.syntax == "wiki" && bare {
                p.rsplit('/').next().unwrap_or(p)
            } else {
                p.as_str()
            };
            names.iter().any(|n| n.to_lowercase() == p.to_lowercase())
        })
        .map(|(i, _)| i)
        .collect();
    if matches.len() > 1 {
        Err("ambiguous_target")
    } else {
        matches.into_iter().next().cloned().ok_or("missing_target")
    }
}

fn batch_paths(conn: &Connection, batch: &str) -> Result<BTreeMap<i64, String>, Error> {
    let mut stmt = conn.prepare(
        "SELECT ordinal,relative_path FROM ingest_batch_members WHERE batch_id=?1 ORDER BY ordinal",
    )?;
    Ok(stmt
        .query_map([batch], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?)
}

fn markdown_relation_id(
    batch: &str,
    ordinal: i64,
    source: &str,
    revision: &str,
    index: usize,
) -> String {
    format!(
        "ingest_{}",
        digest(format!("{batch}|{ordinal}|{source}|{revision}|{index}").as_bytes())
    )
}

fn pull_source_bytes(
    conn: &Connection,
    batch: &str,
    path: &str,
    source: &str,
    revision: &str,
) -> Result<Vec<u8>, Error> {
    verify_vault_source(conn, batch, path, source, revision)?;
    Ok(archeaxis_store_sqlite::raw_objects::read_bounded(
        conn,
        revision,
        PULL_SOURCE_BYTES,
    )?)
}

fn verify_vault_source(
    conn: &Connection,
    batch: &str,
    path: &str,
    source: &str,
    revision: &str,
) -> Result<(), Error> {
    object_reference::validate(
        conn,
        &Reference::Source {
            source_id: source.into(),
            sha256: revision.into(),
        },
    )?;
    let mut origin = format!("vault/{batch}/");
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~/".contains(&byte) {
            origin.push(char::from(byte));
        } else {
            write!(origin, "%{byte:02X}").unwrap();
        }
    }
    if !crate::source::list_origins(conn, source)?
        .iter()
        .any(|(kind, value, name, _)| {
            kind == "path" && value == &origin && name.as_deref() == Some(path)
        })
    {
        return Err(Error::Invalid(
            "pull source is not registered for this Vault member",
        ));
    }
    Ok(())
}

fn valid_late_note_path(path: &str) -> bool {
    path.len() <= 4096
        && note(path)
        && crate::vault_members::path_problems(path).is_empty()
        && !path.contains(['\\', ':', '?'])
        && !path.chars().any(char::is_control)
        && !path
            .split('/')
            .any(|name| name.is_empty() || name.starts_with('.'))
}

fn verify_late_note(conn: &Connection, batch: &str, entry: &VaultLateNote) -> Result<(), Error> {
    let path = &entry.path;
    if !valid_late_note_path(path) {
        return Err(Error::Invalid("invalid connected Vault late note path"));
    }
    verify_vault_source(conn, batch, path, &entry.source_id, &entry.source_revision)?;
    let fixed = document::read_verified(conn, &entry.document_id, Some(1))?;
    if fixed["editor_json"]["attrs"]["obsidian_batch"] != batch
        || fixed["editor_json"]["attrs"]["obsidian_path"] != *path
        || fixed["source_id"] != entry.source_id
        || fixed["source_revision"] != entry.source_revision
    {
        return Err(Error::Invalid(
            "connected Vault late note differs from its immutable declaration",
        ));
    }
    Ok(())
}

fn late_vault_notes(
    conn: &Connection,
    batch: &str,
    original: &BTreeMap<i64, String>,
    effective: &BTreeMap<i64, String>,
    notes: &[VaultLateNote],
    moves: &[VaultLateMove],
) -> Result<BTreeMap<String, VaultLateNote>, Error> {
    if notes.len() > MAX_LATE_NOTES || moves.len() > notes.len() {
        return Err(Error::Invalid("connected Vault late note limit exceeded"));
    }
    let mut moved = BTreeMap::new();
    for movement in moves {
        if moved
            .insert(movement.document_id.as_str(), movement)
            .is_some()
        {
            return Err(Error::Invalid("ambiguous connected Vault late note move"));
        }
    }
    let mut witnesses = BTreeMap::new();
    let mut paths: BTreeSet<_> = original
        .values()
        .chain(effective.values())
        .cloned()
        .collect();
    for note in notes {
        verify_late_note(conn, batch, note)?;
        let mut effective_note = note.clone();
        if let Some(movement) = moved.remove(note.document_id.as_str()) {
            if movement.current_path == note.path
                || !valid_late_note_path(&movement.current_path)
                || !same_markdown_suffix(&note.path, &movement.current_path)
            {
                return Err(Error::Invalid(
                    "invalid connected Vault late note move path",
                ));
            }
            verify_vault_source(
                conn,
                batch,
                &movement.current_path,
                &movement.proof_source_id,
                &movement.proof_sha256,
            )?;
            verify_vault_move_baseline(
                conn,
                batch,
                &note.path,
                &note.document_id,
                Some(&note.source_revision),
                &movement.proof_sha256,
            )?;
            effective_note.path.clone_from(&movement.current_path);
        }
        if paths
            .iter()
            .any(|other| conflicting_vault_paths(&effective_note.path, other))
            || witnesses
                .insert(note.document_id.clone(), effective_note.clone())
                .is_some()
        {
            return Err(Error::Invalid(
                "connected Vault late note paths or identities collide",
            ));
        }
        paths.insert(effective_note.path);
    }
    if !moved.is_empty() {
        return Err(Error::Invalid("moved Vault late note is not visible"));
    }
    Ok(witnesses)
}

fn same_markdown_suffix(first: &str, second: &str) -> bool {
    first.rsplit('.').next().map(str::to_ascii_lowercase)
        == second.rsplit('.').next().map(str::to_ascii_lowercase)
}

fn conflicting_vault_paths(first: &str, second: &str) -> bool {
    for (first, second) in first.split('/').zip(second.split('/')) {
        if first == second {
            continue;
        }
        return first.to_lowercase() == second.to_lowercase();
    }
    true // Same path or one member would also have to be a directory.
}

fn vault_path<'a>(
    owner: &VaultMemberKey,
    originals: &'a BTreeMap<i64, String>,
    late: &'a BTreeMap<String, VaultLateNote>,
) -> Result<&'a str, Error> {
    match owner {
        VaultMemberKey::Original(ordinal) => originals.get(ordinal).map(String::as_str),
        VaultMemberKey::Late(id) => late.get(id).map(|note| note.path.as_str()),
    }
    .ok_or(Error::Invalid("Vault pull member is not visible"))
}

fn fixed_vault_target(
    conn: &Connection,
    batch: &str,
    ordinal: i64,
) -> Result<Result<Reference, &'static str>, Error> {
    let member = match batches::executable_member(conn, batch, ordinal) {
        Ok(member) => member,
        Err(batches::Error::Invalid(_)) | Err(batches::Error::NotFound) => {
            return Ok(Err("missing_target"));
        }
        Err(error) => return Err(batch_error(error)),
    };
    let (Some(source_id), Some(source_revision)) = (member.source_id, member.revision) else {
        return Ok(Err("target_binding_required"));
    };
    let source = Reference::Source {
        source_id: source_id.clone(),
        sha256: source_revision.clone(),
    };
    object_reference::validate(conn, &source)?;
    if !note(&member.path) {
        return Ok(Ok(source));
    }
    let mut stmt = conn.prepare(
        "SELECT d.document_id FROM documents d JOIN document_versions v
           ON v.document_id=d.document_id AND v.version=1
         WHERE d.source_id=?1 AND d.source_revision=?2
           AND json_extract(v.editor_json,'$.attrs.obsidian_batch')=?3
           AND json_extract(v.editor_json,'$.attrs.obsidian_path')=?4
         ORDER BY d.document_id LIMIT 2",
    )?;
    let ids = stmt
        .query_map(
            rusqlite::params![source_id, source_revision, batch, member.path],
            |row| row.get::<_, String>(0),
        )?
        .collect::<Result<Vec<_>, _>>()?;
    match ids.as_slice() {
        [id] => Ok(Ok(Reference::Document {
            document_id: id.clone(),
            version: 1,
            block_id: None,
        })),
        [] => Ok(Err("note_document_binding_required")),
        _ => Ok(Err("ambiguous_target")),
    }
}

fn verify_vault_move(
    conn: &Connection,
    batch: &str,
    original_path: &str,
    movement: &VaultMove,
) -> Result<(), Error> {
    let current_path = &movement.current_path;
    if current_path == original_path
        || current_path.len() > 4096
        || !note(original_path)
        || !note(current_path)
        || !same_markdown_suffix(original_path, current_path)
        || current_path.chars().any(char::is_control)
        || current_path.split('/').any(|part| part.starts_with('.'))
        || normalized("", current_path).as_deref() != Some(current_path.as_str())
    {
        return Err(Error::Invalid("invalid connected Vault Markdown move path"));
    }
    let member = batches::executable_member(conn, batch, movement.ordinal).map_err(batch_error)?;
    let Ok(Reference::Document { document_id, .. }) =
        fixed_vault_target(conn, batch, movement.ordinal)?
    else {
        return Err(Error::Invalid(
            "moved Vault member lacks a unique fixed document",
        ));
    };
    verify_vault_source(
        conn,
        batch,
        current_path,
        &movement.proof_source_id,
        &movement.proof_sha256,
    )?;
    verify_vault_move_baseline(
        conn,
        batch,
        original_path,
        &document_id,
        member.revision.as_deref(),
        &movement.proof_sha256,
    )
}

fn verify_vault_move_baseline(
    conn: &Connection,
    batch: &str,
    original_path: &str,
    document_id: &str,
    original_revision: Option<&str>,
    proof_sha256: &str,
) -> Result<(), Error> {
    if original_revision == Some(proof_sha256) {
        return Ok(());
    }
    // A move can follow an earlier connected pull. Bind that preimage to this
    // exact original document, its saved CAS pin and its saved path, even after
    // later pulls have changed the current contents at the moved path.
    let baseline: Option<(String, String)> = conn
        .query_row(
            "SELECT json_extract(revision_basis,'$.position.source_id'),
                    json_extract(revision_basis,'$.position.vault_path')
               FROM document_versions WHERE document_id=?1
                AND json_extract(editor_json,'$.attrs.obsidian_batch')=?2
                AND json_extract(editor_json,'$.attrs.obsidian_path')=?3
                AND json_extract(editor_json,'$.attrs.obsidian_sync_source.sha256')=?4
                AND json_extract(revision_basis,'$.position.sha256')=?4
                AND json_extract(revision_basis,'$.reference_version')=version-1
                AND json_extract(revision_basis,'$.position.source_id')=
                    json_extract(editor_json,'$.attrs.obsidian_sync_source.source_id')
                AND json_type(revision_basis,'$.position.source_id')='text'
                AND json_type(revision_basis,'$.position.vault_path')='text'
               ORDER BY version LIMIT 1",
            rusqlite::params![document_id, batch, original_path, proof_sha256],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((baseline_source, baseline_path)) = baseline else {
        return Err(Error::Invalid(
            "Vault move proof differs from its saved member bytes",
        ));
    };
    verify_vault_source(conn, batch, &baseline_path, &baseline_source, proof_sha256)
}

fn effective_vault_paths(
    conn: &Connection,
    batch: &str,
    original_paths: &BTreeMap<i64, String>,
    visible: &BTreeSet<i64>,
    moves: &[VaultMove],
) -> Result<BTreeMap<i64, String>, Error> {
    if moves.len() > MAX_MOVED_MEMBERS
        || !visible
            .iter()
            .all(|ordinal| original_paths.contains_key(ordinal))
    {
        return Err(Error::Invalid(
            "invalid connected Vault path mapping budget or member",
        ));
    }
    // Preserve earlier resolver behavior when no moves are supplied. A moved
    // namespace is effective only over members that still exist in this Vault.
    if moves.is_empty() {
        return Ok(original_paths.clone());
    }
    let mut paths: BTreeMap<_, _> = original_paths
        .iter()
        .filter(|(ordinal, _)| visible.contains(ordinal))
        .map(|(ordinal, path)| (*ordinal, path.clone()))
        .collect();
    let mut moved = BTreeSet::new();
    let mut proof_revisions = BTreeSet::new();
    for movement in moves {
        let Some(path) = paths.get_mut(&movement.ordinal) else {
            return Err(Error::Invalid("moved Vault member is not visible"));
        };
        if !moved.insert(movement.ordinal) || !proof_revisions.insert(&movement.proof_sha256) {
            return Err(Error::Invalid("ambiguous moved Vault member proof"));
        }
        verify_vault_move(conn, batch, path, movement)?;
        path.clone_from(&movement.current_path);
    }
    let folded: Vec<_> = paths
        .iter()
        .map(|(ordinal, path)| (ordinal, path.to_lowercase()))
        .collect();
    for (ordinal, name) in folded.iter().filter(|(ordinal, _)| moved.contains(ordinal)) {
        if folded.iter().any(|(other, path)| {
            ordinal != other
                && (path == name
                    || path
                        .strip_prefix(name)
                        .is_some_and(|rest| rest.starts_with('/'))
                    || name
                        .strip_prefix(path)
                        .is_some_and(|rest| rest.starts_with('/')))
        }) {
            return Err(Error::Invalid("moved Vault paths collide"));
        }
    }
    Ok(paths)
}

fn fixed_vault_fragment(
    conn: &Connection,
    batch: &str,
    key: &VaultMemberKey,
    late: &BTreeMap<String, VaultLateNote>,
    target: &Reference,
    fragment: &str,
    is_block: bool,
) -> Result<Result<Reference, &'static str>, Error> {
    let Reference::Document {
        document_id,
        version: 1,
        ..
    } = target
    else {
        return Ok(Err("fragment_target_not_markdown"));
    };
    let bytes = match key {
        VaultMemberKey::Original(ordinal) => {
            let member = batches::executable_member(conn, batch, *ordinal).map_err(batch_error)?;
            if member.byte_length as usize > RELATION_SOURCE_BYTES {
                return Ok(Err("fragment_target_above_relation_byte_budget"));
            }
            let Some(revision) = member.revision else {
                return Ok(Err("fragment_definition_unavailable"));
            };
            archeaxis_store_sqlite::raw_objects::read_bounded(
                conn,
                &revision,
                RELATION_SOURCE_BYTES,
            )?
        }
        VaultMemberKey::Late(id) => {
            let Ok(bytes) = archeaxis_store_sqlite::raw_objects::read_bounded(
                conn,
                &late[id].source_revision,
                RELATION_SOURCE_BYTES,
            ) else {
                return Ok(Err("fragment_definition_unavailable"));
            };
            bytes
        }
    };
    let Ok(original) = std::str::from_utf8(&bytes) else {
        return Ok(Err("fragment_definition_unavailable"));
    };
    let (kind, level) = if is_block {
        if !vault::unique_fragment_definition(original, fragment, true) {
            return Ok(Err("fragment_definition_unavailable"));
        }
        ("paragraph", None)
    } else {
        let Some(level) = vault::unique_plain_atx_heading(original, fragment) else {
            return Ok(Err("fragment_definition_unavailable"));
        };
        ("heading", Some(level))
    };
    let prefix = if is_block {
        "vault-block"
    } else {
        "vault-heading"
    };
    let id = format!("{prefix}-{}", &digest(fragment.as_bytes())[..32]);
    let document = document::read(conn, document_id, Some(1))?;
    let projected = document["blocks"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|block| block["block_id"] == id && block["kind"] == kind);
    let Some(block) = projected else {
        return Ok(Err("fragment_target_not_projected"));
    };
    let reference = Reference::Document {
        document_id: document_id.clone(),
        version: 1,
        block_id: Some(id),
    };
    let attrs = &block["node_json"]["attrs"];
    if let Some(level) = level {
        return Ok(
            if attrs["obsidian_heading_fragment"] == fragment
                && attrs["level"] == level
                && block["text_projection"] == fragment
            {
                Ok(reference)
            } else {
                Err("fragment_target_not_projected")
            },
        );
    }
    let suffix = attrs["obsidian_block_suffix"].as_str().unwrap_or_default();
    let trimmed = suffix.trim_start_matches([' ', '\t']);
    let body = block["text_projection"].as_str().unwrap_or_default();
    if body.trim().is_empty()
        || suffix == trimmed
        || trimmed
            .strip_suffix('\n')
            .unwrap_or(trimmed)
            .trim_end_matches([' ', '\t'])
            != format!("^{fragment}")
    {
        return Ok(Err("fragment_target_not_projected"));
    }
    // Match the literal paragraph and suffix persisted by the Vault importer.
    let original = original
        .strip_prefix('\u{feff}')
        .unwrap_or(original)
        .replace("\r\n", "\n");
    let paragraph = format!("{body}{suffix}");
    if !original.match_indices(&paragraph).any(|(start, literal)| {
        (start == 0 || original[..start].ends_with("\n\n"))
            && (start + literal.len() == original.len()
                || original[start + literal.len()..].starts_with("\n\n"))
    }) {
        return Ok(Err("fragment_target_not_projected"));
    }
    Ok(Ok(reference))
}

/// A rendered section must coincide with the literal source range. A missing
/// peer heading projection, forged block body or unsupported rich content
/// cannot make an adjacent section part of this embed.
pub(crate) fn verified_heading_section(
    conn: &Connection,
    target: &Reference,
) -> Result<bool, document::Error> {
    let Reference::Document {
        document_id,
        version: 1,
        block_id: Some(block_id),
    } = target
    else {
        return Ok(false);
    };
    let note = document::read_verified(conn, document_id, Some(1))?;
    let Some(blocks) = note["editor_json"]["content"].as_array() else {
        return Ok(false);
    };
    let Some(start) = blocks
        .iter()
        .position(|b| b["attrs"]["block_id"] == *block_id)
    else {
        return Ok(false);
    };
    let heading = &blocks[start];
    let (Some(fragment), Some(level), Some(revision)) = (
        heading["attrs"]["obsidian_heading_fragment"].as_str(),
        heading["attrs"]["level"]
            .as_u64()
            .filter(|n| (1..=6).contains(n)),
        note["source_revision"].as_str(),
    ) else {
        return Ok(false);
    };
    if heading["type"] != "heading"
        || *block_id != format!("vault-heading-{}", &digest(fragment.as_bytes())[..32])
    {
        return Ok(false);
    }
    let Ok(bytes) =
        archeaxis_store_sqlite::raw_objects::read_bounded(conn, revision, RELATION_SOURCE_BYTES)
    else {
        return Ok(false);
    };
    let Some((source_level, source_section)) = std::str::from_utf8(&bytes)
        .ok()
        .and_then(|raw| vault::unique_plain_atx_section(raw, fragment))
    else {
        return Ok(false);
    };
    let following = blocks[start + 1..].iter().take_while(|b| {
        b["type"] != "heading"
            || b["attrs"]["level"]
                .as_u64()
                .is_some_and(|n| (1..=6).contains(&n) && n > level)
    });
    let Some(projected) =
        canvas_export::literal_markdown(std::iter::once(heading).chain(following))
    else {
        return Ok(false);
    };
    Ok(source_level as u64 == level
        && source_section.replace("\r\n", "\n").trim_end_matches('\n')
            == projected.replace("\r\n", "\n").trim_end_matches('\n'))
}

/// The standard fixed-block embed remains readable by older clients. Only the
/// new presentation upgrade uses this separately versioned editor attribute.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct HeadingSections {
    schema: String,
    targets: BTreeMap<String, Reference>,
}

pub(crate) fn heading_sections(
    attrs: &Value,
) -> Result<BTreeMap<String, Reference>, document::Error> {
    let Some(value) = attrs.get(HEADING_SECTIONS_ATTR) else {
        return Ok(BTreeMap::new());
    };
    let invalid = document::Error::Invalid("invalid Obsidian heading section provenance");
    let sections: HeadingSections = serde_json::from_value(value.clone()).map_err(|_| invalid)?;
    if sections.schema != HEADING_SECTIONS_SCHEMA || sections.targets.len() > 256 {
        return Err(document::Error::Invalid(
            "unsupported Obsidian heading section provenance",
        ));
    }
    for (id, target) in &sections.targets {
        if !id.strip_prefix("ingest_").is_some_and(|digest| {
            digest.len() == 64
                && digest
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        }) || !matches!(
            target,
            Reference::Document {
                version: 1,
                block_id: Some(_),
                ..
            }
        ) {
            return Err(document::Error::Invalid(
                "invalid fixed Obsidian heading section reference",
            ));
        }
        object_reference::validate_shape(target)?;
    }
    Ok(sections.targets)
}

fn set_heading_sections(
    attrs: &mut serde_json::Map<String, Value>,
    targets: BTreeMap<String, Reference>,
) {
    if targets.is_empty() {
        attrs.remove(HEADING_SECTIONS_ATTR);
    } else {
        attrs.insert(
            HEADING_SECTIONS_ATTR.into(),
            json!(HeadingSections {
                schema: HEADING_SECTIONS_SCHEMA.into(),
                targets
            }),
        );
    }
}

fn pulled_link_label(revision: &str, link: &vault::Link, block_description: &str) -> String {
    format!(
        "Original CAS {revision} · {}{}{}{}",
        if link.embed { "embed: " } else { "link: " },
        link.target,
        link.fragment
            .as_ref()
            .map(|fragment| {
                let prefix = if link.fragment_is_block { "#^" } else { "#" };
                format!("{prefix}{fragment} ({block_description})")
            })
            .unwrap_or_default(),
        link.label
            .as_ref()
            .map(|label| format!(" | {label}"))
            .unwrap_or_default()
    )
}

struct ProjectedVaultRelation {
    value: Value,
    original_fragment_label: Option<String>,
    heading_section: Option<Reference>,
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
enum VaultMemberKey {
    Original(i64),
    Late(String),
}

impl VaultMemberKey {
    fn ordinal(&self) -> Option<i64> {
        match self {
            Self::Original(ordinal) => Some(*ordinal),
            Self::Late(_) => None,
        }
    }

    fn relation_id(&self, batch: &str, source: &str, revision: &str, index: usize) -> String {
        match self {
            Self::Original(ordinal) => {
                markdown_relation_id(batch, *ordinal, source, revision, index)
            }
            Self::Late(document_id) => format!(
                "ingest_{}",
                digest(
                    format!("{batch}|late-document|{document_id}|{source}|{revision}|{index}")
                        .as_bytes()
                )
            ),
        }
    }
}

struct VaultIndex<'a> {
    conn: &'a Connection,
    batch: &'a str,
    owner: &'a VaultMemberKey,
    path: &'a str,
    paths: BTreeMap<VaultMemberKey, String>,
    late: BTreeMap<String, VaultLateNote>,
    targets: BTreeMap<VaultMemberKey, Result<Reference, &'static str>>,
    fragments: BTreeMap<(VaultMemberKey, String, bool), Result<Reference, &'static str>>,
}

impl<'a> VaultIndex<'a> {
    fn new(
        conn: &'a Connection,
        batch: &'a str,
        owner: &'a VaultMemberKey,
        path: &'a str,
        paths: BTreeMap<i64, String>,
        late: BTreeMap<String, VaultLateNote>,
    ) -> Self {
        let paths = paths
            .into_iter()
            .map(|(key, path)| (VaultMemberKey::Original(key), path))
            .chain(
                late.iter()
                    .map(|(id, note)| (VaultMemberKey::Late(id.clone()), note.path.clone())),
            )
            .collect();
        Self {
            conn,
            batch,
            owner,
            path,
            paths,
            late,
            targets: BTreeMap::new(),
            fragments: BTreeMap::new(),
        }
    }

    fn project(
        &mut self,
        source: &str,
        revision: &str,
        bytes: &[u8],
        visible: Option<&BTreeSet<i64>>,
    ) -> Result<(Vec<ProjectedVaultRelation>, Vec<Value>, &'static str), Error> {
        self.project_missing(source, revision, bytes, visible, None)
    }

    fn project_missing(
        &mut self,
        source: &str,
        revision: &str,
        bytes: &[u8],
        visible: Option<&BTreeSet<i64>>,
        earlier_paths: Option<&BTreeMap<VaultMemberKey, String>>,
    ) -> Result<(Vec<ProjectedVaultRelation>, Vec<Value>, &'static str), Error> {
        let text = std::str::from_utf8(bytes)
            .map_err(|_| Error::Invalid("pull Markdown must be UTF-8"))?;
        if bytes.len() > RELATION_SOURCE_BYTES {
            return Ok((vec![], vec![], "source_above_relation_byte_budget"));
        }
        let links = vault::links_with_external(text);
        if links.len() > 256 {
            return Ok((vec![], vec![], "source_above_relation_count_budget"));
        }
        let mut reports = Vec::new();
        let mut relations = Vec::new();
        for (index, link) in links.iter().enumerate() {
            if link.syntax != "wiki" {
                continue;
            }
            if earlier_paths
                .is_some_and(|paths| resolve(link, self.path, paths) != Err("missing_target"))
            {
                continue;
            }
            let mut report = json!({"ordinal":index,"target":link.target,"label":link.label,"syntax":link.syntax,
                "embed":link.embed,"fragment":link.fragment,"fragment_is_block":link.fragment_is_block,"status":"unresolved",
                "reason":null,"relation_id":null,"target_ordinal":null});
            if link.target.len() > 1024
                || link.label.as_ref().is_some_and(|v| v.len() > 1024)
                || link.fragment.as_ref().is_some_and(|v| v.len() > 1024)
            {
                report["target"] = Value::Null;
                report["label"] = Value::Null;
                report["fragment"] = Value::Null;
                report["reason"] = json!("link_fields_exceed_relation_budget");
                reports.push(report);
                continue;
            }
            let heading_section = link.fragment.is_some() && !link.fragment_is_block && link.embed;
            let result = match resolve(link, self.path, &self.paths) {
                Ok(member)
                    if member
                        .ordinal()
                        .is_none_or(|value| visible.is_none_or(|rows| rows.contains(&value))) =>
                {
                    report["target_ordinal"] = json!(member.ordinal());
                    if let std::collections::btree_map::Entry::Vacant(entry) =
                        self.targets.entry(member.clone())
                    {
                        let target = match &member {
                            VaultMemberKey::Original(ordinal) => {
                                fixed_vault_target(self.conn, self.batch, *ordinal)?
                            }
                            VaultMemberKey::Late(id) => Ok(Reference::Document {
                                document_id: id.clone(),
                                version: 1,
                                block_id: None,
                            }),
                        };
                        entry.insert(target);
                    }
                    match (&self.targets[&member], &link.fragment) {
                        (Ok(target), Some(fragment)) => {
                            let key = (member.clone(), fragment.clone(), link.fragment_is_block);
                            if let std::collections::btree_map::Entry::Vacant(entry) =
                                self.fragments.entry(key.clone())
                            {
                                entry.insert(fixed_vault_fragment(
                                    self.conn,
                                    self.batch,
                                    &member,
                                    &self.late,
                                    target,
                                    fragment,
                                    link.fragment_is_block,
                                )?);
                            }
                            self.fragments[&key].as_ref().map_err(|reason| *reason)
                        }
                        (target, None) => target.as_ref().map_err(|reason| *reason),
                        (Err(reason), Some(_)) => Err(*reason),
                    }
                }
                Ok(_) => Err("target_not_connected"),
                Err(reason) => Err(reason),
            };
            match result {
                Ok(target) => {
                    if heading_section && !verified_heading_section(self.conn, target)? {
                        report["reason"] = json!("fragment_resolution_not_supported");
                        reports.push(report);
                        continue;
                    }
                    let id = self.owner.relation_id(self.batch, source, revision, index);
                    let description = if link.fragment_is_block {
                        "fixed Obsidian block"
                    } else if heading_section {
                        "fixed Obsidian heading section"
                    } else {
                        "fixed Obsidian heading"
                    };
                    let label = pulled_link_label(revision, link, description);
                    if label.len() > 1024 {
                        report["reason"] = json!("link_fields_exceed_relation_budget");
                        reports.push(report);
                        continue;
                    }
                    let mut relation =
                        json!({"id":id,"kind":"related","label":label,"target":target});
                    if link.embed {
                        relation["presentation"] = json!("embed");
                        report["reason"] = json!("embed_presentation_requested");
                    }
                    report["status"] = json!("resolved_reference");
                    report["relation_id"] = json!(id);
                    relations.push(ProjectedVaultRelation {
                        value: relation,
                        heading_section: heading_section.then(|| target.clone()),
                        original_fragment_label: link
                            .fragment_is_block
                            .then(|| pulled_link_label(revision, link, "human-selected block")),
                    });
                }
                Err(reason) => report["reason"] = json!(reason),
            }
            reports.push(report);
        }
        Ok((relations, reports, "projected"))
    }
}

fn matching_generated_relation(stored: &Value, generated: &Value) -> bool {
    if stored == generated {
        return true;
    }
    if generated["presentation"] != "embed" {
        return false;
    }
    let mut legacy = generated.clone();
    legacy.as_object_mut().unwrap().remove("presentation");
    legacy["label"] = json!(generated["label"].as_str().unwrap().replacen(
        "embed: ",
        "embed reference (not rendered): ",
        1
    ));
    stored == &legacy
}

fn original_generated_relation(stored: &Value, generated: &ProjectedVaultRelation) -> bool {
    matching_generated_relation(stored, &generated.value)
        || generated
            .original_fragment_label
            .as_ref()
            .is_some_and(|label| {
                let mut original = generated.value.clone();
                original["label"] = json!(label);
                matching_generated_relation(stored, &original)
            })
}

fn refreshed_vault_relations(
    attrs: &Value,
    owner: &VaultMemberKey,
    batch: &str,
) -> Result<Vec<RefreshedVaultRelation>, Error> {
    let Some(value) = attrs.get(VAULT_REFRESHED_RELATIONS_ATTR) else {
        return Ok(Vec::new());
    };
    let bindings: Vec<RefreshedVaultRelation> = serde_json::from_value(value.clone())
        .map_err(|_| Error::Invalid("saved Vault refreshed relations are invalid"))?;
    if bindings.len() > 256
        || bindings.iter().any(|row| {
            row.ordinal >= 256
                || row.relation["id"]
                    != owner.relation_id(batch, &row.source_id, &row.source_revision, row.ordinal)
        })
    {
        return Err(Error::Invalid(
            "saved Vault refreshed relation identities are invalid",
        ));
    }
    Ok(bindings)
}

struct VaultPullProjection {
    editor: Option<Value>,
    reports: Vec<Value>,
    status: &'static str,
    added: usize,
    removed: usize,
}

fn refresh_vault_links(
    mut index: VaultIndex<'_>,
    current: &Value,
    input: &Apply,
    pull: &VaultPull,
    bytes: &[u8],
    refresh: &VaultMissingLinkRefresh,
) -> Result<VaultPullProjection, Error> {
    let mut editor = current["editor_json"].clone();
    let attrs = &editor["attrs"];
    let synchronized = &attrs["obsidian_sync_source"];
    let original_source = synchronized["source_id"]
        .as_str()
        .unwrap_or(&input.source_id);
    let original_revision = synchronized["sha256"]
        .as_str()
        .unwrap_or(&input.source_revision);
    if editor["content"] != pull.editor_json["content"]
        || refresh.discover != refresh.links.is_empty()
        || refresh.links.len() > 256
        || refresh
            .links
            .iter()
            .any(|(index, target)| *index >= 256 || target.len() > 1024)
        || refresh.added_documents.is_empty()
        || refresh
            .added_documents
            .iter()
            .any(|id| !index.late.contains_key(id))
    {
        return Err(Error::Invalid(
            "Vault link refresh does not match its unchanged source or new targets",
        ));
    }
    let (source, revision) = if original_revision == pull.source_revision {
        (original_source, original_revision)
    } else {
        // An AAOS-authored revision may be written to the Vault without
        // updating the last pull's source pin. Its current editor must itself
        // prove that the observed CAS bytes encode the same body.
        let rendered = editor["content"]
            .as_array()
            .and_then(|blocks| vault::authored_markdown(blocks));
        let Some(rendered) = rendered else {
            return Ok(VaultPullProjection {
                editor: None,
                reports: Vec::new(),
                status: "authored_markdown_unverified",
                added: 0,
                removed: 0,
            });
        };
        let raw = std::str::from_utf8(bytes)
            .map_err(|_| Error::Invalid("pull Markdown must be UTF-8"))?;
        let normalize = |text: &str| {
            text.strip_prefix('\u{feff}')
                .unwrap_or(text)
                .replace("\r\n", "\n")
        };
        if normalize(&rendered) != normalize(raw) {
            return Err(Error::Invalid(
                "Vault link refresh does not match its unchanged Markdown body",
            ));
        }
        (pull.source_id.as_str(), pull.source_revision.as_str())
    };
    let earlier_paths = refresh.discover.then(|| index.paths.iter()
        .filter(|(member, _)| !matches!(member, VaultMemberKey::Late(id) if refresh.added_documents.contains(id)))
        .map(|(member, path)| (member.clone(), path.clone())).collect());
    let (projected, mut reports, status) = index.project_missing(
        source,
        revision,
        bytes,
        Some(&pull.visible_ordinals),
        earlier_paths.as_ref(),
    )?;
    if !refresh.discover {
        reports.retain(|row| {
            row["ordinal"].as_u64().is_some_and(|ordinal| {
                refresh
                    .links
                    .get(&(ordinal as usize))
                    .is_some_and(|target| row["target"] == *target)
            })
        });
    }
    let mut relations = attrs["archeaxis_relations"]["relations"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut owned = refreshed_vault_relations(attrs, index.owner, index.batch)?;
    owned.retain(|entry| relations.contains(&entry.relation));
    let mut sections = heading_sections(attrs)?;
    let mut added = 0;
    for report in &mut reports {
        let Some(ProjectedVaultRelation {
            value,
            heading_section,
            ..
        }) = projected
            .iter()
            .find(|row| row.value["id"] == report["relation_id"])
        else {
            continue;
        };
        let target = value["target"]["document_id"].as_str();
        let reason = if !report["target_ordinal"].is_null()
            || !target.is_some_and(|id| refresh.added_documents.contains(id))
        {
            Some("target_not_newly_connected")
        } else if relations.contains(value) {
            continue; // A previous refresh may have committed before its receipt arrived.
        } else if relations.len() == 256 {
            Some("combined_relation_budget_exceeded")
        } else if relations
            .iter()
            .any(|existing| existing["id"] == value["id"])
        {
            Some("relation_identity_conflict")
        } else {
            None
        };
        if let Some(reason) = reason {
            report["status"] = json!("unresolved");
            report["reason"] = json!(reason);
            report["relation_id"] = Value::Null;
            continue;
        }
        if let Some(target) = heading_section {
            sections.insert(value["id"].as_str().unwrap().to_owned(), target.clone());
        }
        relations.push(value.clone());
        owned.push(RefreshedVaultRelation {
            ordinal: report["ordinal"].as_u64().unwrap() as usize,
            source_id: source.to_owned(),
            source_revision: revision.to_owned(),
            relation: value.clone(),
        });
        added += 1;
    }
    if added > 0 {
        editor["attrs"]["archeaxis_relations"] =
            json!({"schema":"archeaxis.relations/v1","relations":relations});
        set_heading_sections(editor["attrs"].as_object_mut().unwrap(), sections);
        editor["attrs"][VAULT_REFRESHED_RELATIONS_ATTR] = json!(owned);
    }
    Ok(VaultPullProjection {
        editor: (added > 0).then_some(editor),
        reports,
        status,
        added,
        removed: 0,
    })
}

fn finish_vault_pull(
    tx: &rusqlite::Transaction<'_>,
    batch: &str,
    owner: &VaultMemberKey,
    input: &Apply,
    pull: &VaultPull,
    path: &str,
    projection: VaultPullProjection,
) -> Result<Value, Error> {
    if let Some(editor) = projection.editor {
        document::save_tx(
            tx,
            &input.document_id,
            input.expected_version,
            editor,
            Some(pull.revision_basis.clone()),
        )?;
    }
    let saved = document::read(tx, &input.document_id, None)?;
    if let Some(member_ordinal) = owner.ordinal() {
        if saved["version"] != input.expected_version {
            let previous =
                document::read_verified(tx, &input.document_id, Some(input.expected_version))?;
            crate::relation_provenance::imported(
                tx,
                &previous,
                &saved,
                crate::relation_provenance::VerifiedImport {
                    batch_id: batch,
                    member_ordinal,
                    source_id: &pull.source_id,
                    source_sha256: &pull.source_revision,
                },
                &projection.reports,
            )?;
        }
    }
    Ok(
        json!({"schema":"archeaxis.ingest-relations/v1","workspace_id":input.workspace_id,"restore_epoch":input.restore_epoch,
        "batch_id":batch,"ordinal":owner.ordinal(),"input_kind":"immutable_vault_pull_markdown","source_id":pull.source_id,
        "source_revision":pull.source_revision,"relative_path":path,"document":saved,"added_relations":projection.added,
        "removed_relations":projection.removed,"updated_relations":0,"projection_status":projection.status,"links":projection.reports,
        "loss":["only_same_batch_connected_wikilinks_and_verified_named_blocks_or_plain_atx_heading_sections","unverified_heading_sections_are_unresolved","no_worker_conversion_or_knowledge_admission"]}),
    )
}

fn save_vault_pull(
    tx: &rusqlite::Transaction<'_>,
    batch: &str,
    owner: VaultMemberKey,
    member: &batches::StoredMember,
    original: &[u8],
    current: &Value,
    input: &Apply,
    pull: &VaultPull,
) -> Result<Value, Error> {
    if !batch.starts_with("vault-")
        || !note(&member.path)
        || !input.targets.is_empty()
        || !input.fragment_bindings.is_empty()
        || owner
            .ordinal()
            .is_some_and(|ordinal| !pull.visible_ordinals.contains(&ordinal))
    {
        return Err(Error::Invalid("invalid connected Vault Markdown pull"));
    }
    let old_attrs = &current["editor_json"]["attrs"];
    let new_attrs = &pull.editor_json["attrs"];
    let pin = json!({"source_id":pull.source_id,"sha256":pull.source_revision});
    if old_attrs["obsidian_batch"] != batch
        || old_attrs["obsidian_path"] != member.path
        || new_attrs["obsidian_batch"] != old_attrs["obsidian_batch"]
        || new_attrs["obsidian_path"] != old_attrs["obsidian_path"]
        || new_attrs["obsidian_sync_source"] != pin
        || pull.revision_basis["reference_version"] != input.expected_version
        || pull.revision_basis["position"]["source_id"] != pin["source_id"]
        || pull.revision_basis["position"]["sha256"] != pin["sha256"]
    {
        return Err(Error::Invalid(
            "pull editor and Vault manifest binding differ",
        ));
    }
    let paths = batch_paths(tx, batch)?;
    let current_paths = effective_vault_paths(
        tx,
        batch,
        &paths,
        &pull.visible_ordinals,
        &pull.moved_members,
    )?;
    let current_late = late_vault_notes(
        tx,
        batch,
        &paths,
        &current_paths,
        &pull.late_notes,
        &pull.moved_late_notes,
    )?;
    let current_path = vault_path(&owner, &current_paths, &current_late)?.to_owned();
    if pull.revision_basis["position"]["vault_path"] != current_path {
        return Err(Error::Invalid(
            "pull path differs from its verified connected Vault path",
        ));
    }
    let bytes = pull_source_bytes(
        tx,
        batch,
        &current_path,
        &pull.source_id,
        &pull.source_revision,
    )?;
    if let Some(refresh) = &pull.refresh_missing_links {
        let index = VaultIndex::new(
            tx,
            batch,
            &owner,
            &current_path,
            current_paths,
            current_late,
        );
        let projection = refresh_vault_links(index, current, input, pull, &bytes, refresh)?;
        return finish_vault_pull(tx, batch, &owner, input, pull, &current_path, projection);
    }
    let mut index = VaultIndex::new(
        tx,
        batch,
        &owner,
        &member.path,
        paths.clone(),
        BTreeMap::new(),
    );
    let (mut owned, _, _) =
        index.project(&input.source_id, &input.source_revision, original, None)?;
    let previous_paths = old_attrs
        .get(VAULT_PATH_PROJECTION_ATTR)
        .map(|value| serde_json::from_value::<VaultPathProjection>(value.clone()))
        .transpose()
        .map_err(|_| Error::Invalid("saved Vault path projection is invalid"))?;
    let previous_late = old_attrs
        .get(VAULT_LATE_PROJECTION_ATTR)
        .map(|value| serde_json::from_value::<VaultLateProjection>(value.clone()))
        .transpose()
        .map_err(|_| Error::Invalid("saved Vault late note projection is invalid"))?;
    let previous_late_moves = old_attrs
        .get(VAULT_LATE_MOVE_PROJECTION_ATTR)
        .map(|value| serde_json::from_value::<VaultLateMoveProjection>(value.clone()))
        .transpose()
        .map_err(|_| Error::Invalid("saved Vault late move projection is invalid"))?;
    let snapshots = previous_late.iter().map(|saved| (saved, &[][..])).chain(
        previous_late_moves
            .iter()
            .map(|saved| (&saved.projection, saved.moved_late_notes.as_slice())),
    );
    for (previous, moves) in snapshots.clone() {
        if previous.schema != VAULT_LATE_PROJECTION_SCHEMA || previous.late_notes.is_empty() {
            return Err(Error::Invalid("invalid saved Vault late note projection"));
        }
        let earlier = effective_vault_paths(
            tx,
            batch,
            &paths,
            &previous.visible_ordinals,
            &previous.moved_members,
        )?;
        let late = late_vault_notes(tx, batch, &paths, &earlier, &previous.late_notes, moves)?;
        let previous_path = vault_path(&owner, &earlier, &late)?.to_owned();
        let previous_bytes = pull_source_bytes(
            tx,
            batch,
            &previous_path,
            &previous.source_id,
            &previous.source_revision,
        )?;
        let mut previous_index = VaultIndex::new(tx, batch, &owner, &previous_path, earlier, late);
        owned.extend(
            previous_index
                .project(
                    &previous.source_id,
                    &previous.source_revision,
                    &previous_bytes,
                    None,
                )?
                .0,
        );
    }
    if let (Some(source), Some(revision)) = (
        old_attrs["obsidian_sync_source"]["source_id"].as_str(),
        old_attrs["obsidian_sync_source"]["sha256"].as_str(),
    ) {
        // An older adapter may have updated the synchronized source while
        // preserving the opaque late projection. Rebuild both ownership sets.
        let also_prior = owner.ordinal().is_some()
            && snapshots
                .clone()
                .all(|(saved, _)| saved.source_id != source || saved.source_revision != revision);
        if let Some(previous) = previous_paths.filter(|_| also_prior) {
            if previous.schema != VAULT_PATH_PROJECTION_SCHEMA
                || previous.source_id != source
                || previous.source_revision != revision
                || previous.moved_members.is_empty()
                || owner
                    .ordinal()
                    .is_some_and(|ordinal| !previous.visible_ordinals.contains(&ordinal))
            {
                return Err(Error::Invalid(
                    "saved Vault path projection differs from its source",
                ));
            }
            let previous_namespace = effective_vault_paths(
                tx,
                batch,
                &paths,
                &previous.visible_ordinals,
                &previous.moved_members,
            )?;
            let previous_path =
                vault_path(&owner, &previous_namespace, &BTreeMap::new())?.to_owned();
            let previous_bytes = pull_source_bytes(tx, batch, &previous_path, source, revision)?;
            let mut previous_index = VaultIndex::new(
                tx,
                batch,
                &owner,
                &previous_path,
                previous_namespace,
                BTreeMap::new(),
            );
            owned.extend(
                previous_index
                    .project(
                        source,
                        revision,
                        &previous_bytes,
                        Some(&previous.visible_ordinals),
                    )?
                    .0,
            );
        } else if also_prior && source != input.source_id {
            object_reference::validate(
                tx,
                &Reference::Source {
                    source_id: source.into(),
                    sha256: revision.into(),
                },
            )?;
            let previous =
                archeaxis_store_sqlite::raw_objects::read_bounded(tx, revision, PULL_SOURCE_BYTES)?;
            owned.extend(index.project(source, revision, &previous, None)?.0);
        }
    } else if previous_paths.is_some() || snapshots.count() != 0 {
        return Err(Error::Invalid(
            "saved Vault path projection lacks its source",
        ));
    }
    let mut index = VaultIndex::new(
        tx,
        batch,
        &owner,
        &current_path,
        current_paths,
        current_late,
    );
    let (projected, mut reports, projection_status) = index.project(
        &pull.source_id,
        &pull.source_revision,
        &bytes,
        Some(&pull.visible_ordinals),
    )?;
    let mut relations = old_attrs["archeaxis_relations"]["relations"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut sections = heading_sections(old_attrs)?;
    let refreshed = refreshed_vault_relations(old_attrs, &owner, batch)?;
    let mut removed = 0;
    relations.retain(|stored| {
        let superseded = owned
            .iter()
            .any(|generated| original_generated_relation(stored, generated))
            || refreshed
                .iter()
                .any(|entry| matching_generated_relation(stored, &entry.relation));
        removed += usize::from(superseded);
        !superseded
    });
    let source_relation_id = format!(
        "obsidian_sync_{}",
        &digest(input.document_id.as_bytes())[..32]
    );
    relations.retain(|stored| stored["id"] != source_relation_id);
    sections.retain(|id, target| {
        relations.iter().any(|stored| {
            stored["id"] == *id
                && stored["presentation"] == "embed"
                && stored["target"] == json!(target)
        })
    });
    if relations.len() < 256 {
        relations.push(json!({"id":source_relation_id,"kind":"related","label":format!("Obsidian Vault · {current_path}"),
            "target":{"kind":"source","source_id":pull.source_id,"sha256":pull.source_revision}}));
    }
    let mut added = 0;
    for ProjectedVaultRelation {
        value: relation,
        heading_section,
        ..
    } in projected
    {
        let reason = if relations.len() == 256 {
            Some("combined_relation_budget_exceeded")
        } else if relations
            .iter()
            .any(|stored| stored["id"] == relation["id"])
        {
            Some("relation_identity_conflict")
        } else {
            None
        };
        if let Some(reason) = reason {
            if let Some(report) = reports
                .iter_mut()
                .find(|report| report["relation_id"] == relation["id"])
            {
                report["status"] = json!("unresolved");
                report["reason"] = json!(reason);
                report["relation_id"] = Value::Null;
            }
            continue;
        }
        if let Some(target) = heading_section {
            sections.insert(relation["id"].as_str().unwrap().to_owned(), target);
        }
        relations.push(relation);
        added += 1;
    }
    let mut editor = pull.editor_json.clone();
    editor["attrs"]
        .as_object_mut()
        .unwrap()
        .remove(VAULT_REFRESHED_RELATIONS_ATTR);
    editor["attrs"]["archeaxis_relations"] =
        json!({"schema":"archeaxis.relations/v1","relations":relations});
    set_heading_sections(editor["attrs"].as_object_mut().unwrap(), sections);
    let attrs = editor["attrs"].as_object_mut().unwrap();
    attrs.remove(VAULT_LATE_PROJECTION_ATTR);
    attrs.remove(VAULT_LATE_MOVE_PROJECTION_ATTR);
    if !pull.late_notes.is_empty() {
        let projection = VaultLateProjection {
            schema: VAULT_LATE_PROJECTION_SCHEMA.into(),
            source_id: pull.source_id.clone(),
            source_revision: pull.source_revision.clone(),
            visible_ordinals: pull.visible_ordinals.clone(),
            moved_members: pull.moved_members.clone(),
            late_notes: pull.late_notes.clone(),
        };
        if pull.moved_late_notes.is_empty() {
            attrs.insert(VAULT_LATE_PROJECTION_ATTR.into(), json!(projection));
        } else {
            attrs.insert(
                VAULT_LATE_MOVE_PROJECTION_ATTR.into(),
                json!(VaultLateMoveProjection {
                    projection,
                    moved_late_notes: pull.moved_late_notes.clone(),
                }),
            );
        }
    }
    if pull.moved_members.is_empty() {
        editor["attrs"]
            .as_object_mut()
            .unwrap()
            .remove(VAULT_PATH_PROJECTION_ATTR);
    } else {
        editor["attrs"][VAULT_PATH_PROJECTION_ATTR] = json!(VaultPathProjection {
            schema: VAULT_PATH_PROJECTION_SCHEMA.into(),
            source_id: pull.source_id.clone(),
            source_revision: pull.source_revision.clone(),
            visible_ordinals: pull.visible_ordinals.clone(),
            moved_members: pull.moved_members.clone(),
        });
    }
    finish_vault_pull(
        tx,
        batch,
        &owner,
        input,
        pull,
        &current_path,
        VaultPullProjection {
            editor: Some(editor),
            reports,
            status: projection_status,
            added,
            removed,
        },
    )
}

pub fn apply_late(
    conn: &mut Connection,
    batch: &str,
    document_id: &str,
    input: Apply,
) -> Result<Value, Error> {
    let (Some(pull), true) = (&input.vault_pull, document_id == input.document_id) else {
        return Err(Error::Invalid(
            "connected Vault late owner does not match the selected document",
        ));
    };
    if input.expected_version < 1
        || !batch.starts_with("vault-")
        || pull.late_notes.len() > MAX_LATE_NOTES
    {
        return Err(Error::Invalid("invalid connected Vault late owner binding"));
    }
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    batches::guard(&tx, &input.workspace_id, &input.restore_epoch).map_err(batch_error)?;
    if batches::read(&tx, batch, None, 1).map_err(batch_error)?["complete"] != true {
        return Err(Error::ScopeConflict);
    }
    let late = pull
        .late_notes
        .iter()
        .find(|note| note.document_id == document_id)
        .ok_or(Error::Invalid("connected Vault late owner is not visible"))?;
    if late.source_id != input.source_id || late.source_revision != input.source_revision {
        return Err(Error::Invalid(
            "connected Vault late owner original binding changed",
        ));
    }
    let original = pull_source_bytes(
        &tx,
        batch,
        &late.path,
        &late.source_id,
        &late.source_revision,
    )?;
    let member = batches::StoredMember {
        path: late.path.clone(),
        byte_length: original.len() as i64,
        source_id: Some(input.source_id.clone()),
        revision: Some(input.source_revision.clone()),
        job_id: None,
    };
    let current = document::read(&tx, document_id, None)?;
    if current["version"] != input.expected_version {
        return Err(Error::Conflict(current["version"].as_i64().unwrap()));
    }
    bound_document(
        &tx,
        &DocumentBinding {
            document_id: document_id.to_owned(),
            version: input.expected_version,
            content_sha256: input.content_sha256.clone(),
        },
        &input.source_id,
        &input.source_revision,
    )?;
    let receipt = save_vault_pull(
        &tx,
        batch,
        VaultMemberKey::Late(document_id.to_owned()),
        &member,
        &original,
        &current,
        &input,
        pull,
    )?;
    tx.commit()?;
    Ok(receipt)
}

pub fn apply(
    conn: &mut Connection,
    batch: &str,
    ordinal: i64,
    input: Apply,
) -> Result<Value, Error> {
    if input.targets.len() > 200
        || input.fragment_bindings.len() > 256
        || input.expected_version < 1
    {
        return Err(Error::Invalid("invalid relation binding budget or version"));
    }
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    batches::guard(&tx, &input.workspace_id, &input.restore_epoch).map_err(batch_error)?;
    let mut total = 0;
    let (member, bytes) = bound_member(
        &tx,
        batch,
        ordinal,
        &input.source_id,
        &input.source_revision,
        &mut total,
        true,
    )?;
    let canvas = member.path.to_ascii_lowercase().ends_with(".canvas");
    if (!note(&member.path) && !canvas)
        || (input.vault_pull.is_none() && member.byte_length as usize > RELATION_SOURCE_BYTES)
    {
        return Err(Error::Invalid(
            "bounded original Markdown or Canvas member required",
        ));
    }
    let current = document::read(&tx, &input.document_id, None)?;
    if current["version"] != input.expected_version {
        return Err(Error::Conflict(current["version"].as_i64().unwrap()));
    }
    bound_document(
        &tx,
        &DocumentBinding {
            document_id: input.document_id.clone(),
            version: input.expected_version,
            content_sha256: input.content_sha256.clone(),
        },
        &input.source_id,
        &input.source_revision,
    )?;
    if let Some(pull) = &input.vault_pull {
        let receipt = save_vault_pull(
            &tx,
            batch,
            VaultMemberKey::Original(ordinal),
            &member,
            &bytes,
            &current,
            &input,
            pull,
        )?;
        tx.commit()?;
        return Ok(receipt);
    }
    let links: Vec<(vault::Link, Option<CanvasResourceNode>)> = if canvas {
        let original =
            serde_json::from_slice(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&bytes))
                .map_err(|_| Error::Invalid("original Canvas must be JSON"))?;
        let canvas = canvas_export::rebuild(original, &current["editor_json"])?;
        let nodes = canvas["nodes"].as_array().unwrap();
        // Keep existing file-node ordinals stable for explicit fragment mappings.
        let files = nodes.iter().filter(|node| node["type"] == "file");
        let background_budget = 256usize.saturating_sub(files.clone().count());
        files
            .chain(
                nodes
                    .iter()
                    .filter(|node| {
                        node["type"] == "group"
                            && node["background"]
                                .as_str()
                                .is_some_and(canvas_export::canvas_background_path)
                    })
                    .take(background_budget),
            )
            .map(|node| {
                // rebuild validated resource paths as strings, and every node ID.
                let background = node["type"] == "group";
                let id = node["id"].as_str().unwrap();
                if id.len() > 1024 {
                    return Err(Error::Invalid("Canvas node ID exceeds receipt budget"));
                }
                let target = node[if background { "background" } else { "file" }]
                    .as_str()
                    .unwrap();
                let subpath = (!background).then(|| node["subpath"].as_str()).flatten();
                if subpath.is_some_and(|value| value.len() > 1024) {
                    return Err(Error::Invalid("Canvas subpath exceeds receipt budget"));
                }
                let fragment = if note(target) {
                    subpath.and_then(canvas_fragment)
                } else {
                    None
                };
                Ok((
                    vault::Link {
                        embed: false,
                        target: target.to_owned(),
                        label: None,
                        fragment: fragment.map(|(text, _)| text.to_owned()),
                        fragment_is_block: fragment.is_some_and(|(_, is_block)| is_block),
                        syntax: "canvas_file",
                    },
                    Some(CanvasResourceNode {
                        id: id.to_owned(),
                        has_subpath: subpath.is_some(),
                        background,
                    }),
                ))
            })
            .collect::<Result<_, Error>>()?
    } else {
        let markdown = std::str::from_utf8(&bytes)
            .map_err(|_| Error::Invalid("original Markdown must be UTF-8"))?;
        vault::links_with_external(markdown)
            .into_iter()
            .map(|link| (link, None))
            .collect()
    };
    let mut targets = BTreeMap::new();
    for target in &input.targets {
        if targets.contains_key(&target.ordinal) {
            return Err(Error::Invalid("duplicate target ordinal"));
        }
        let (m, raw) = bound_member(
            &tx,
            batch,
            target.ordinal,
            &target.source_id,
            &target.source_revision,
            &mut total,
            false,
        )?;
        if let Some(binding) = &target.document {
            bound_document(&tx, binding, &target.source_id, &target.source_revision)?;
        }
        let supported_background = canvas && canvas_export::supported_canvas_background(&raw);
        targets.insert(target.ordinal, (target, m, supported_background));
    }
    let paths = batch_paths(&tx, batch)?;
    if links.len() > 256 {
        return Err(Error::Invalid(
            "original link count exceeds relation budget",
        ));
    }
    // Validate every explicit mapping before appending any relation. The source
    // syntax and target definition remain original-CAS facts; the selected
    // canonical block is a human mapping, not an automatic fidelity claim.
    let mut fragments = BTreeMap::new();
    for binding in &input.fragment_bindings {
        let (link, _) = links
            .get(binding.link_ordinal)
            .ok_or(Error::Invalid("fragment link ordinal is absent"))?;
        if binding.fragment.is_empty()
            || binding.fragment.len() > 1024
            || link.fragment.as_deref() != Some(binding.fragment.as_str())
            || link.fragment_is_block != binding.fragment_is_block
            || fragments.contains_key(&binding.link_ordinal)
        {
            return Err(Error::Invalid(
                "fragment mapping differs from original link or is duplicated",
            ));
        }
        let resolved = resolve(link, &member.path, &paths).map_err(Error::Invalid)?;
        if resolved != binding.target_ordinal {
            return Err(Error::Invalid(
                "fragment mapping target differs from original link",
            ));
        }
        let (target, target_member, _) = targets
            .get(&resolved)
            .ok_or(Error::Invalid("fragment target binding required"))?;
        if !note(&target_member.path) || target_member.byte_length > 256 * 1024 {
            return Err(Error::Invalid(
                "fragment target requires bounded original Markdown",
            ));
        }
        let document = target
            .document
            .as_ref()
            .ok_or(Error::Invalid("fragment target document binding required"))?;
        let original = archeaxis_store_sqlite::raw_objects::read_bounded(
            &tx,
            &target.source_revision,
            256 * 1024,
        )?;
        let original = std::str::from_utf8(&original)
            .map_err(|_| Error::Invalid("fragment target must be UTF-8"))?;
        if !vault::unique_fragment_definition(
            original,
            &binding.fragment,
            binding.fragment_is_block,
        ) {
            return Err(Error::Invalid(
                "fragment definition is missing, ambiguous or unsupported in original Markdown",
            ));
        }
        let reference = Reference::Document {
            document_id: document.document_id.clone(),
            version: document.version,
            block_id: Some(binding.block_id.clone()),
        };
        object_reference::validate(&tx, &reference)?;
        fragments.insert(binding.link_ordinal, reference);
    }
    let mut editor = current["editor_json"].clone();
    research::validate_editor(&tx, &editor)?;
    let mut relations = editor["attrs"]["archeaxis_relations"]["relations"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut sections = heading_sections(&editor["attrs"])?;
    sections.retain(|id, target| {
        relations.iter().any(|stored| {
            stored["id"] == *id
                && stored["presentation"] == "embed"
                && stored["target"] == json!(target)
        })
    });
    let mut reports = Vec::new();
    let mut added = 0;
    let mut updated = 0;
    let mut seen_ids = BTreeSet::new();
    let vault_note = batch.starts_with("vault-")
        && editor["attrs"]["obsidian_batch"] == batch
        && editor["attrs"]["obsidian_path"].as_str() == Some(&member.path);
    for (index, (link, canvas_node)) in links.iter().enumerate() {
        if link.target.len() > 1024
            || link.label.as_ref().is_some_and(|v| v.len() > 1024)
            || link.fragment.as_ref().is_some_and(|v| v.len() > 1024)
        {
            return Err(Error::Invalid(
                "parsed link exceeds bounded response fields",
            ));
        }
        let mut report = json!({"ordinal":index,"target":link.target,"label":link.label,"syntax":link.syntax,"embed":link.embed,"fragment":link.fragment,"fragment_is_block":link.fragment_is_block,"status":"unresolved","reason":null,"relation_id":null,"target_ordinal":null});
        if let Some(node) = canvas_node {
            report["canvas_node_id"] = json!(node.id);
        }
        let target_ordinal = match resolve(link, &member.path, &paths) {
            Ok(id) => id,
            Err(reason) => {
                report["reason"] = json!(reason);
                reports.push(report);
                continue;
            }
        };
        report["target_ordinal"] = json!(target_ordinal);
        let background = canvas_node.as_ref().is_some_and(|node| node.background);
        let has_fragment =
            link.fragment.is_some() || canvas_node.as_ref().is_some_and(|node| node.has_subpath);
        let automatic_heading = vault_note
            && !canvas
            && link.syntax == "wiki"
            && link.fragment.is_some()
            && !link.fragment_is_block
            && !fragments.contains_key(&index);
        if has_fragment && !automatic_heading && !fragments.contains_key(&index) {
            report["reason"] = json!("fragment_resolution_not_supported");
            reports.push(report);
            continue;
        }
        let Some((target, target_member, supported_background)) = targets.get(&target_ordinal)
        else {
            report["reason"] = json!("target_binding_required");
            reports.push(report);
            continue;
        };
        if background && !supported_background {
            report["reason"] = json!("unsafe_or_unsupported_target");
            reports.push(report);
            continue;
        }
        let heading_section = automatic_heading && link.embed;
        let reference = if let Some(reference) = fragments.get(&index) {
            reference.clone()
        } else if automatic_heading {
            let matched = match fixed_vault_target(&tx, batch, target_ordinal)? {
                Ok(target_reference @ Reference::Document { .. })
                    if target.document.as_ref().is_some_and(|binding| {
                        matches!(&target_reference, Reference::Document {document_id, version: 1, ..}
                            if binding.version == 1 && &binding.document_id == document_id)
                    }) => fixed_vault_fragment(&tx, batch, &VaultMemberKey::Original(target_ordinal), &BTreeMap::new(),
                        &target_reference, link.fragment.as_deref().unwrap(), false)?,
                Ok(_) => Err("fragment_target_not_projected"),
                Err(reason) => Err(reason),
            };
            match matched {
                Ok(reference) => reference,
                Err(reason) => {
                    report["reason"] = json!(if heading_section {
                        "fragment_resolution_not_supported"
                    } else {
                        reason
                    });
                    reports.push(report);
                    continue;
                }
            }
        } else if note(&target_member.path) {
            let Some(binding) = &target.document else {
                report["reason"] = json!("note_document_binding_required");
                reports.push(report);
                continue;
            };
            Reference::Document {
                document_id: binding.document_id.clone(),
                version: binding.version,
                block_id: None,
            }
        } else {
            Reference::Source {
                source_id: target.source_id.clone(),
                sha256: target.source_revision.clone(),
            }
        };
        if heading_section && !verified_heading_section(&tx, &reference)? {
            report["reason"] = json!("fragment_resolution_not_supported");
            reports.push(report);
            continue;
        }
        let id = if let Some(node) = canvas_node {
            // A saved Canvas reader can reconstruct this key from the immutable original.
            let identity = serde_json::to_vec(&(&input.source_revision, &node.id))
                .map_err(|_| Error::Invalid("invalid Canvas node identity"))?;
            let kind = if background { "background" } else { "file" };
            format!("canvas_{kind}_{}", digest(&identity))
        } else {
            markdown_relation_id(
                batch,
                ordinal,
                &input.source_id,
                &input.source_revision,
                index,
            )
        };
        if !seen_ids.insert(id.clone()) {
            return Err(Error::Invalid("duplicate generated relation identity"));
        }
        let label = if heading_section {
            pulled_link_label(
                &input.source_revision,
                link,
                "fixed Obsidian heading section",
            )
        } else if automatic_heading {
            pulled_link_label(&input.source_revision, link, "fixed Obsidian heading")
        } else {
            format!(
                "Original CAS {} · {}{}{}{}",
                input.source_revision,
                if background {
                    "Canvas background: "
                } else if canvas {
                    "Canvas file: "
                } else if link.embed {
                    "embed: "
                } else {
                    "link: "
                },
                link.target,
                link.fragment
                    .as_ref()
                    .map(|fragment| format!(
                        "#{}{} (human-selected block)",
                        if link.fragment_is_block { "^" } else { "" },
                        fragment
                    ))
                    .unwrap_or_default(),
                link.label
                    .as_ref()
                    .map(|s| format!(" | {s}"))
                    .unwrap_or_default()
            )
        };
        if label.len() > 1024 {
            return Err(Error::Invalid(
                "original link label exceeds relation budget",
            ));
        }
        // Exact legacy output is the only relation eligible for upgrade. Preserve
        // original history/provenance and never overwrite an edited relation.
        let mut relation = json!({"id":id,"kind":"related","label":label,"target":reference});
        let mut legacy = relation.clone();
        if link.embed {
            legacy["label"] =
                json!(label.replacen("embed: ", "embed reference (not rendered): ", 1));
        }
        if link.embed {
            relation["presentation"] = json!("embed");
        }
        if let Some(existing) = relations.iter_mut().find(|r| r["id"] == id) {
            if existing != &relation {
                if automatic_heading {
                    report["reason"] = json!("relation_identity_conflict");
                    reports.push(report);
                    continue;
                } else if link.embed && *existing == legacy {
                    *existing = relation;
                    updated += 1;
                } else {
                    return Err(Error::Conflict(input.expected_version));
                }
            }
            if heading_section && sections.get(&id) != Some(&reference) {
                sections.insert(id.clone(), reference);
                updated += 1;
            }
        } else {
            if heading_section {
                sections.insert(id.clone(), reference);
            }
            relations.push(relation);
            added += 1;
        }
        report["status"] = json!("resolved_reference");
        report["relation_id"] = json!(id);
        if link.embed {
            report["reason"] = json!("embed_presentation_requested");
        }
        reports.push(report);
    }
    if relations.len() > 256 {
        return Err(Error::Invalid("combined relation count exceeds budget"));
    }
    if added > 0 || updated > 0 {
        let attrs = editor
            .as_object_mut()
            .ok_or(Error::Invalid("invalid editor"))?
            .entry("attrs")
            .or_insert_with(|| json!({}))
            .as_object_mut()
            .ok_or(Error::Invalid("invalid editor attributes"))?;
        attrs.insert(
            "archeaxis_relations".into(),
            json!({"schema":"archeaxis.relations/v1","relations":relations}),
        );
        set_heading_sections(attrs, sections);
        document::save_tx(
            &tx,
            &input.document_id,
            input.expected_version,
            editor,
            None,
        )?;
    }
    let saved = document::read(&tx, &input.document_id, None)?;
    if vault_note && saved["version"] != input.expected_version {
        crate::relation_provenance::imported(
            &tx,
            &current,
            &saved,
            crate::relation_provenance::VerifiedImport {
                batch_id: batch,
                member_ordinal: ordinal,
                source_id: &input.source_id,
                source_sha256: &input.source_revision,
            },
            &reports,
        )?;
    }
    let receipt = json!({"schema":"archeaxis.ingest-relations/v1","workspace_id":input.workspace_id,"restore_epoch":input.restore_epoch,"batch_id":batch,"ordinal":ordinal,
        "input_kind":if canvas {"immutable_original_canvas"} else {"immutable_original_markdown"},"source_id":input.source_id,"source_revision":input.source_revision,"relative_path":member.path,
        "document":saved,"added_relations":added,"updated_relations":updated,"links":reports,
        "loss":["original_source_links_not_current_document_body",if canvas {"canvas_file_nodes_to_exact_batch_members_only"} else {"markdown_subset_not_full_vault_compatibility"},"no_worker_conversion_or_knowledge_admission"]});
    tx.commit()?;
    Ok(receipt)
}
