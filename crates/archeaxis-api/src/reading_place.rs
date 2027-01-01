//! Explicit, human-only reading bookmark. Not part of route changes or UI autosave.
use crate::{AppState, pdf_locator, request_actor, verify_anchor_location, with_store};
use archeaxis_domain::{document, ui_state};
use archeaxis_store_sqlite::raw_objects;
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const KEY: &str = "reading_place_v1";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, tag = "kind", rename_all = "snake_case")]
enum Place {
    Source {
        source_id: String,
        source_revision: String,
        anchor_id: Option<String>,
    },
    // A page is a reading bookmark, not a line anchor or a quote.
    PdfPage {
        source_id: String,
        source_revision: String,
        page: u32,
    },
    Document {
        document_id: String,
        version: i64,
        content_sha256: String,
        block_id: Option<String>,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Write {
    workspace_id: String,
    restore_epoch: String,
    expected_revision: i64,
    place: Place,
}

#[derive(Deserialize, Serialize)]
struct Saved {
    workspace_id: String,
    restore_epoch: String,
    revision: i64,
    saved_at: String,
    place: Place,
    locator: Option<Value>,
}

type Validation = Result<Option<Value>, &'static str>;

// Only return fields the corresponding Core verifier actually checked. Do not
// project client-supplied page labels, quotes or arbitrary anchor metadata.
pub(crate) fn locator(position: &Value) -> Option<Value> {
    let fields: &[&str] = match position["type"].as_str()? {
        "text" if position["start"].as_u64()? < position["end"].as_u64()? => &["start", "end"],
        "time" if position["start_ms"].as_u64()? < position["end_ms"].as_u64()? => &[
            "job_id",
            "attempt",
            "cue_index",
            "start_ms",
            "end_ms",
            "result_sha256",
        ],
        "pdf_line" => &[
            "job_id",
            "attempt",
            "kind",
            "path",
            "char_start",
            "char_end",
            "result_sha256",
        ],
        "format_location" if position["kind"] == "odf_table_cell" => {
            let (sheet, cell) = position["path"].as_str()?.rsplit_once("/r")?;
            let (row, col) = cell.split_once('c')?;
            if sheet.trim().is_empty()
                || [row, col].iter().any(|n| {
                    !n.bytes().all(|b| b.is_ascii_digit())
                        || n.starts_with('0')
                        || n.parse::<u32>().is_err()
                })
            {
                return None;
            }
            &["job_id", "attempt", "kind", "path"]
        }
        _ => return None,
    };
    let mut result = json!({"type": position["type"], "checksum": position["checksum"]});
    for &key in fields {
        result[key] = position.get(key)?.clone();
    }
    Some(result)
}


// The source revision is its raw SHA. A PDFium receipt gives the complete page
// count; the rendered OCR child list is deliberately not a page inventory.
fn pdf_page_count(conn: &Connection, source_id: &str, revision: &str) -> Result<u32, &'static str> {
    let sha: String = conn
        .query_row("SELECT sha256 FROM sources WHERE source_id=?1", [source_id], |r| r.get(0))
        .map_err(|_| "source_unavailable")?;
    if sha != revision {
        return Err("version_unavailable");
    }
    raw_objects::read_bounded(conn, &sha, 64 * 1024 * 1024)
        .map_err(|_| "source_unavailable")?;
    pdf_locator::page_count(conn, source_id, &sha).ok_or("locator_invalid")
}

fn validate(conn: &Connection, place: &Place) -> Validation {
    match place {
        Place::Source {
            source_id,
            source_revision,
            anchor_id,
        } => {
            let sha: String = conn
                .query_row(
                    "SELECT sha256 FROM sources WHERE source_id=?1",
                    [source_id],
                    |r| r.get(0),
                )
                .map_err(|_| "source_unavailable")?;
            if sha != *source_revision {
                return Err("version_unavailable");
            }
            raw_objects::read_bounded(conn, &sha, 64 * 1024 * 1024)
                .map_err(|_| "source_unavailable")?;
            let Some(anchor_id) = anchor_id else {
                return Ok(None);
            };
            let raw: String = conn.query_row(
                "SELECT position FROM anchors WHERE anchor_id=?1 AND source_id=?2 AND source_revision=?3",
                params![anchor_id,source_id,sha], |r|r.get(0)).map_err(|_| "locator_invalid")?;
            let p: Value = serde_json::from_str(&raw).map_err(|_| "locator_invalid")?;
            let checksum = p["checksum"].as_str().ok_or("locator_invalid")?;
            let normalized = locator(&p).ok_or("locator_invalid")?;
            if p["location_status"] != "located"
                || verify_anchor_location(conn, source_id, &sha, &p, checksum) != Some(true)
            {
                return Err("locator_invalid");
            }
            Ok(Some(normalized))
        }
        Place::PdfPage { source_id, source_revision, page } => {
            let page_count = pdf_page_count(conn, source_id, source_revision)?;
            if *page == 0 || *page > page_count {
                return Err("locator_invalid");
            }
            Ok(Some(json!({"type":"pdf_page","source_revision":source_revision,
                "page":page,"page_count":page_count})))
        }
        Place::Document {
            document_id,
            version,
            content_sha256,
            block_id,
        } => {
            let doc = document::read_verified(conn, document_id, Some(*version))
                .map_err(|_| "version_unavailable")?;
            if doc["content_sha256"].as_str() != Some(content_sha256.as_str()) {
                return Err("version_unavailable");
            }
            let Some(id) = block_id else { return Ok(None) };
            let blocks = doc["blocks"].as_array().ok_or("locator_invalid")?;
            let index = blocks
                .iter()
                .filter(|b| {
                    b["kind"] == "paragraph"
                        && b["text_projection"]
                            .as_str()
                            .is_some_and(crate::has_anchor_text)
                })
                .position(|b| b["block_id"].as_str() == Some(id.as_str()))
                .ok_or("locator_invalid")?;
            Ok(Some(
                json!({"type":"paragraph","block_id":id,"paragraph":index+1}),
            ))
        }
    }
}

fn reply(conn: &mut Connection, input: Option<Write>) -> rusqlite::Result<Response> {
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let workspace = ui_state::workspace_id(&tx).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let epoch =
        ui_state::machine_execution_epoch(&tx).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let raw: Option<String> = tx
        .query_row(
            "SELECT value FROM workspace_meta WHERE key=?1",
            [KEY],
            |r| r.get(0),
        )
        .optional()?;
    let mut saved = raw
        .map(|text| serde_json::from_str::<Saved>(&text))
        .transpose()
        .map_err(|_| rusqlite::Error::InvalidQuery)?
        .filter(|s| s.workspace_id == workspace && s.restore_epoch == epoch);
    let revision = saved.as_ref().map_or(0, |s| s.revision);
    if let Some(request) = input {
        if request.workspace_id != workspace
            || request.restore_epoch != epoch
            || request.expected_revision != revision
        {
            return Ok((
                StatusCode::CONFLICT,
                Json(json!({"error":"reading_place_conflict"})),
            )
                .into_response());
        }
        let locator = match validate(&tx, &request.place) {
            Ok(value) => value,
            Err(reason) => {
                return Ok((
                    StatusCode::UNPROCESSABLE_ENTITY,
                    Json(json!({"error":reason})),
                )
                    .into_response());
            }
        };
        let record = Saved {
            workspace_id: workspace.clone(),
            restore_epoch: epoch.clone(),
            revision: revision
                .checked_add(1)
                .ok_or(rusqlite::Error::InvalidQuery)?,
            saved_at: tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
                r.get(0)
            })?,
            place: request.place,
            locator,
        };
        let data = serde_json::to_string(&record).map_err(|_| rusqlite::Error::InvalidQuery)?;
        tx.execute("INSERT INTO workspace_meta(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![KEY,data])?;
        saved = Some(record);
    }
    let body = if let Some(record) = saved {
        let status = match validate(&tx, &record.place) {
            Err(reason) => reason,
            Ok(value) if value != record.locator => "locator_invalid",
            Ok(Some(_)) => "resumable",
            Ok(None) => "fixed_only",
        };
        let mut value = serde_json::to_value(record).map_err(|_| rusqlite::Error::InvalidQuery)?;
        value["status"] = json!(status);
        if status != "resumable" {
            value["locator"] = Value::Null;
        }
        value
    } else {
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sources) OR EXISTS(SELECT 1 FROM documents)",
            [],
            |r| r.get(0),
        )?;
        json!({"workspace_id":workspace,"restore_epoch":epoch,"revision":0,
            "status":if exists {"no_place"}else{"empty"},"place":null,"saved_at":null,"locator":null})
    };
    tx.commit()?;
    Ok(Json(body).into_response())
}

async fn handle(state: AppState, headers: HeaderMap, input: Option<Write>) -> Response {
    if request_actor(&headers) != Ok("human") {
        return StatusCode::FORBIDDEN.into_response();
    }
    with_store(state, move |conn| {
        reply(conn, input).unwrap_or_else(|_| {
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"error":"reading_place_unavailable"})),
            )
                .into_response()
        })
    })
    .await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReadingQuery {
    source_id: Option<String>,
    source_revision: Option<String>,
}

pub(crate) async fn read(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ReadingQuery>,
) -> Response {
    match (query.source_id, query.source_revision) {
        (None, None) => handle(state, headers, None).await,
        (Some(source_id), Some(revision)) => {
            if request_actor(&headers) != Ok("human") {
                return StatusCode::FORBIDDEN.into_response();
            }
            // Opt-in read-only capability probe. The old empty GET and stored
            // records keep their exact shapes, so older clients still work.
            with_store(state, move |conn| match pdf_page_count(conn, &source_id, &revision) {
                Ok(page_count) => Json(json!({"source_id":source_id,
                    "source_revision":revision,"page_count":page_count})).into_response(),
                Err(reason) => (StatusCode::UNPROCESSABLE_ENTITY,
                    Json(json!({"error":reason}))).into_response(),
            }).await
        }
        _ => StatusCode::BAD_REQUEST.into_response(),
    }
}

pub(crate) async fn write(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Write>,
) -> Response {
    handle(state, headers, Some(input)).await
}
