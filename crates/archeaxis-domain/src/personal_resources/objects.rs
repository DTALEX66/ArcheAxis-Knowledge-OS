//! Read-only, workspace-scoped index over the original business objects.
//! The caller owns the read transaction, identity, restore epoch and pagination.
use super::{Error, Pin, Resource};
use crate::object_reference::{self, Reference};
use rusqlite::{Connection, params};
use serde_json::Value;
use sha2::{Digest, Sha256};

mod documents;
mod experiments;
mod grants;
mod learning;
mod materials;

#[cfg(test)]
mod tests;

/// A missing exact snapshot never falls back to a newer head.
pub(super) fn load(conn: &Connection, only: Option<&Pin>) -> Result<Vec<Resource>, Error> {
    let now = conn
        .query_row("SELECT unixepoch('now')", [], |r| r.get::<_, i64>(0))?
        .try_into()
        .map_err(|_| Error::Invalid("workspace clock unavailable"))?;
    let mut view = View {
        conn,
        only,
        now,
        out: Vec::new(),
    };
    materials::load(&mut view)?;
    documents::load(&mut view)?;
    experiments::load(&mut view)?;
    learning::load(&mut view)?;
    grants::project(&mut view)?;
    Ok(view.out)
}

struct View<'a> {
    conn: &'a Connection,
    only: Option<&'a Pin>,
    now: u64,
    out: Vec<Resource>,
}
impl View<'_> {
    fn wants(&self, kind: &str) -> bool {
        self.only.is_none_or(|pin| pin.kind == kind)
    }

    fn id(&self) -> Option<&str> {
        self.only.map(|p| p.id.as_str())
    }

    fn add(&mut self, mut item: Resource) {
        if item.pin.validate().is_err() || self.only.is_some_and(|p| p != &item.pin) {
            return;
        }
        item.title = line(&item.title, 512);
        item.summary = line(&item.summary, 240);
        if self.only.is_none() {
            item.detail = None;
        }
        item.relations
            .retain(|p| p != &item.pin && p.validate().is_ok());
        item.relations.sort_unstable();
        item.relations.dedup();
        self.out.push(item);
    }
}

fn pin(kind: &str, id: &str, revision: &str) -> Pin {
    Pin {
        kind: kind.into(),
        id: id.into(),
        revision: revision.into(),
    }
}

fn resource(pin: Pin, library: &str, category: &str, page: &str, title: &str) -> Resource {
    Resource {
        pin,
        library: library.into(),
        category: category.into(),
        page: page.into(),
        title: title.into(),
        preview: "structure".into(),
        ai_status: "not_granted".into(),
        ..Resource::default()
    }
}

/// Framing keeps a structured immutable identity unambiguous even for Unicode text.
fn digest(parts: &[&str]) -> String {
    let mut hash = Sha256::new();
    for part in parts {
        hash.update((part.len() as u64).to_be_bytes());
        hash.update(part.as_bytes());
    }
    hex::encode(hash.finalize())
}

fn clipped(text: &str, max: usize) -> String {
    if let Some((at, _)) = text.char_indices().nth(max) {
        format!("{}…", &text[..at])
    } else {
        text.into()
    }
}

fn line(text: &str, max: usize) -> String {
    clipped(text, max)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn text_preview(view: &View<'_>, item: &mut Resource, text: &str) {
    if !text.trim().is_empty() {
        item.summary = line(text, 240);
        item.preview = "text".into();
        item.search_text = text.into();
        if view.only.is_some() {
            item.detail = Some(clipped(text, 4096));
        }
    }
}

fn document_pin(id: &str, version: i64, hash: &str) -> Pin {
    pin("document", id, &format!("{version}:{hash}"))
}

fn reference_pin(conn: &Connection, reference: &Reference) -> Result<Option<Pin>, Error> {
    let resolved = match object_reference::resolve(conn, reference) {
        Ok(v) => v,
        Err(crate::document::Error::Sql(err)) => return Err(err.into()),
        Err(_) => return Ok(None),
    };
    Ok(match reference {
        Reference::Source { source_id, sha256 } => Some(pin("source", source_id, sha256)),
        Reference::Knowledge { knowledge_id } => Some(pin("knowledge", knowledge_id, knowledge_id)),
        Reference::Document {
            document_id,
            version,
            ..
        } => {
            let Some(hash) = resolved["content_sha256"].as_str() else {
                return Ok(None);
            };
            documents::exact(conn, document_id, *version, hash)?
        }
    })
}

/// Original bytes belong to CAS. A projection never resolves an arbitrary path or URL.
fn attach_source(
    conn: &Connection,
    item: &mut Resource,
    source_id: &str,
    revision: &str,
) -> Result<bool, Error> {
    let ok: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sources WHERE source_id=?1 AND sha256=?2)",
        params![source_id, revision],
        |r| r.get(0),
    )?;
    if ok {
        item.source_id = Some(source_id.into());
        item.source_revision = Some(revision.into());
        item.relations.push(pin("source", source_id, revision));
    }
    Ok(ok)
}
