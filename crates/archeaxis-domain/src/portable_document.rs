//! Bounded document exchange, not workspace restore or knowledge approval.
use crate::{
    document::{self, Error},
    openmaic_pptx::{MAX_ASSET_BYTES, MAX_PROJECTION_BYTES, PortableBinding},
    public_research::{self, SelectedHit},
    source::{self, ImportOutcome},
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

/// Aggregate originals/media budget, independent of the source import budget.
pub const MAX_BYTES: usize = 8 * 1024 * 1024;
/// JSON encodes each u8 in up to four bytes including its separator. Keep a
/// finite metadata margin; do not raise limits for unrelated API operations.
pub const MAX_JSON_BYTES: usize = 40 * 1024 * 1024;
pub const MAX_IMPORT_JSON_BYTES: usize = MAX_JSON_BYTES + 65_536;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Object {
    pub source_id: String,
    pub sha256: String,
    pub original_name: String,
    pub bytes: Vec<u8>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Package {
    pub schema: String,
    pub document: Value,
    pub objects: Vec<Object>,
    pub historical_anchors: Vec<Value>,
}
fn bad(message: &'static str) -> Error {
    Error::Invalid(message)
}
fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}
/// Only declared business-reference fields are visited; unknown editor data is
/// opaque and must not become an implicit source-read permission.
fn portable_refs(editor: &Value) -> Vec<&Value> {
    let research = &editor["attrs"]["archeaxis_research"];
    let mut values = Vec::new();
    if let Some(materials) = research["materials"].as_array() {
        values.extend(materials.iter().map(|material| &material["reference"]));
    }
    for section in [
        "hypotheses",
        "methods",
        "experiments",
        "counterevidence",
        "unresolved",
    ] {
        if let Some(entries) = research[section].as_array() {
            for entry in entries {
                if let Some(references) = entry["references"].as_array() {
                    values.extend(references);
                }
            }
        }
    }
    if let Some(conclusions) = research["conclusions"].as_array() {
        for entry in conclusions {
            for field in ["sources", "basis"] {
                if let Some(references) = entry[field].as_array() {
                    values.extend(references);
                }
            }
        }
    }
    if let Some(relations) = editor["attrs"]["archeaxis_relations"]["relations"].as_array() {
        values.extend(relations.iter().map(|relation| &relation["target"]));
    }
    values
}
fn refs(
    snapshot: &Value,
    visual: Option<&PortableBinding>,
) -> Result<BTreeMap<String, String>, Error> {
    let mut refs = BTreeMap::new();
    if let Some(id) = snapshot["source_id"].as_str() {
        refs.insert(
            id.to_owned(),
            snapshot["source_revision"]
                .as_str()
                .ok_or(bad("missing source revision"))?
                .to_owned(),
        );
    }
    if let Some(nodes) =
        snapshot["editor_json"]["attrs"]["archeaxis_expression"]["nodes"].as_array()
    {
        for node in nodes {
            if let Some(media) = node.get("media").filter(|v| !v.is_null()) {
                let id = media["source_id"]
                    .as_str()
                    .ok_or(bad("missing media source"))?;
                let digest = media["sha256"].as_str().ok_or(bad("missing media hash"))?;
                if refs
                    .insert(id.to_owned(), digest.to_owned())
                    .is_some_and(|old| old != digest)
                {
                    return Err(bad("conflicting source identity"));
                }
            }
        }
    }
    for reference in portable_refs(&snapshot["editor_json"]) {
        if reference["kind"] == "source" {
            let id = reference["source_id"]
                .as_str()
                .ok_or(bad("missing research source"))?;
            let sha = reference["sha256"]
                .as_str()
                .ok_or(bad("missing research source hash"))?;
            if refs
                .insert(id.to_owned(), sha.to_owned())
                .is_some_and(|old| old != sha)
            {
                return Err(bad("conflicting research source identity"));
            }
        }
    }
    if let Some(visual) = visual {
        let projection = (&visual.projection.source_id, &visual.projection.sha256);
        let assets = visual.assets().map(|pin| (&pin.source_id, &pin.sha256));
        for (source_id, sha256) in std::iter::once(projection).chain(assets) {
            if refs
                .insert(source_id.clone(), sha256.clone())
                .is_some_and(|old| old != *sha256)
            {
                return Err(bad("conflicting visual PPTX attachment identity"));
            }
        }
    }
    Ok(refs)
}
fn research_quote(material: &Value) -> Option<Value> {
    material.get("citation").map(|citation| {
        json!({"kind":"research_citation","material_id":material["id"],
        "source_id":material["reference"]["source_id"],"citation":citation})
    })
}

fn attach_research_position(conn: &Connection, quote: &mut Value) -> Result<(), Error> {
    let citation = &quote["citation"];
    if let Some(anchor_id) = citation["anchor_id"].as_str()
        && let Some((source_id, revision, position)) = crate::anchor::get_anchor(conn, anchor_id)?
        && quote["source_id"] == source_id
        && citation["source_sha256"] == revision
        && citation["anchor_position_sha256"] == hash(position.as_bytes())
        && let Ok(locator) = serde_json::from_str::<Value>(&position)
    {
        if locator["type"] == "pdf_line" {
            quote["pdf_line_position"] = json!(position);
        } else if crate::research::ods_cell_position(&locator) {
            quote["ods_cell_position"] = json!(position);
        }
    }
    Ok(())
}
/// Only the declared historical citation shape grants a source dependency.
/// Unknown historical metadata stays opaque and cannot request local CAS bytes.
fn historical_refs(
    references: &mut BTreeMap<String, String>,
    anchors: &[Value],
) -> Result<(), Error> {
    for anchor in anchors {
        if anchor["kind"] != "research_citation" {
            continue;
        }
        let id = anchor["source_id"]
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or(bad("missing historical source identity"))?;
        let citation = &anchor["citation"];
        let digest = citation["source_sha256"]
            .as_str()
            .ok_or(bad("missing historical source hash"))?;
        if citation["schema"] != "archeaxis.research-citation/v1"
            || digest.len() != 64
            || !digest.bytes().all(|byte| byte.is_ascii_hexdigit())
            || citation["read_snapshot_sha256"] != digest
        {
            return Err(bad("historical source snapshot identity invalid"));
        }
        if let Some(position) = anchor.get("pdf_line_position") {
            let raw = position
                .as_str()
                .ok_or(bad("invalid historical PDF position"))?;
            let locator: Value =
                serde_json::from_str(raw).map_err(|_| bad("invalid historical PDF position"))?;
            if locator["type"] != "pdf_line"
                || citation["anchor_position_sha256"] != hash(raw.as_bytes())
                || locator["checksum"] != citation["quote_sha256"]
            {
                return Err(bad("historical PDF position differs from its quote"));
            }
        }
        if let Some(position) = anchor.get("ods_cell_position") {
            let raw = position
                .as_str()
                .ok_or(bad("invalid historical ODS position"))?;
            let locator: Value =
                serde_json::from_str(raw).map_err(|_| bad("invalid historical ODS position"))?;
            let quote = citation["quote"]
                .as_str()
                .filter(|text| !text.is_empty() && text.len() <= 16_384)
                .ok_or(bad("invalid historical ODS quote"))?;
            if !crate::research::ods_cell_position(&locator)
                || citation["anchor_position_sha256"] != hash(raw.as_bytes())
                || citation["quote_sha256"] != hash(quote.as_bytes())
                || locator["checksum"] != citation["quote_sha256"]
            {
                return Err(bad("historical ODS position differs from its quote"));
            }
        }
        if references
            .insert(id.to_owned(), digest.to_owned())
            .is_some_and(|old| old != digest)
        {
            return Err(bad("conflicting historical source identity"));
        }
    }
    Ok(())
}
fn initial_basis(conn: &Connection, id: &str) -> Result<Value, Error> {
    let initial_basis: Option<String> = conn.query_row(
        "SELECT revision_basis FROM document_versions WHERE document_id=?1 AND version=1",
        [id],
        |row| row.get(0),
    )?;
    let basis = initial_basis
        .map(|raw| serde_json::from_str(&raw).map_err(|_| bad("invalid initial revision basis")))
        .transpose()?
        .unwrap_or(Value::Null);
    Ok(basis)
}

fn materials(snapshot: &Value) -> &[Value] {
    snapshot["editor_json"]["attrs"]["archeaxis_research"]["materials"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

/// Historical search hits belong to this document's import receipt. Only a
/// currently cited material with the same immutable bytes can select one.
pub struct ResearchLink {
    pub selection: SelectedHit,
    pub provenance: &'static str,
}

const PUBLIC_HIT: &str = "public_research_hit";

fn historical_hits(anchors: &[Value]) -> Result<BTreeMap<String, SelectedHit>, Error> {
    let mut hits = BTreeMap::new();
    for anchor in anchors.iter().filter(|a| a["kind"] == PUBLIC_HIT) {
        let sha = anchor["source_sha256"]
            .as_str()
            .ok_or(bad("missing selection snapshot hash"))?;
        let hit: SelectedHit = serde_json::from_value(anchor["selection"].clone())
            .map_err(|_| bad("invalid historical public research selection"))?;
        if hits.insert(sha.to_owned(), hit).is_some() || hits.len() > 128 {
            return Err(bad("duplicate or excessive historical research selections"));
        }
    }
    Ok(hits)
}

fn research_links(
    conn: &Connection,
    materials: &[Value],
    basis: &Value,
) -> Result<BTreeMap<String, ResearchLink>, Error> {
    let mut links = BTreeMap::new();
    // Older importers preserved arbitrary historical metadata. Only the new
    // import path sets this marker after checking the raw and derived bytes.
    let mut historical = if basis["portable_import"]["public_hit_locators_checked"] == true {
        historical_hits(
            basis["portable_import"]["historical_anchors"]
                .as_array()
                .ok_or(bad("invalid import receipt"))?,
        )?
    } else {
        BTreeMap::new()
    };
    for material in materials {
        let reference = &material["reference"];
        if reference["kind"] != "source" {
            continue;
        }
        let (Some(id), Some(sha)) = (
            reference["source_id"].as_str(),
            reference["sha256"].as_str(),
        ) else {
            continue;
        };
        if links.contains_key(sha) {
            continue;
        }
        let (selection, provenance) = if let Some(hit) = historical.remove(sha) {
            (hit, "portable_snapshot")
        } else if let Some(hit) =
            public_research::registered_hit(conn, id, sha)?.filter(|hit| hit.matches_snapshot(sha))
        {
            (hit, "registered_search")
        } else {
            continue;
        };
        links.insert(
            sha.to_owned(),
            ResearchLink {
                selection,
                provenance,
            },
        );
    }
    Ok(links)
}

pub struct ResearchEvidence {
    pub links: BTreeMap<String, ResearchLink>,
    pub historical_citations: BTreeMap<(String, String), Vec<Value>>,
}

pub fn document_research_evidence(
    conn: &Connection,
    id: &str,
    materials: &[Value],
) -> Result<ResearchEvidence, Error> {
    let basis = initial_basis(conn, id)?;
    let links = research_links(conn, materials, &basis)?;
    let mut historical_citations: BTreeMap<_, Vec<_>> = BTreeMap::new();
    if let Some(anchors) = basis["portable_import"]["historical_anchors"].as_array() {
        for anchor in anchors.iter().filter(|a| a["kind"] == "research_citation") {
            if let (Some(material), Some(sha)) = (
                anchor["material_id"].as_str(),
                anchor["citation"]["source_sha256"].as_str(),
            ) {
                historical_citations
                    .entry((material.to_owned(), sha.to_owned()))
                    .or_default()
                    .push(anchor.clone());
            }
        }
    }
    Ok(ResearchEvidence {
        links,
        historical_citations,
    })
}

fn add_raw_dependencies(
    refs: &mut BTreeMap<String, String>,
    hits: &BTreeMap<String, SelectedHit>,
) -> Result<(), Error> {
    for hit in hits.values() {
        if refs
            .insert(hit.raw_source_id.clone(), hit.raw_sha256.clone())
            .is_some_and(|old| old != hit.raw_sha256)
        {
            return Err(bad("conflicting raw research source identity"));
        }
    }
    Ok(())
}

// Decode each referenced raw response once, dropping it before the next one.
fn verify_hit_responses(
    hits: &BTreeMap<String, SelectedHit>,
    objects: &[Object],
) -> Result<(), Error> {
    let mut by_raw = BTreeMap::<&str, Vec<&SelectedHit>>::new();
    for hit in hits.values() {
        by_raw.entry(&hit.raw_source_id).or_default().push(hit);
    }
    for object in objects {
        if let Some(selected) = by_raw.remove(object.source_id.as_str()) {
            let response = public_research::response_json(&object.bytes)
                .ok_or(bad("invalid public research response bytes"))?;
            if !selected
                .iter()
                .all(|hit| hit.response_contains_locator(&response))
            {
                return Err(bad("public research locator missing from bundled response"));
            }
        }
    }
    if !by_raw.is_empty() {
        return Err(bad("missing public research response"));
    }
    Ok(())
}

fn read_object(
    conn: &Connection,
    basis: &Value,
    source_id: String,
    digest: String,
    budget: usize,
) -> Result<Object, Error> {
    // Imported historical IDs remain provenance, not active locators. Resolve
    // their bytes only through this document's immutable explicit import map.
    let local_id = match basis["portable_import"]["source_mapping"].get(&source_id) {
        Some(value) => value
            .as_str()
            .ok_or(bad("invalid historical source mapping"))?,
        None => &source_id,
    };
    let (stored, name): (String, String) = conn.query_row(
        "SELECT sha256,original_name FROM sources WHERE source_id=?1",
        [local_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    if stored != digest {
        return Err(bad("source identity changed"));
    }
    let bytes = archeaxis_store_sqlite::raw_objects::read_bounded(conn, &digest, budget).map_err(
        |error| match error {
            // This CAS helper performs no SQL: InvalidQuery denotes its
            // bounded size/identity rejection, not a writable query. Keep
            // IO and actual SQL failures distinct from this package error.
            rusqlite::Error::InvalidQuery => {
                bad("package object exceeds its byte budget or CAS integrity check failed")
            }
            other => Error::Sql(other),
        },
    )?;
    Ok(Object {
        source_id,
        sha256: digest,
        original_name: name,
        bytes,
    })
}

fn validate_visual_objects(binding: &PortableBinding, objects: &[Object]) -> Result<(), Error> {
    let object = |id: &str| {
        objects
            .iter()
            .find(|object| object.source_id == id)
            .ok_or(bad("visual PPTX package objects incomplete"))
    };
    let original = object(&binding.source.source_id)?;
    let projection = object(&binding.projection.source_id)?;
    binding.validate_objects(
        &original.original_name,
        &original.bytes,
        &projection.original_name,
        &projection.bytes,
    )?;
    for image in binding.assets() {
        let asset = object(&image.source_id)?;
        if !image.validates(&asset.original_name, &asset.bytes) {
            return Err(bad("visual PPTX packaged attachment format differs"));
        }
    }
    Ok(())
}

enum VisualObject {
    Original,
    Projection,
    Asset,
}

fn visual_object(visual: Option<&PortableBinding>, id: &str) -> Option<VisualObject> {
    let visual = visual?;
    if id == visual.source.source_id {
        Some(VisualObject::Original)
    } else if id == visual.projection.source_id {
        Some(VisualObject::Projection)
    } else if visual.assets().any(|asset| asset.source_id == id) {
        Some(VisualObject::Asset)
    } else {
        None
    }
}

#[derive(Default)]
struct ObjectBudget {
    ordinary: usize,
    assets: usize,
}

impl ObjectBudget {
    fn remaining(&self, kind: Option<&VisualObject>) -> usize {
        match kind {
            Some(VisualObject::Projection) => MAX_PROJECTION_BYTES,
            Some(VisualObject::Asset) => MAX_ASSET_BYTES - self.assets,
            _ => MAX_BYTES - self.ordinary,
        }
    }

    fn add(&mut self, kind: Option<&VisualObject>, bytes: usize) -> Result<(), Error> {
        if bytes > self.remaining(kind) {
            return Err(bad("object identity or byte budget invalid"));
        }
        match kind {
            Some(VisualObject::Projection) => (),
            Some(VisualObject::Asset) => self.assets += bytes,
            _ => self.ordinary += bytes,
        }
        Ok(())
    }
}

pub fn export(conn: &Connection, id: &str) -> Result<Package, Error> {
    export_version(conn, id, None)
}

pub fn export_version(
    conn: &Connection,
    id: &str,
    requested: Option<i64>,
) -> Result<Package, Error> {
    let snapshot = document::read(conn, id, requested)?;
    let visual = PortableBinding::read(&snapshot)?;
    let mut historical_anchors = if let Some(source) = snapshot["source_id"].as_str() {
        let mut stmt=conn.prepare("SELECT anchor_id,source_revision,position FROM anchors WHERE source_id=?1 ORDER BY anchor_id LIMIT 5001")?;
        let rows=stmt.query_map([source],|r| Ok(json!({"anchor_id":r.get::<_,String>(0)?,"source_revision":r.get::<_,String>(1)?,"position":r.get::<_,String>(2)?})))?.collect::<Result<Vec<_>,_>>()?;
        if rows.len() > 5000 {
            return Err(bad("anchor budget exceeded"));
        }
        rows
    } else {
        Vec::new()
    };
    if let Some(materials) =
        snapshot["editor_json"]["attrs"]["archeaxis_research"]["materials"].as_array()
    {
        for mut quote in materials.iter().filter_map(research_quote) {
            attach_research_position(conn, &mut quote)?;
            historical_anchors.push(quote);
        }
    }
    // Imported locations remain historical. Carry them through subsequent
    // exchanges without promoting them to this workspace's active anchors.
    if let Some(inherited) =
        snapshot["revision_basis"]["portable_import"]["historical_anchors"].as_array()
    {
        historical_anchors.extend(inherited.iter().cloned());
    }
    // Ordinary saves intentionally have no inherited revision/authorization
    // basis. The immutable import origin is v1 of this same document; inspect
    // only its historical locations, never export arbitrary prior versions.
    let basis = initial_basis(conn, id)?;
    if let Some(inherited) = basis["portable_import"]["historical_anchors"].as_array() {
        historical_anchors.extend(inherited.iter().cloned());
    }
    let mut unique = BTreeSet::new();
    historical_anchors
        .retain(|value| value["kind"] != PUBLIC_HIT && unique.insert(value.to_string()));
    let mut references = refs(&snapshot, visual.as_ref())?;
    if historical_anchors.len() > 5000 {
        return Err(bad("anchor budget exceeded"));
    }
    historical_refs(&mut references, &historical_anchors)?;
    if references.len() > 128 {
        return Err(bad("source count limit exceeded"));
    }
    let mut objects = Vec::new();
    let mut budget = ObjectBudget::default();
    for (source_id, digest) in references {
        let kind = visual_object(visual.as_ref(), &source_id);
        // Visual IDs are current workspace bindings. The import map only
        // applies to historical identities exported in anchors and locators.
        let locator = if kind.is_some() { &Value::Null } else { &basis };
        let object = read_object(
            conn,
            locator,
            source_id,
            digest,
            budget.remaining(kind.as_ref()),
        )?;
        budget.add(kind.as_ref(), object.bytes.len())?;
        objects.push(object);
    }
    if let Some(visual) = &visual {
        validate_visual_objects(visual, &objects)?;
    }

    // Additional locators are optional. Older workers could produce a snapshot
    // whose raw result cannot be matched. Keep every ordinary source and quote
    // and add only the locators (and extra originals) that can actually travel.
    let links = research_links(conn, materials(&snapshot), &basis)?;
    let mut by_raw = BTreeMap::<(String, String), Vec<(String, SelectedHit)>>::new();
    for (sha, link) in links {
        let hit = link.selection;
        by_raw
            .entry((hit.raw_source_id.clone(), hit.raw_sha256.clone()))
            .or_default()
            .push((sha, hit));
    }
    for ((raw_id, raw_sha), selected) in by_raw {
        if historical_anchors.len() == 5000 {
            break;
        }
        let extra;
        let raw = if let Some(raw) = objects.iter().find(|o| o.source_id == raw_id) {
            if raw.sha256 != raw_sha {
                continue;
            }
            extra = None;
            raw
        } else {
            if objects.len() == 128 {
                continue;
            }
            extra = read_object(
                conn,
                &basis,
                raw_id,
                raw_sha,
                budget
                    .remaining(None)
                    .min(public_research::MAX_RESPONSE_BYTES),
            )
            .ok();
            let Some(raw) = extra.as_ref() else {
                continue;
            };
            raw
        };
        let Some(response) = public_research::response_json(&raw.bytes) else {
            continue;
        };
        let before = historical_anchors.len();
        for (sha, hit) in selected {
            if hit.response_contains_locator(&response) {
                historical_anchors
                    .push(json!({"kind":PUBLIC_HIT,"source_sha256":sha,"selection":hit}));
                if historical_anchors.len() == 5000 {
                    break;
                }
            }
        }
        if historical_anchors.len() > before
            && let Some(raw) = extra
        {
            budget.add(None, raw.bytes.len())?;
            objects.push(raw);
        }
    }
    objects.sort_by(|a, b| a.source_id.cmp(&b.source_id));
    let package = Package {
        schema: "archeaxis.document-package/v1".into(),
        document: snapshot,
        objects,
        historical_anchors,
    };
    if serde_json::to_vec(&package)
        .map_err(|_| bad("package serialization failed"))?
        .len()
        > MAX_JSON_BYTES
    {
        return Err(bad("serialized package budget exceeded"));
    }
    Ok(package)
}
pub fn import(
    conn: &mut Connection,
    mut package: Package,
    request_id: &str,
) -> Result<Value, Error> {
    if serde_json::to_vec(&package)
        .map_err(|_| bad("package serialization failed"))?
        .len()
        > MAX_JSON_BYTES
    {
        return Err(bad("serialized package budget exceeded"));
    }
    if package.schema != "archeaxis.document-package/v1"
        || package.objects.len() > 128
        || package.historical_anchors.len() > 5000
    {
        return Err(bad("unsupported or oversized package"));
    }
    let visual = PortableBinding::read(&package.document)?;
    let mut expected = refs(&package.document, visual.as_ref())?;
    let selected: BTreeSet<_> = materials(&package.document)
        .iter()
        .map(|m| &m["reference"])
        .filter(|r| r["kind"] == "source")
        .filter_map(|r| r["sha256"].as_str())
        .collect();
    let hits = historical_hits(&package.historical_anchors)?;
    for (sha, hit) in &hits {
        // Recreate the exact text produced by materialize, including the URL,
        // locator and raw identity. The package object loop verifies BOTH hashes.
        if !selected.contains(sha.as_str()) || !hit.matches_snapshot(sha) {
            return Err(bad("public research selection differs from its material"));
        }
    }
    add_raw_dependencies(&mut expected, &hits)?;
    historical_refs(&mut expected, &package.historical_anchors)?;
    if expected.len() > 128 {
        return Err(bad("source count limit exceeded"));
    }
    let mut seen = BTreeSet::new();
    let mut budget = ObjectBudget::default();
    for object in &package.objects {
        let kind = visual_object(visual.as_ref(), &object.source_id);
        budget.add(kind.as_ref(), object.bytes.len())?;
        if object.original_name.len() > 1024
            || !seen.insert(object.source_id.clone())
            || expected.get(&object.source_id) != Some(&object.sha256)
            || hash(&object.bytes) != object.sha256
        {
            return Err(bad("object identity or byte budget invalid"));
        }
    }
    if seen.len() != expected.len() {
        return Err(bad("package objects incomplete"));
    }
    if let Some(visual) = &visual {
        validate_visual_objects(visual, &package.objects)?;
    }
    verify_hit_responses(&hits, &package.objects)?;
    let original_editor = package.document["editor_json"].clone();
    // Document/Knowledge identities are workspace-local. This package only
    // transfers hash-bound Source objects, so never resolve a foreign ID against
    // an unrelated object that happens to exist in the destination workspace.
    if portable_refs(&original_editor)
        .iter()
        .any(|reference| reference["kind"] != "source")
    {
        return Err(bad(
            "portable research and relations require hash-bound source references; document and knowledge dependencies are not bundled",
        ));
    }
    for namespace in [
        "archeaxis_context_grant",
        "archeaxis_asset_context_grant",
        "archeaxis_provider_material_grant",
        "archeaxis_ai_asset",
        "archeaxis_machine_evaluation",
        "archeaxis_machine_rubric",
    ] {
        if original_editor["attrs"].get(namespace).is_some() {
            return Err(bad(
                "authorization and machine governance documents are not portable imports",
            ));
        }
    }
    if hash(original_editor.to_string().as_bytes())
        != package.document["content_sha256"]
            .as_str()
            .ok_or(bad("missing editor hash"))?
    {
        return Err(bad("editor hash mismatch"));
    }
    crate::template_binding::validate_portable(&original_editor)?;
    let title = package.document["title"]
        .as_str()
        .ok_or(bad("missing title"))?;
    // Scope the caller's identity by the package digest, and separately bind it
    // in existing metadata so a retry cannot silently substitute another package.
    if request_id.is_empty()
        || request_id.len() > 96
        || !request_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(bad("invalid import request identity"));
    }
    let digest = hash(
        serde_json::to_vec(&package)
            .map_err(|_| bad("package serialization failed"))?
            .as_slice(),
    );
    let receipt_key = format!("portable_import_{request_id}");
    let target_id = format!("doc_req_{}", hash(receipt_key.as_bytes()));
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if tx
        .query_row(
            "SELECT document_id FROM documents WHERE document_id=?1",
            [&target_id],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .is_some()
    {
        let saved = document::read(&tx, &target_id, Some(1))?;
        let basis = &saved["revision_basis"]["portable_import"];
        if basis["package_sha256"] != digest {
            return Err(bad("import request already bound to another package"));
        }
        return Ok(
            json!({"schema":"archeaxis.document-package-import/v1","package_sha256":digest,"document":saved,"source_mapping":basis["source_mapping"],"historical_anchors":basis["historical_anchors"],"anchor_registration":"NOT_EXECUTED","knowledge_admission":"NOT_EXECUTED"}),
        );
    }
    let mut mapping = BTreeMap::new();
    for object in &package.objects {
        let outcome = source::import_source_tx(&tx, &object.bytes, &object.original_name, None)?;
        let id = match outcome {
            ImportOutcome::Imported { source_id, .. }
            | ImportOutcome::Duplicate { source_id, .. } => source_id,
        };
        mapping.insert(object.source_id.clone(), id);
    }
    let mut editor = original_editor;
    if let Some(visual) = &visual {
        visual.rebind(&tx, &mut editor, &mapping)?;
    }
    if let Some(relations) = editor
        .get_mut("attrs")
        .and_then(|attrs| attrs.get_mut("archeaxis_relations"))
        .and_then(|r| r.get_mut("relations"))
        .and_then(Value::as_array_mut)
    {
        for relation in relations {
            let reference = &mut relation["target"];
            let old = reference["source_id"]
                .as_str()
                .ok_or(bad("missing relation source identity"))?;
            reference["source_id"] = json!(
                mapping
                    .get(old)
                    .ok_or(bad("missing relation source mapping"))?
            );
        }
    }
    if let Some(research) = editor
        .get_mut("attrs")
        .and_then(|v| v.get_mut("archeaxis_research"))
    {
        fn remap(reference: &mut Value, mapping: &BTreeMap<String, String>) -> Result<(), Error> {
            if reference["kind"] == "source" {
                let old = reference["source_id"]
                    .as_str()
                    .ok_or(bad("missing research source identity"))?;
                reference["source_id"] = json!(
                    mapping
                        .get(old)
                        .ok_or(bad("missing research source mapping"))?
                );
            }
            Ok(())
        }
        if let Some(materials) = research.get_mut("materials").and_then(Value::as_array_mut) {
            for material in materials {
                // Captured source locations are historical in a new workspace.
                // Preserve the complete quote in the import receipt, without
                // minting a current Core anchor or losing its original identity.
                if let Some(quote) = research_quote(material) {
                    if !package.historical_anchors.iter().any(|other| {
                        ["kind", "material_id", "source_id", "citation"]
                            .iter()
                            .all(|key| other[*key] == quote[*key])
                    }) {
                        package.historical_anchors.push(quote);
                    }
                    material
                        .as_object_mut()
                        .ok_or(bad("invalid research material"))?
                        .remove("citation");
                }
                remap(&mut material["reference"], &mapping)?;
            }
        }
        for section in [
            "hypotheses",
            "methods",
            "experiments",
            "counterevidence",
            "unresolved",
        ] {
            if let Some(entries) = research.get_mut(section).and_then(Value::as_array_mut) {
                for entry in entries {
                    if let Some(references) =
                        entry.get_mut("references").and_then(Value::as_array_mut)
                    {
                        for reference in references {
                            remap(reference, &mapping)?;
                        }
                    }
                }
            }
        }
        if let Some(conclusions) = research
            .get_mut("conclusions")
            .and_then(Value::as_array_mut)
        {
            for entry in conclusions {
                for field in ["sources", "basis"] {
                    if let Some(references) = entry.get_mut(field).and_then(Value::as_array_mut) {
                        for reference in references {
                            remap(reference, &mapping)?;
                        }
                    }
                }
            }
        }
        if package.historical_anchors.len() > 5000 {
            return Err(bad("anchor budget exceeded"));
        }
    }
    if let Some(nodes) = editor
        .get_mut("attrs")
        .and_then(|v| v.get_mut("archeaxis_expression"))
        .and_then(|v| v.get_mut("nodes"))
        .and_then(Value::as_array_mut)
    {
        for node in nodes {
            if let Some(media) = node.get_mut("media").filter(|v| !v.is_null()) {
                let old = media["source_id"]
                    .as_str()
                    .ok_or(bad("missing media identity"))?;
                media["source_id"] = json!(mapping.get(old).ok_or(bad("missing source mapping"))?);
            }
        }
    }
    let source = package.document["source_id"]
        .as_str()
        .map(|old| {
            mapping
                .get(old)
                .cloned()
                .ok_or(bad("missing source mapping"))
        })
        .transpose()?;
    let revision = package.document["source_revision"].as_str();
    let mut basis = json!({"portable_import":{"package_sha256":digest,"source_mapping":mapping,"historical_anchors":package.historical_anchors,"origin_document":{"document_id":package.document["document_id"],"version":package.document["version"],"source_id":package.document["source_id"],"source_revision":package.document["source_revision"],"content_sha256":package.document["content_sha256"]}}});
    if !hits.is_empty() {
        basis["portable_import"]["public_hit_locators_checked"] = json!(true);
    }
    let saved = document::create_portable_tx(
        &tx,
        source.as_deref(),
        revision,
        title,
        editor,
        &receipt_key,
        basis,
    )?;
    let receipt = json!({"schema":"archeaxis.document-package-import/v1","package_sha256":digest,"document":saved,"source_mapping":mapping,"historical_anchors":package.historical_anchors,"anchor_registration":"NOT_EXECUTED","knowledge_admission":"NOT_EXECUTED"});
    tx.commit()?;
    Ok(receipt)
}
