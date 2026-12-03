//! Core-owned evidence associated with an immutable relation and document version.
use crate::document::{self, Error};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

const SCHEMA: &str = "archeaxis.relation-provenance/v1";
const MAX_RECORD_BYTES: usize = 256 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RelationIntent {
    pub request_id: String,
    pub declare: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub adopt: Vec<RelationAdoption>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RelationAdoption {
    pub relation_id: String,
    pub answer_id: String,
}

impl RelationIntent {
    pub(crate) fn validate(&self) -> Result<(), Error> {
        let mut seen = BTreeSet::new();
        let mut answers = BTreeSet::new();
        if !token(&self.request_id)
            || (self.declare.is_empty() && self.adopt.is_empty())
            || self.declare.len().saturating_add(self.adopt.len()) > 256
            || !self
                .declare
                .iter()
                .all(|id| token(id) && seen.insert(id.as_str()))
            || !self.adopt.iter().all(|adopt| {
                token(&adopt.relation_id)
                    && token(&adopt.answer_id)
                    && seen.insert(&adopt.relation_id)
                    && answers.insert(&adopt.answer_id)
            })
        {
            return Err(Error::Invalid("invalid explicit relation declaration"));
        }
        Ok(())
    }
}

fn token(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Provenance {
    HumanDeclared {
        requested_by: Human,
        request_id: String,
    },
    Imported {
        provider: ImportProvider,
        batch_id: String,
        member_ordinal: i64,
        link_ordinal: u64,
        source_id: String,
        source_sha256: String,
    },
    AiInferred {
        answer_id: String,
        model: String,
        output_sha256: String,
        adoption: HumanAdoption,
    },
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct HumanAdoption {
    requested_by: Human,
    request_id: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Human {
    Human,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ImportProvider {
    ObsidianVault,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    edge_sha256: String,
    origin: Provenance,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Receipt {
    schema: String,
    document_id: String,
    version: i64,
    content_sha256: String,
    intent: Option<RelationIntent>,
    edges: BTreeMap<String, Entry>,
}

fn key(document_id: &str, version: i64) -> String {
    format!(
        "relation_provenance/v1/{}",
        hex::encode(Sha256::digest(
            format!("{document_id}/{version}").as_bytes()
        ))
    )
}

fn digest(relation: &Value) -> String {
    hex::encode(Sha256::digest(relation.to_string().as_bytes()))
}

fn edges(editor: &Value) -> BTreeMap<&str, &Value> {
    editor["attrs"]["archeaxis_relations"]["relations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|relation| Some((relation["id"].as_str()?, relation)))
        .collect()
}

fn read(conn: &Connection, document_id: &str, version: i64) -> Result<Option<Receipt>, Error> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM workspace_meta WHERE key=?1",
            [key(document_id, version)],
            |row| row.get(0),
        )
        .optional()?;
    let Some(raw) = raw else { return Ok(None) };
    if raw.len() > MAX_RECORD_BYTES {
        return Err(Error::Invalid(
            "relation provenance exceeds its storage limit",
        ));
    }
    let receipt: Receipt = serde_json::from_str(&raw)
        .map_err(|_| Error::Invalid("stored relation provenance is invalid"))?;
    if receipt.schema != SCHEMA
        || receipt.document_id != document_id
        || receipt.version != version
        || receipt.edges.len() > 256
    {
        return Err(Error::Invalid("relation provenance identity mismatch"));
    }
    Ok(Some(receipt))
}

fn write(tx: &Transaction<'_>, receipt: &Receipt) -> Result<(), Error> {
    let encoded = serde_json::to_string(receipt)
        .map_err(|_| Error::Invalid("relation provenance serialization failed"))?;
    if encoded.len() > MAX_RECORD_BYTES {
        return Err(Error::Invalid(
            "relation provenance exceeds its storage limit",
        ));
    }
    tx.execute(
        "INSERT INTO workspace_meta(key,value) VALUES(?1,?2)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![key(&receipt.document_id, receipt.version), encoded],
    )?;
    Ok(())
}

fn fresh_receipt(document_id: &str, version: i64, content_sha256: &str) -> Receipt {
    Receipt {
        schema: SCHEMA.into(),
        document_id: document_id.into(),
        version,
        content_sha256: content_sha256.into(),
        intent: None,
        edges: BTreeMap::new(),
    }
}

fn for_snapshot(conn: &Connection, document: &Value) -> Result<Option<Receipt>, Error> {
    let id = document["document_id"].as_str().ok_or(Error::NotFound)?;
    let version = document["version"].as_i64().ok_or(Error::NotFound)?;
    let receipt = read(conn, id, version)?;
    if receipt
        .as_ref()
        .is_some_and(|r| document["content_sha256"] != r.content_sha256)
    {
        return Err(Error::Invalid("relation provenance snapshot mismatch"));
    }
    Ok(receipt)
}

pub(crate) fn carry_unchanged(
    tx: &Transaction<'_>,
    document_id: &str,
    previous: i64,
    version: i64,
    editor: &Value,
    content_sha256: &str,
) -> Result<(), Error> {
    if previous == 0 {
        return Ok(());
    }
    let mut prior = match read(tx, document_id, previous) {
        Ok(Some(prior)) => prior,
        Ok(None) | Err(Error::Invalid(_)) => return Ok(()),
        Err(error) => return Err(error),
    };
    let before = match document::read_verified(tx, document_id, Some(previous)) {
        Ok(before) => before,
        Err(Error::Invalid(_)) => return Ok(()),
        Err(error) => return Err(error),
    };
    if before["content_sha256"] != prior.content_sha256 {
        return Ok(());
    }
    let old = edges(&before["editor_json"]);
    let new = edges(editor);
    prior.edges.retain(|id, entry| {
        old.get(id.as_str()).is_some_and(|relation| {
            digest(relation) == entry.edge_sha256 && new.get(id.as_str()) == Some(relation)
        })
    });
    if prior.edges.is_empty() {
        return Ok(());
    }
    let mut receipt = fresh_receipt(document_id, version, content_sha256);
    receipt.edges = prior.edges;
    write(tx, &receipt)
}

pub(crate) fn exact_replay(
    tx: &Transaction<'_>,
    saved: &Value,
    intent: &RelationIntent,
) -> Result<bool, Error> {
    intent.validate()?;
    Ok(for_snapshot(tx, saved)?
        .and_then(|receipt| receipt.intent)
        .as_ref()
        == Some(intent))
}

pub(crate) fn declare(
    tx: &Transaction<'_>,
    saved: &Value,
    previous: i64,
    intent: &RelationIntent,
) -> Result<(), Error> {
    intent.validate()?;
    let id = saved["document_id"].as_str().ok_or(Error::NotFound)?;
    let version = saved["version"].as_i64().ok_or(Error::NotFound)?;
    let previous_snapshot = if previous == 0 {
        Value::Null
    } else {
        document::read_verified(tx, id, Some(previous))?
    };
    let prior = edges(&previous_snapshot["editor_json"]);
    let next = edges(&saved["editor_json"]);
    let mut receipt = for_snapshot(tx, saved)?
        .unwrap_or_else(|| fresh_receipt(id, version, saved["content_sha256"].as_str().unwrap()));
    for relation_id in &intent.declare {
        if prior.contains_key(relation_id.as_str()) {
            return Err(Error::Invalid("declaration must identify a new relation"));
        }
        let relation = next.get(relation_id.as_str()).ok_or(Error::Invalid(
            "declared relation is missing from the saved version",
        ))?;
        receipt.edges.insert(
            relation_id.clone(),
            Entry {
                edge_sha256: digest(relation),
                origin: Provenance::HumanDeclared {
                    requested_by: Human::Human,
                    request_id: intent.request_id.clone(),
                },
            },
        );
    }
    for adoption in &intent.adopt {
        if prior.contains_key(adoption.relation_id.as_str()) {
            return Err(Error::Invalid("AI adoption must identify a new relation"));
        }
        let edge = next
            .get(adoption.relation_id.as_str())
            .ok_or(Error::Invalid(
                "adopted relation is missing from the saved version",
            ))?;
        let proposal = crate::relation_proposal::for_adoption(
            tx,
            &adoption.answer_id,
            &previous_snapshot,
            edge,
        )?;
        receipt.edges.insert(
            adoption.relation_id.clone(),
            Entry {
                edge_sha256: digest(edge),
                origin: Provenance::AiInferred {
                    answer_id: adoption.answer_id.clone(),
                    model: proposal["model"].as_str().unwrap().into(),
                    output_sha256: proposal["output_sha256"].as_str().unwrap().into(),
                    adoption: HumanAdoption {
                        requested_by: Human::Human,
                        request_id: intent.request_id.clone(),
                    },
                },
            },
        );
    }
    receipt.intent = Some(intent.clone());
    write(tx, &receipt)
}

pub(crate) struct VerifiedImport<'a> {
    pub batch_id: &'a str,
    pub member_ordinal: i64,
    pub source_id: &'a str,
    pub source_sha256: &'a str,
}

pub(crate) fn imported(
    tx: &Transaction<'_>,
    previous: &Value,
    saved: &Value,
    evidence: VerifiedImport<'_>,
    reports: &[Value],
) -> Result<(), Error> {
    let old = edges(&previous["editor_json"]);
    let new = edges(&saved["editor_json"]);
    let id = saved["document_id"].as_str().ok_or(Error::NotFound)?;
    let version = saved["version"].as_i64().ok_or(Error::NotFound)?;
    let mut receipt = for_snapshot(tx, saved)?
        .unwrap_or_else(|| fresh_receipt(id, version, saved["content_sha256"].as_str().unwrap()));
    let mut added = false;
    for report in reports {
        let Some(relation_id) = report["relation_id"].as_str() else {
            continue;
        };
        if report["status"] != "resolved_reference" || old.contains_key(relation_id) {
            continue;
        }
        let Some(relation) = new.get(relation_id) else {
            continue;
        };
        let link_ordinal = report["ordinal"].as_u64().ok_or(Error::Invalid(
            "imported relation lacks an original link ordinal",
        ))?;
        receipt.edges.insert(
            relation_id.into(),
            Entry {
                edge_sha256: digest(relation),
                origin: Provenance::Imported {
                    provider: ImportProvider::ObsidianVault,
                    batch_id: evidence.batch_id.into(),
                    member_ordinal: evidence.member_ordinal,
                    link_ordinal,
                    source_id: evidence.source_id.into(),
                    source_sha256: evidence.source_sha256.into(),
                },
            },
        );
        added = true;
    }
    if added {
        write(tx, &receipt)?;
    }
    Ok(())
}

pub(crate) fn projected(conn: &Connection, source: &Value) -> BTreeMap<String, Value> {
    let Some(receipt) = for_snapshot(conn, source).ok().flatten() else {
        return BTreeMap::new();
    };
    if !document::read_verified(conn, &receipt.document_id, Some(receipt.version))
        .is_ok_and(|verified| verified["content_sha256"] == source["content_sha256"])
    {
        return BTreeMap::new();
    }
    let relations = edges(&source["editor_json"]);
    receipt
        .edges
        .into_iter()
        .filter(|(id, entry)| {
            relations
                .get(id.as_str())
                .is_some_and(|edge| digest(edge) == entry.edge_sha256)
        })
        .map(|(id, entry)| (id, json!(entry.origin)))
        .collect()
}
