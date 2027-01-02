//! Bounded native editing commands over the existing single-writer Store.
use crate::AppState;
use archeaxis_domain::document;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use base64::Engine;
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ExportQuery {
    format: String,
    #[serde(default)]
    include_bound_files: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PackageExportQuery {
    version: Option<i64>,
}

pub(crate) async fn package_export(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<PackageExportQuery>,
) -> Response {
    crate::with_store(
        state,
        move |conn| match archeaxis_domain::portable_document::export_version(
            conn,
            &id,
            query.version,
        ) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        },
    )
    .await
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PackageImport {
    request_id: String,
    package: archeaxis_domain::portable_document::Package,
}
pub(crate) async fn package_import(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<PackageImport>,
) -> Response {
    if !human(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    crate::with_store(
        state,
        move |conn| match archeaxis_domain::portable_document::import(
            conn,
            body.package,
            &body.request_id,
        ) {
            Ok(value) => (StatusCode::CREATED, Json(value)).into_response(),
            Err(error) => failure(error),
        },
    )
    .await
}

fn research_records(
    conn: &rusqlite::Connection,
    document_id: &str,
    materials: &[Value],
    markdown: &mut String,
) -> Result<(), document::Error> {
    let evidence = archeaxis_domain::portable_document::document_research_evidence(
        conn,
        document_id,
        materials,
    )?;
    for material in materials {
        let reference = &material["reference"];
        let mut record = json!({"material_id":material["id"],"reference":reference});
        if let (Some(id), Some(hash)) = (
            reference["source_id"].as_str(),
            reference["sha256"].as_str(),
        ) {
            if let Some(citation) = material.get("citation").filter(|c| !c.is_null()) {
                record["citation"] = citation.clone();
                if let Some(anchor) = citation["anchor_id"].as_str()
                    && let Some((source, revision, position)) =
                        archeaxis_domain::anchor::get_anchor(conn, anchor)?
                    && source == id
                    && revision == hash
                {
                    record["position"] = serde_json::from_str(&position).unwrap_or(Value::Null);
                }
            }
            if let Some(material_id) = material["id"].as_str()
                && let Some(history) = evidence
                    .historical_citations
                    .get(&(material_id.to_owned(), hash.to_owned()))
            {
                record["historical_citations"] = json!(history);
            }
            if let Some(link) = evidence.links.get(hash) {
                let url = link.selection.url();
                record["upstream_locator"] = json!(link.selection.locator());
                record["upstream_provenance"] = json!(link.provenance);
                let raw_id: String = conn.query_row(
                    "SELECT source_id FROM sources WHERE sha256=?1",
                    [&link.selection.raw_sha256],
                    |row| row.get(0),
                )?;
                record["raw_reference"] =
                    json!({"kind":"source","source_id":raw_id,"sha256":link.selection.raw_sha256});
                // CommonMark autolinks must stay within one pair of angle brackets.
                if url.starts_with("https://")
                    && !url.chars().any(|c| {
                        c.is_whitespace() || c.is_control() || matches!(c, '<' | '>' | '\\')
                    })
                {
                    markdown.push_str(&format!("\n<{}>\n", url));
                    record["upstream_url"] = json!(url);
                }
            }
        }
        markdown.push_str(&format!("\n    {record}\n"));
    }
    Ok(())
}

pub(crate) async fn export(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<ExportQuery>,
) -> Response {
    if !matches!(query.format.as_str(), "markdown" | "obsidian" | "canvas") {
        return failure(document::Error::Invalid(
            "format must be markdown, obsidian or canvas",
        ));
    }
    if query.include_bound_files && query.format == "obsidian" {
        return failure(document::Error::Invalid(
            "bound files require markdown or canvas format",
        ));
    }
    crate::with_store(state, move |conn| {
        let snapshot = match document::read(conn,&id,None) {Ok(value)=>value,Err(error)=>return failure(error)};
        if query.format=="canvas" {
            let export = if query.include_bound_files {
                archeaxis_domain::canvas_export::export_with_bound_files
            } else {
                archeaxis_domain::canvas_export::export
            };
            return match export(conn,&snapshot) {
                Ok(value)=>Json(value).into_response(),Err(error)=>failure(error),
            };
        }
        let anchors = (|| -> rusqlite::Result<Vec<Value>> {
            let mut stmt=conn.prepare("SELECT anchor_id,source_revision,position FROM anchors WHERE source_id=?1 ORDER BY anchor_id")?;
            stmt.query_map([snapshot["source_id"].as_str()],|r|Ok(json!({"anchor_id":r.get::<_,String>(0)?,"source_revision":r.get::<_,String>(1)?,"position":r.get::<_,String>(2)?})))?.collect()
        })();
        let anchors=match anchors {Ok(value)=>value,Err(error)=>return failure(error.into())};
        let projection=snapshot["text_projection"].as_str().unwrap();
        use sha2::{Digest,Sha256};
        let projection_sha256=format!("{:x}",Sha256::digest(projection.as_bytes()));
        // A second YAML header would turn the original tags/properties into body text.
        // Existing source identity is also retained below and in the manifest.
        let has_frontmatter = projection.trim_start_matches('\u{feff}').starts_with("---\n")
            || projection.trim_start_matches('\u{feff}').starts_with("---\r\n");
        let mut markdown=if query.format=="obsidian" && !has_frontmatter {format!("---\narcheaxis_document: {}\narcheaxis_version: {}\narcheaxis_source_revision: {}\n---\n\n",serde_json::to_string(&id).unwrap(),snapshot["version"],snapshot["source_revision"])} else {String::new()};
        markdown.push_str(projection);
        let materials = snapshot["editor_json"]["attrs"]["archeaxis_research"]["materials"]
            .as_array().filter(|items| query.format == "markdown" && !items.is_empty());
        let source_record=if materials.is_some() && snapshot["source_id"].is_null() {
            json!({"document_id":id,"version":snapshot["version"],"content_sha256":snapshot["content_sha256"]})
        } else { json!({"source_id":snapshot["source_id"],"source_revision":snapshot["source_revision"]}) };
        markdown.push_str(&format!("\n\n## Source identity\n\n    {}\n\n## Evidence records\n",serde_json::to_string(&source_record).unwrap()));
        for anchor in &anchors { markdown.push_str(&format!("\n    {}\n",serde_json::to_string(anchor).unwrap())); }
        let mut loss=json!([{"code":"markdown_projection","message":"Markdown contains a text projection; structured and unknown nodes are preserved in manifest.json"},{"code":"external_navigation_unavailable","message":"Source identity, revision and anchor positions are preserved as metadata; no external navigation handler is registered, so these records do not provide clickable navigation to original sources"}]);
        if let Some(materials) = materials {
            if let Err(error) = research_records(conn, &id, materials, &mut markdown) { return failure(error); }
            loss[1] = json!({"code":"research_navigation_limits","message":"Public links identify the registered search result or the imported historical result named in upstream_provenance. Source hashes, captured quotes and local anchors identify the saved evidence; local anchors are not public URLs."});
        }
        loss.as_array_mut().unwrap().push(json!({"code":"metadata_projection_limits","message":"Original leading Markdown frontmatter remains first. Rich-text code/links and unsupported nodes may lose tag context in the text projection; exact editor JSON and derived metadata remain in manifest.json. This is not an external application roundtrip qualification.","status":snapshot["metadata_status"],"issues":snapshot["metadata_issues"]}));
        let expression = snapshot["editor_json"]["attrs"].get("archeaxis_expression");
        if expression.is_some() {
            loss.as_array_mut().unwrap().push(json!({"code":"expression_media_reference_only","message":"The expression layout and immutable media references are preserved in the snapshot; referenced CAS media bytes are not packaged. Use a verified workspace archive for full recovery."}));
            loss.as_array_mut().unwrap().push(json!({"code":"expression_engine_not_executed","message":"Animation, simulation and spatial metadata are inert declarations; no engine execution is included."}));
        }
        let markdown_sha256=format!("{:x}",Sha256::digest(markdown.as_bytes()));
        let mut manifest=json!({"schema":"archeaxis-document-export-1","document":snapshot,"anchors":anchors,"projection_sha256":projection_sha256,"markdown_sha256":markdown_sha256,"loss":loss});
        if let Some(collection)=archeaxis_domain::collection::export_metadata(&snapshot["editor_json"]) {
            manifest["collection_export"]=collection;
        }
        if let Some(expression) = expression {
            let references: Vec<Value> = expression["nodes"].as_array().map(|nodes| nodes.iter().filter_map(|node| node.get("media").filter(|media| !media.is_null()).cloned()).collect()).unwrap_or_default();
            manifest["expression_export"] = json!({"document_id":id,"version":manifest["document"]["version"],"content_sha256":manifest["document"]["content_sha256"],"media_packaging":"reference_only","media_references":references,"engine_execution":"NOT_EXECUTED"});
        }
        let resources = query.include_bound_files.then(|| {
            archeaxis_domain::markdown_export::include_attachments(conn, &snapshot, projection, &mut manifest)
        });
        let mut exported = json!({"document_id":id,"version":manifest["document"]["version"],"format":query.format,"source_revision":manifest["document"]["source_revision"],"projection_sha256":projection_sha256,"files":[{"path":"document.md","media_type":"text/markdown","content":markdown},{"path":"manifest.json","media_type":"application/json","content":serde_json::to_string_pretty(&manifest).unwrap()}]});
        if let Some(resources) = resources {
            exported["resources"] = resources;
        }
        Json(exported).into_response()
    }).await
}

pub(crate) fn failure(error: document::Error) -> Response {
    match error {
        document::Error::Invalid(message) => (StatusCode::BAD_REQUEST,Json(json!({"code":"AAK-DOC-001","message":message}))).into_response(),
        document::Error::NotFound => (StatusCode::NOT_FOUND,Json(json!({"code":"AAK-DOC-002","message":"document or version not found"}))).into_response(),
        document::Error::Conflict(version) => (StatusCode::CONFLICT,Json(json!({"code":"AAK-DOC-003","current_version":version,"message":"saved document version changed"}))).into_response(),
        document::Error::Sql(error) => (StatusCode::INTERNAL_SERVER_ERROR,error.to_string()).into_response(),
    }
}

fn human(headers: &HeaderMap) -> bool {
    crate::request_actor(headers) == Ok("human")
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Create {
    create_request_id: Option<String>,
    source_id: Option<String>,
    source_revision: Option<String>,
    title: String,
    editor_json: Value,
    relation_intent: Option<archeaxis_domain::relation_provenance::RelationIntent>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Save {
    expected_version: i64,
    editor_json: Value,
    revision_basis: Option<Value>,
    relation_intent: Option<archeaxis_domain::relation_provenance::RelationIntent>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Restore {
    expected_version: i64,
    restore_version: i64,
}

pub(crate) async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Create>,
) -> Response {
    if !human(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    crate::with_store(
        state,
        move |conn| match document::create_optional_with_relation_intent(
            conn,
            body.source_id.as_deref(),
            body.source_revision.as_deref(),
            &body.title,
            body.editor_json,
            body.create_request_id.as_deref(),
            body.relation_intent.as_ref(),
        ) {
            Ok(value) => (StatusCode::CREATED, Json(value)).into_response(),
            Err(error) => failure(error),
        },
    )
    .await
}
pub(crate) async fn save(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Save>,
) -> Response {
    if !human(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    crate::with_store(
        state,
        move |conn| match document::save_with_relation_intent(
            conn,
            &id,
            body.expected_version,
            body.editor_json,
            body.revision_basis,
            body.relation_intent.as_ref(),
        ) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        },
    )
    .await
}
pub(crate) async fn restore(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Restore>,
) -> Response {
    if !human(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    crate::with_store(state, move |conn| {
        match document::restore(conn, &id, body.expected_version, body.restore_version) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        }
    })
    .await
}
pub(crate) async fn read(State(state): State<AppState>, Path(id): Path<String>) -> Response {
    crate::with_store(state, move |conn| {
        let mut value = match document::read(conn, &id, None) {
            Ok(value) => value,
            Err(error) => return failure(error),
        };
        // A restored document retains its original bytes and "granted" flag. Only the
        // current GET carries the additional read-only, workspace-bound observation.
        if value["editor_json"]["attrs"]["archeaxis_context_grant"].is_object() {
            use archeaxis_domain::ui_state::existing_workspace_id;
            use archeaxis_store_sqlite::authorization_fence::{
                authorization_epoch, grant_is_fenced,
            };
            let (Ok(workspace), Ok(epoch), Ok(fenced)) = (
                existing_workspace_id(conn),
                authorization_epoch(conn),
                grant_is_fenced(conn, &id),
            ) else {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"code":"CONTEXT_ACCESS_UNAVAILABLE"})),
                )
                    .into_response();
            };
            value["context_grant_access"] = json!({
                "workspace_id": workspace,
                "restore_epoch": epoch.as_deref().unwrap_or("initial"),
                "fenced": fenced
            });
        }
        Json(value).into_response()
    })
    .await
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RelationsQuery {
    version: Option<i64>,
    cursor: Option<String>,
    #[serde(default)]
    provenance: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CollectionQuery {
    view_id: String,
    version: Option<i64>,
    offset: Option<usize>,
    limit: Option<usize>,
}
pub(crate) async fn collection(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<CollectionQuery>,
) -> Response {
    if query.version.is_some_and(|v| v < 1) {
        return failure(document::Error::Invalid(
            "collection version must be positive",
        ));
    }
    crate::with_store(
        state,
        move |conn| match archeaxis_domain::collection::query(
            conn,
            &id,
            query.version,
            &query.view_id,
            query.offset.unwrap_or(0),
            query.limit.unwrap_or(20),
        ) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        },
    )
    .await
}
pub(crate) async fn relations(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<RelationsQuery>,
) -> Response {
    if query.version.is_some_and(|v| v < 1) {
        return failure(document::Error::Invalid(
            "relation center version must be positive",
        ));
    }
    crate::with_store(state, move |conn| {
        match archeaxis_domain::relation_projection::query_with_provenance(
            conn,
            &id,
            query.version,
            query.cursor.as_deref(),
            query.provenance,
        ) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        }
    })
    .await
}
pub(crate) async fn version(
    State(state): State<AppState>,
    Path((id, version)): Path<(String, i64)>,
) -> Response {
    crate::with_store(state, move |conn| {
        match document::read(conn, &id, Some(version)) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        }
    })
    .await
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ListQuery {
    cursor: Option<String>,
    #[serde(default)]
    include_research: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CursorWire {
    v: u8,
    watermark_rowid: i64,
    snapshot_count: i64,
    after_created_at: String,
    after_document_id: String,
}

fn decode_cursor(encoded: &str) -> Result<document::ListCursor, document::Error> {
    let invalid = || document::Error::Invalid("invalid document cursor");
    if encoded.is_empty()
        || encoded.len() > 1024
        || !encoded
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(invalid());
    }
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(encoded)
        .map_err(|_| invalid())?;
    if bytes.len() > 768 {
        return Err(invalid());
    }
    let value: CursorWire = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
    if value.v != 1
        || value.watermark_rowid < 1
        || value.snapshot_count < 1
        || value.after_created_at.is_empty()
        || value.after_created_at.len() > 64
        || value.after_created_at.chars().any(char::is_control)
        || value.after_document_id.is_empty()
        || value.after_document_id.len() > 128
        || !value
            .after_document_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(invalid());
    }
    Ok(document::ListCursor {
        v: value.v,
        watermark_rowid: value.watermark_rowid,
        snapshot_count: value.snapshot_count,
        after_created_at: value.after_created_at,
        after_document_id: value.after_document_id,
    })
}

pub(crate) async fn list(
    State(state): State<AppState>,
    Query(query): Query<ListQuery>,
) -> Response {
    let cursor = match query.cursor.as_deref().map(decode_cursor).transpose() {
        Ok(value) => value,
        Err(error) => return failure(error),
    };
    crate::with_store(state, move |conn| match document::list_page_with_research(conn,cursor,query.include_research) {
        Ok((documents,next,count)) => {
            let next_cursor = next.map(|value|base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(serde_json::to_vec(&json!({"v":value.v,"watermark_rowid":value.watermark_rowid,"snapshot_count":value.snapshot_count,"after_created_at":value.after_created_at,"after_document_id":value.after_document_id})).unwrap()));
            Json(json!({"documents":documents,"next_cursor":next_cursor,"snapshot_count":count})).into_response()
        },
        Err(error) => failure(error),
    })
    .await
}

pub(crate) async fn source(State(state): State<AppState>, Path(id): Path<String>) -> Response {
    crate::with_store(state, move |conn| {
        let row = conn.query_row(
            "SELECT source_id,sha256,original_name,imported_at FROM sources WHERE source_id=?1",
            [&id], |r| Ok(json!({"source_id":r.get::<_,String>(0)?,"source_revision":r.get::<_,String>(1)?,
                "sha256":r.get::<_,String>(1)?,"original_name":r.get::<_,String>(2)?,"imported_at":r.get::<_,String>(3)?})),
        ).optional();
        match row {
            Ok(Some(value)) => Json(value).into_response(),
            Ok(None) => failure(document::Error::NotFound),
            Err(error) => failure(error.into()),
        }
    }).await
}

pub(crate) async fn sources(State(state): State<AppState>) -> Response {
    crate::with_store(state,move |conn| {
        let rows = (|| -> rusqlite::Result<Vec<Value>> {
            let mut stmt = conn.prepare("SELECT source_id,sha256,original_name,imported_at FROM sources ORDER BY imported_at DESC,source_id LIMIT 500")?;
            stmt.query_map([],|r|Ok(json!({"source_id":r.get::<_,String>(0)?,"source_revision":r.get::<_,String>(1)?,
                "sha256":r.get::<_,String>(1)?,"original_name":r.get::<_,String>(2)?,"imported_at":r.get::<_,String>(3)?})))?.collect()
        })();
        match rows { Ok(rows)=>Json(json!({"sources":rows})).into_response(),Err(error)=>failure(error.into()) }
    }).await
}

pub(crate) async fn anchors(State(state): State<AppState>, Path(id): Path<String>) -> Response {
    crate::with_store(state,move |conn| {
        let result = (|| -> rusqlite::Result<Vec<Value>> {
            let mut stmt = conn.prepare("SELECT a.anchor_id,a.source_revision,a.position,s.sha256 FROM anchors a JOIN sources s ON s.source_id=a.source_id WHERE a.source_id=?1 ORDER BY a.created_at,a.anchor_id LIMIT 500")?;
            stmt.query_map([&id],|r| {
                let revision:String = r.get(1)?;
                let digest:String = r.get(3)?;
                let position:String = r.get(2)?;
                let locator:Value = serde_json::from_str(&position).unwrap_or(Value::Null);
                Ok(json!({"anchor_id":r.get::<_,String>(0)?,"source_id":id,"source_revision":revision,
                    "position":position,"checksum":locator.get("checksum"),"location_status":if revision!=digest {"revision_mismatch"} else if locator["location_status"]=="located" {"located"} else {"unverified"}}))
            })?.collect()
        })();
        match result { Ok(rows)=>Json(json!({"anchors":rows})).into_response(),Err(error)=>failure(error.into()) }
    }).await
}

pub(crate) async fn original(State(state): State<AppState>, Path(id): Path<String>) -> Response {
    crate::with_store(state, move |conn| {
        let result = (|| -> Result<(String, String, Vec<u8>), document::Error> {
            let row: Option<(String, String)> = conn
                .query_row(
                    "SELECT sha256,original_name FROM sources WHERE source_id=?1",
                    [&id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let (digest, name) = row.ok_or(document::Error::NotFound)?;
            let bytes = archeaxis_store_sqlite::raw_objects::read(conn, &digest)?;
            Ok((digest, name, bytes))
        })();
        match result {
            Ok((digest, name, bytes)) => {
                let mime = archeaxis_application::attempts::media_type_for_name(&name)
                    .unwrap_or("application/octet-stream");
                Json(
                    json!({"source_id":id,"name":name,"media_type":mime,"sha256":digest,
                    "content_base64":base64::engine::general_purpose::STANDARD.encode(bytes)}),
                )
                .into_response()
            }
            Err(error) => failure(error),
        }
    })
    .await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CheckQuery {
    version: Option<i64>,
    offset: Option<i64>,
}
pub(crate) async fn checks(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<CheckQuery>,
) -> Response {
    crate::with_store(state, move |conn| {
        match document::checks_page(conn, &id, query.version, query.offset.unwrap_or(0)) {
            Ok(value) => Json(value).into_response(),
            Err(error) => failure(error),
        }
    })
    .await
}
pub(crate) async fn record_check(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<CheckBody>,
) -> Response {
    let actor = match crate::request_actor(&headers) {
        Ok(actor) => actor,
        Err(status) => return status.into_response(),
    };
    if body.provider_mode == "manual" && actor != "human" {
        return StatusCode::FORBIDDEN.into_response();
    }
    crate::with_store(state, move |conn| {
        match document::record_check(
            conn,
            &id,
            actor,
            document::CheckInput {
                local_only: body.local_only,
                search_query: body.search_query,
                version: body.version,
                dimension: body.dimension,
                provider_mode: body.provider_mode,
                status: body.status,
                source_id: body.source_id,
                source_revision: body.source_revision,
                position: body.position,
                recognition_job_id: body.recognition_job_id,
                recognition_result_sha256: body.recognition_result_sha256,
                basis: body.basis,
                reason: body.reason,
            },
        ) {
            Ok(value) => (StatusCode::CREATED, Json(value)).into_response(),
            Err(error) => failure(error),
        }
    })
    .await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CheckBody {
    local_only: Option<bool>,
    search_query: Option<String>,
    version: i64,
    dimension: String,
    provider_mode: String,
    status: Option<String>,
    source_id: Option<String>,
    source_revision: Option<String>,
    position: Option<Value>,
    recognition_job_id: Option<String>,
    recognition_result_sha256: Option<String>,
    basis: Option<String>,
    reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CheckExecuteBody {
    withdraw: Option<bool>,
    selected_text: Option<String>,
    preview: Option<bool>,
    confirmed_egress_sha256: Option<String>,
    check_id: String,
    expected_content_sha256: String,
    retry_of_task_id: Option<String>,
}
pub(crate) async fn execute_check(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<CheckExecuteBody>,
) -> Response {
    match crate::request_actor(&headers) {
        Ok("human") => {}
        Ok(_) => return StatusCode::FORBIDDEN.into_response(),
        Err(status) => return status.into_response(),
    }
    if body.withdraw == Some(true) {
        if body.preview == Some(true)
            || body.confirmed_egress_sha256.is_some()
            || body.selected_text.is_some()
            || body.retry_of_task_id.is_some()
        {
            return StatusCode::BAD_REQUEST.into_response();
        }
        return crate::with_store(state, move |conn| {
            match document::withdraw_check_request(
                conn,
                &id,
                &body.check_id,
                &body.expected_content_sha256,
            ) {
                Ok(event) => Json(event).into_response(),
                Err(error) => failure(error),
            }
        })
        .await;
    }
    if body.preview == Some(true) {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    crate::with_store(
        state,
        move |conn| match document::execute_check_unconfigured(
            conn,
            &id,
            &body.check_id,
            &body.expected_content_sha256,
            body.retry_of_task_id.as_deref(),
        ) {
            Ok(value) => (StatusCode::CREATED, Json(value)).into_response(),
            Err(error) => failure(error),
        },
    )
    .await
}

pub(crate) async fn execute_runtime_check(
    executor: archeaxis_application::executor::Executor,
    id: String,
    headers: HeaderMap,
    body: CheckExecuteBody,
) -> Response {
    match crate::request_actor(&headers) {
        Ok("human") => {}
        Ok(_) => return StatusCode::FORBIDDEN.into_response(),
        Err(status) => return status.into_response(),
    }
    if body.withdraw == Some(true) {
        return execute_check(
            State(executor.store().clone()),
            Path(id),
            headers,
            Json(body),
        )
        .await;
    }
    // Saved P19 settings, not a task-supplied model or launch fallback, own
    // this execution. Keep legacy launch behavior only before first save.
    let selected = match executor
        .store()
        .submit_wait(|conn| archeaxis_domain::model_configuration::selected_document_check(conn))
        .await
    {
        Ok(Ok(value)) => value,
        Ok(Err(rusqlite::Error::InvalidParameterName(code))) => {
            return (StatusCode::CONFLICT, Json(json!({"error":code}))).into_response();
        }
        _ => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"error":"MODEL_CONFIGURATION_UNAVAILABLE"})),
            )
                .into_response();
        }
    };
    let configured = selected
        .as_ref()
        .and_then(|resolved| resolved.document_check_configuration());
    let configured_runtime = configured.as_ref().and_then(|value| {
        let mut wire = value.clone();
        wire.as_object_mut()?.remove("model_selection");
        serde_json::from_value::<archeaxis_application::executor::DocumentCheckConfig>(wire).ok()
    });
    if selected.is_some() && configured_runtime.is_none() {
        return (
            StatusCode::CONFLICT,
            Json(json!({"error":"MODEL_DOCUMENT_CHECK_UNSUPPORTED"})),
        )
            .into_response();
    }
    let runtime_config = if selected.is_some() {
        configured_runtime
    } else {
        executor.document_check_config()
    };
    let Some(config) = runtime_config else {
        if body.preview == Some(true) {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        }
        if let Some(reason) = executor.document_check_config_error() {
            let result = executor
                .store()
                .submit_wait(move |conn| {
                    let execution = document::begin_check(
                        conn,
                        &id,
                        &body.check_id,
                        &body.expected_content_sha256,
                        body.retry_of_task_id.as_deref(),
                    )?;
                    let failed = document::failed_check_response(&execution.running, &reason);
                    document::finish_check(
                        conn,
                        &execution.running,
                        &failed,
                        "not_configured",
                        "not_configured",
                    )
                })
                .await;
            return match result {
                Ok(Ok(value)) => (StatusCode::CREATED, Json(value)).into_response(),
                Ok(Err(error)) => failure(error),
                Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
            };
        }
        return execute_check(
            State(executor.store().clone()),
            Path(id),
            headers,
            Json(body),
        )
        .await;
    };
    let document_id = id.clone();
    let config_value = configured.unwrap_or_else(|| serde_json::to_value(&config).unwrap());
    if body.preview == Some(true) {
        let value = config_value.clone();
        return crate::with_store(executor.store().clone(), move |conn| {
            match document::preview_check_egress(
                conn,
                &id,
                &body.check_id,
                &body.expected_content_sha256,
                &value,
                body.selected_text.as_deref(),
            ) {
                Ok(plan) => Json(plan).into_response(),
                Err(error) => failure(error),
            }
        })
        .await;
    }
    let attempt_configuration = config_value.clone();
    let attempt = executor
        .store()
        .submit_wait(move |conn| {
            let plan = match document::preview_check_egress(
                conn,
                &document_id,
                &body.check_id,
                &body.expected_content_sha256,
                &attempt_configuration,
                body.selected_text.as_deref(),
            ) {
                Ok(plan) => plan,
                Err(document::Error::Invalid("cloud snapshot exceeds bound")) => {
                    return document::begin_check(
                        conn,
                        &document_id,
                        &body.check_id,
                        &body.expected_content_sha256,
                        body.retry_of_task_id.as_deref(),
                    );
                }
                Err(error) => return Err(error),
            };
            if body.confirmed_egress_sha256.as_deref() != plan["egress_sha256"].as_str() {
                return Err(document::Error::Invalid(
                    "explicit matching egress confirmation required",
                ));
            }
            let execution = document::begin_confirmed_check(
                conn,
                &document_id,
                &body.check_id,
                &body.expected_content_sha256,
                body.retry_of_task_id.as_deref(),
                &plan,
            )?;
            Ok(execution)
        })
        .await;
    let attempt = match attempt {
        Ok(Ok(value)) => value,
        Ok(Err(error)) => return failure(error),
        Err(_) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
    };
    let preparation_error = attempt.preparation_error;
    let mut request = json!({"schema":"archeaxis.document-check.request/v1","text":attempt.text,"config":config_value,"recognition":attempt.recognition,"original":null,"search_query":attempt.running["search_query"],"egress_sha256":attempt.running["egress_sha256"]});
    for key in [
        "attempt_id",
        "request_check_id",
        "document_id",
        "version",
        "content_sha256",
        "dimension",
    ] {
        request[key] = attempt.running[key].clone();
    }
    if let Some((name, digest, bytes)) = attempt.original {
        request["original"] = json!({"media_type":archeaxis_application::attempts::media_type_for_name(&name).unwrap_or("application/octet-stream"),"sha256":digest,"content_base64":base64::engine::general_purpose::STANDARD.encode(bytes)});
    }
    let running = attempt.running;
    let response = if let Some(reason) = preparation_error {
        document::failed_check_response(&running, reason)
    } else {
        match executor.document_check(request).await {
            Ok(value) => value,
            Err(reason) => document::failed_check_response(&running, &reason),
        }
    };
    let result = executor
        .store()
        .submit_wait(move |conn| {
            match document::finish_check(conn, &running, &response, &config.provider, &config.model)
            {
                Ok(value) => Ok(value),
                Err(document::Error::Invalid(reason)) => {
                    let reason = if matches!(
                        reason,
                        "model_configuration_changed" | "model_identity_mismatch"
                    ) {
                        reason
                    } else {
                        "invalid_worker_response"
                    };
                    let failed = document::failed_check_response(&running, reason);
                    document::finish_check(conn, &running, &failed, &config.provider, &config.model)
                }
                Err(error) => Err(error),
            }
        })
        .await;
    match result {
        Ok(Ok(value)) => (StatusCode::CREATED, Json(value)).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}
