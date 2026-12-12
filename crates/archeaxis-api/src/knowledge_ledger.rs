//! Read-only enumeration of saved knowledge versions, independent of lexical search.
use crate::{AppState, reference_view, request_actor, with_store};
use archeaxis_domain::ui_state::machine_execution_epoch;
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const PAGE_ROWS: usize = 50;
const CURSOR_SCHEMA: &str = "archeaxis.knowledge-ledger-cursor/v1";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ListQuery {
    cursor: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Cursor {
    schema: String,
    scope: String,
    snapshot_count: i64,
    after_rowid: i64,
    after_knowledge_id: String,
}

fn decode_cursor(encoded: &str) -> Option<Cursor> {
    if encoded.len() > 1024 {
        return None;
    }
    let cursor: Cursor = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(encoded).ok()?).ok()?;
    (cursor.schema == CURSOR_SCHEMA
        && cursor.after_rowid > 0
        && cursor.snapshot_count > PAGE_ROWS as i64)
        .then_some(cursor)
}

fn response(status: StatusCode, error: &str) -> Response {
    (status, Json(json!({"error": error}))).into_response()
}

fn unavailable() -> Response {
    response(
        StatusCode::SERVICE_UNAVAILABLE,
        "KNOWLEDGE_LEDGER_UNAVAILABLE",
    )
}

fn list_page(conn: &Connection, cursor: Option<Cursor>) -> Result<Value, Response> {
    let path = conn
        .path()
        .filter(|path| !path.is_empty())
        .ok_or_else(unavailable)?;
    let epoch = machine_execution_epoch(conn).map_err(|_| unavailable())?;
    // Use the actual file and existing restore fence without creating any
    // workspace metadata. A move/rename also invalidates cursors.
    let scope = format!(
        "{:x}",
        Sha256::digest(format!("{path}\0{epoch}").as_bytes())
    );
    let (upper, count) = if let Some(cursor) = cursor {
        let stale = || response(StatusCode::CONFLICT, "KNOWLEDGE_LEDGER_CURSOR_STALE");
        if cursor.scope != scope {
            return Err(stale());
        }
        let valid: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM knowledge WHERE rowid=?1 AND knowledge_id=?2)",
                params![cursor.after_rowid, cursor.after_knowledge_id],
                |row| row.get(0),
            )
            .map_err(|_| unavailable())?;
        if !valid {
            return Err(stale());
        }
        // Core inserts knowledge versions and updates review status in place.
        // Later inserts have higher rowids, outside this descending keyset.
        (cursor.after_rowid - 1, cursor.snapshot_count)
    } else {
        let count = conn
            .query_row("SELECT count(*) FROM knowledge", [], |row| row.get(0))
            .map_err(|_| unavailable())?;
        (i64::MAX, count)
    };

    let mut query = conn
        .prepare(
            "SELECT rowid,knowledge_id,status,substr(body,1,60),created_at
         FROM knowledge WHERE rowid<=?1 ORDER BY rowid DESC LIMIT ?2",
        )
        .map_err(|_| unavailable())?;
    let mut rows = query
        .query_map(params![upper, PAGE_ROWS as i64 + 1], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .map_err(|_| unavailable())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|_| unavailable())?;
    let more = rows.len() > PAGE_ROWS;
    rows.truncate(PAGE_ROWS);
    let next_cursor = if more {
        let (after_rowid, after_knowledge_id, ..) = rows.last().ok_or_else(unavailable)?;
        let next = Cursor {
            schema: CURSOR_SCHEMA.into(),
            scope,
            snapshot_count: count,
            after_rowid: *after_rowid,
            after_knowledge_id: after_knowledge_id.clone(),
        };
        Some(URL_SAFE_NO_PAD.encode(serde_json::to_vec(&next).map_err(|_| unavailable())?))
    } else {
        None
    };
    let items: Vec<_> = rows
        .into_iter()
        .map(|(_, id, status, head, created_at)| {
            let mut item = reference_view(conn, &id);
            item["status"] = json!(status);
            item["head"] = json!(head);
            item["created_at"] = json!(created_at);
            item
        })
        .collect();
    Ok(
        json!({"schema":"archeaxis.knowledge-ledger/v1","items":items,
              "next_cursor":next_cursor,"snapshot_count":count}),
    )
}

pub(crate) async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListQuery>,
) -> Response {
    // Bulk inventory is a new human browsing capability. Preserve existing
    // machine access to query-based search without extending material access.
    if request_actor(&headers) != Ok("human") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let cursor = match query.cursor {
        Some(encoded) => match decode_cursor(&encoded) {
            Some(cursor) => Some(cursor),
            None => return response(StatusCode::BAD_REQUEST, "KNOWLEDGE_LEDGER_CURSOR_INVALID"),
        },
        None => None,
    };
    with_store(state, move |conn| match list_page(conn, cursor) {
        Ok(page) => Json(page).into_response(),
        Err(error) => error,
    })
    .await
}
