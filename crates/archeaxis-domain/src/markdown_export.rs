//! Portable companion files for image references in an exported note.
use crate::{
    object_reference::{self, Reference},
    vault,
};
use archeaxis_contracts::canvas_export::{
    MAX_RESOURCE_BYTES, MAX_RESOURCES, conflicting_paths, valid_resource_path,
};
use archeaxis_store_sqlite::raw_objects;
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub fn include_attachments(
    conn: &Connection,
    snapshot: &Value,
    markdown: &str,
    manifest: &mut Value,
) -> Value {
    let editor = &snapshot["editor_json"];
    let mut sources = BTreeMap::<_, BTreeSet<_>>::new();
    for relation in editor["attrs"]["archeaxis_relations"]["relations"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if relation["presentation"] != "embed" {
            continue;
        }
        let Ok(reference @ Reference::Source { .. }) =
            serde_json::from_value(relation["target"].clone())
        else {
            continue;
        };
        if let Ok(source) = object_reference::resolve(conn, &reference)
            && let Reference::Source { sha256, .. } = reference
            && let Some(name) = source["title"].as_str()
            && let Some(label) = relation["label"].as_str()
        {
            sources
                .entry(name.to_owned())
                .or_default()
                .insert((sha256, label));
        }
    }
    let mut links = BTreeMap::<_, BTreeSet<_>>::new();
    for link in vault::links_in(markdown)
        .into_iter()
        .filter(|link| link.embed && link.fragment.is_none())
    {
        links.entry(link.target).or_default().insert(link.label);
    }
    let collisions = conflicting_paths(links.keys().map(String::as_str).chain(["document.md"]));
    let mut resources = Vec::new();
    let mut included = Vec::new();
    let mut omissions = Vec::new();
    let mut remaining = MAX_RESOURCE_BYTES;
    for (path, labels) in &links {
        let bytes = (|| {
            if !valid_resource_path(path)
                || path == "document.md"
                || collisions.contains(path.as_str())
            {
                return Err("unsafe_or_conflicting_path");
            }
            let name = path.rsplit('/').next().unwrap_or(path);
            let revision = snapshot["source_revision"].as_str();
            let candidates: BTreeSet<_> = sources
                .get(path)
                .or_else(|| sources.get(name))
                .into_iter()
                .flatten()
                .filter(|(_, saved_label)| {
                    labels.iter().any(|label| {
                        label.as_deref() == Some(*saved_label)
                            || revision.is_some_and(|revision| {
                                let alias = label
                                    .as_ref()
                                    .map(|text| format!(" | {text}"))
                                    .unwrap_or_default();
                                *saved_label
                                    == format!("Original CAS {revision} · embed: {path}{alias}")
                            })
                    })
                })
                .map(|(digest, _)| digest)
                .collect();
            let Some(digest) = candidates.first().copied() else {
                return Err("pinned_attachment_unavailable");
            };
            if candidates.len() != 1 {
                return Err("ambiguous_pinned_attachment");
            }
            if resources.len() >= MAX_RESOURCES {
                return Err("bundle_resource_budget_exceeded");
            }
            let bytes = raw_objects::read_bounded(conn, digest, remaining)
                .map_err(|_| "pinned_attachment_unavailable_or_over_budget")?;
            Ok((digest, bytes))
        })();
        match bytes {
            Ok((digest, bytes)) => {
                remaining -= bytes.len();
                included.push(json!({"path":path,"byte_length":bytes.len(),"sha256":digest}));
                resources.push(json!({"path":path,"content_base64":STANDARD.encode(bytes)}));
            }
            Err(reason) => omissions.push(json!({"path":path,"reason":reason})),
        }
    }
    manifest["bound_dependencies"] = json!(included);
    manifest["dependency_omissions"] = json!(omissions);
    manifest["loss"].as_array_mut().unwrap().push(json!({
        "code":"direct_markdown_attachments_only",
        "message":"Included files match an embed path and its label to a unique pinned source. Other links and embedded notes remain declarations."
    }));
    json!(resources)
}
