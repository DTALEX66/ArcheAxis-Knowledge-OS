//! Bounded query-time ranking of Core-owned knowledge; no vector index or caller-supplied corpus.
use super::semantic_classifier as classifier;
use super::*;
use archeaxis_domain::model_configuration as config;
use std::{
    collections::HashSet,
    time::{Duration, Instant},
};
const SCHEMA: &str = "archeaxis.semantic-ranking/v1";
const TOKEN_PROTOCOL: &str = "qwen-yes-no-first-token-logprobs/v1";
#[derive(Clone, Copy, Deserialize)]
enum Reranker {
    #[serde(rename = "local-classifier")]
    Classifier,
}

#[derive(Clone, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct ModelSelection {
    workspace_id: String,
    restore_epoch: String,
    revision: u64,
    lane: config::Lane,
}

#[derive(PartialEq, Eq)]
struct QueryModels {
    embedding: Option<config::Resolved>,
    rerank: Option<config::Resolved>,
}

impl QueryModels {
    // Only the selected local model identity, limits and profile fingerprint
    // travel to the derived worker. Never pass the configuration or a secret.
    fn frame(&self) -> Value {
        let leg = |resolved: &config::Resolved| {
            json!({
                "profile_id": resolved.profile_id,
                "configuration_sha256": resolved.configuration_sha256,
                "model": resolved.profile.model,
                "endpoint": resolved.profile.endpoint,
                "protocol": resolved.profile.protocol,
                "timeout_s": resolved.profile.timeout_s,
                "context_tokens": resolved.options.as_ref().map(|opt| opt.context_tokens)
            })
        };
        json!({
            "embedding": self.embedding.as_ref().map(leg),
            "rerank": self.rerank.as_ref().map(leg)
        })
    }
}

fn resolve_models(
    conn: &rusqlite::Connection,
    selected: Option<&ModelSelection>,
    classifier: bool,
) -> Result<Option<QueryModels>, &'static str> {
    use config::Purpose::{Embedding, Rerank};
    const CHANGED: &str = "semantic model selection changed";
    if !config::has_saved_configuration(conn).map_err(|_| CHANGED)? {
        return if selected.is_none() {
            Ok(None)
        } else {
            Err(CHANGED)
        };
    }
    // Once a user saves settings, neither an omitted selection nor the old
    // classifier route may silently invoke the bundled legacy model.
    if classifier {
        return Err("legacy classifier unavailable with saved search settings");
    }
    let saved = config::read_only(conn).map_err(|_| CHANGED)?;
    let Some(selected) = selected else {
        return Err("select a configured search lane");
    };
    if saved.workspace_id != selected.workspace_id
        || saved.restore_epoch != selected.restore_epoch
        || saved.revision != selected.revision
    {
        return Err(CHANGED);
    }
    let bind = |purpose| {
        if !saved
            .bindings
            .iter()
            .any(|b| b.purpose == purpose && b.lane == selected.lane)
        {
            return Ok(None);
        }
        let resolved =
            config::resolve(conn, purpose, selected.lane.clone()).map_err(|_| CHANGED)?;
        if !resolved.supports_semantic_local() {
            return Err("unsupported semantic model binding");
        }
        Ok(Some(resolved))
    };
    let embedding = bind(Embedding)?;
    let rerank = bind(Rerank)?;
    if embedding.is_none() && rerank.is_none() {
        return Err("no search model bound for the selected lane");
    }
    Ok(Some(QueryModels { embedding, rerank }))
}

async fn active_models(
    runtime: &Runtime,
    selection: Option<&ModelSelection>,
    classifier: bool,
) -> Result<Option<QueryModels>, Response> {
    let selected = selection.cloned();
    runtime
        .executor
        .store()
        .submit_wait(move |conn| resolve_models(conn, selected.as_ref(), classifier))
        .await
        .map_err(|_| {
            error(
                StatusCode::SERVICE_UNAVAILABLE,
                "search settings unavailable",
            )
        })?
        .map_err(|reason| error(StatusCode::CONFLICT, reason))
}

fn check_worker_models(
    doc: &Value,
    bound: Option<&Value>,
    classifier: bool,
) -> Result<(), &'static str> {
    if doc.get("query_models") != bound {
        return Err("semantic worker configuration mismatch");
    }
    let Some(models) = bound else {
        if doc["embedding"]["model"] != "text-embedding-qwen3-embedding-0.6b"
            || doc["reranker"]["model"] != "qwen3-reranker-0.6b"
        {
            return Err("semantic worker model identity mismatch");
        }
        return Ok(());
    };
    for (output, role) in [("embedding", "embedding"), ("reranker", "rerank")] {
        let leg = &doc[output];
        if classifier && role == "rerank" {
            if leg["model"] != "qwen3-reranker-0.6b" {
                return Err("classifier model identity mismatch");
            }
            continue;
        }
        let expected = &models[role];
        if leg["model"] != expected["model"]
            || leg["endpoint"] != expected["endpoint"]
            || expected.is_null() && leg["status"] != "UNAVAILABLE"
            || leg.get("partial_scores").is_some()
        {
            return Err("semantic worker did not use selected profile");
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Body {
    q: String,
    #[serde(default, deserialize_with = "present")]
    reranker: Option<Reranker>,
    #[serde(default, deserialize_with = "present")]
    model_selection: Option<ModelSelection>,
}
fn present<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}
fn error(status: StatusCode, reason: &str) -> Response {
    // The same envelope every other route answers with. This module used to answer `{"error": ...}`,
    // so a client reading `code` found nothing and could not tell a retryable refusal from a
    // permanent one. The code follows from the status, which is already what decides it; the
    // contract accepts that one code may cover several messages and the message disambiguates.
    let code = match status.as_u16() {
        400 | 422 => "AAK-VAL-001",
        404 => "AAK-VAL-004",
        409 => "AAK-CON-002",
        // A failed or absent worker is an execution problem, not a bad request, so 5xx keeps the
        // worker code wherever the status came from.
        500..=599 => "AAK-WORKER-001",
        _ => "AAK-VAL-001",
    };
    (
        status,
        Json(json!({
            "code": code,
            "message": reason,
            "retryable": status == StatusCode::SERVICE_UNAVAILABLE,
        })),
    )
        .into_response()
}

fn snapshot(conn: &rusqlite::Connection) -> rusqlite::Result<Vec<Value>> {
    conn.prepare("SELECT k.knowledge_id,k.body,k.receipt_hash,k.anchor_id,a.source_id,a.source_revision,s.sha256
        FROM knowledge k LEFT JOIN anchors a ON k.anchor_id=a.anchor_id LEFT JOIN sources s ON a.source_id=s.source_id
        WHERE k.status='accepted' AND NOT EXISTS(SELECT 1 FROM knowledge_supersedes x WHERE x.old_knowledge_id=k.knowledge_id)
        ORDER BY k.knowledge_id")?.query_map([],|r| {
            let id:String=r.get(0)?;
            Ok(json!({"knowledge_id":id,"knowledge_version":id,"body":r.get::<_,String>(1)?,"status":"accepted",
                "receipt_hash":r.get::<_,String>(2)?,"anchor_id":r.get::<_,Option<String>>(3)?,
                "source_id":r.get::<_,Option<String>>(4)?,"source_revision":r.get::<_,Option<String>>(5)?,
                "current_source_revision":r.get::<_,Option<String>>(6)?}))
        })?.collect()
}
async fn current(runtime: &Runtime) -> Result<Vec<Value>, Response> {
    runtime
        .executor
        .store()
        .submit_wait(|conn| snapshot(conn))
        .await
        .map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "knowledge snapshot unavailable",
            )
        })?
        .map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "knowledge snapshot unavailable",
            )
        })
}

#[derive(Clone, Copy)]
enum Scores {
    Embedding,
    Logprobs,
    Classifier,
}

fn checked_rows(rows: &Value, batch: &[Value], scores: Scores) -> Result<Vec<Value>, &'static str> {
    let rows = rows.as_array().ok_or("worker rank must be an array")?;
    if rows.len() > batch.len() {
        return Err("worker rank exceeds submitted batch");
    }
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for row in rows {
        let id = row["knowledge_id"]
            .as_str()
            .ok_or("worker rank identity missing")?;
        let candidate = batch
            .iter()
            .find(|c| c["knowledge_id"] == id)
            .ok_or("worker returned an unsubmitted knowledge ID")?;
        if !seen.insert(id) || row["knowledge_version"] != candidate["knowledge_version"] {
            return Err("worker duplicate identity or revision mismatch");
        }
        let score = row["score"]
            .as_f64()
            .filter(|s| s.is_finite())
            .ok_or("worker score is not finite")?;
        if !(if matches!(scores, Scores::Embedding) {
            -1.0..=1.0
        } else {
            0.0..=1.0
        })
        .contains(&score)
        {
            return Err("worker score is outside protocol range");
        }
        let mut checked = json!({"knowledge_id":id,"knowledge_version":candidate["knowledge_version"],"score":score,
            "anchor_id":candidate["anchor_id"],"source_id":candidate["source_id"],"source_revision":candidate["source_revision"]});
        if matches!(scores, Scores::Classifier) {
            if row["score_kind"] != classifier::PROTOCOL
                || ["yes_logprob", "no_logprob", "reasoning_tokens"]
                    .iter()
                    .any(|key| row.get(key).is_some())
            {
                return Err("classifier score evidence is invalid");
            }
            checked["score_kind"] = classifier::PROTOCOL.into();
        } else if matches!(scores, Scores::Logprobs) {
            let yes = row["yes_logprob"]
                .as_f64()
                .filter(|v| v.is_finite() && *v <= 0.0)
                .ok_or("yes logprob unavailable")?;
            let no = row["no_logprob"]
                .as_f64()
                .filter(|v| v.is_finite() && *v <= 0.0)
                .ok_or("no logprob unavailable")?;
            if row["reasoning_tokens"] != 0 {
                return Err("rerank position consumed by reasoning");
            }
            let difference = yes - no;
            let computed = if difference >= 0.0 {
                1.0 / (1.0 + (-difference).exp())
            } else {
                difference.exp() / (1.0 + difference.exp())
            };
            if (computed - score).abs() > 1e-10 {
                return Err("rerank score does not match yes/no logprobs");
            }
            checked["yes_logprob"] = yes.into();
            checked["no_logprob"] = no.into();
            checked["reasoning_tokens"] = 0.into();
        }
        result.push(checked);
    }
    Ok(result)
}
fn sort(rows: &mut [Value]) {
    rows.sort_by(|a, b| {
        b["score"]
            .as_f64()
            .unwrap()
            .total_cmp(&a["score"].as_f64().unwrap())
            .then_with(|| {
                a["knowledge_id"]
                    .as_str()
                    .unwrap()
                    .cmp(b["knowledge_id"].as_str().unwrap())
            })
    });
}
fn validate_batch(
    value: &Value,
    batch: &[Value],
    classifier_selected: bool,
    classifier_running: bool,
    bound: Option<&Value>,
) -> Result<(Vec<Value>, Vec<Value>, bool, bool), &'static str> {
    let doc = &value["document"];
    if doc["schema"] != SCHEMA
        || !matches!(
            doc["status"].as_str(),
            Some("AVAILABLE" | "PARTIAL" | "UNAVAILABLE")
        )
    {
        return Err("invalid semantic worker schema or outcome");
    }
    check_worker_models(doc, bound, classifier_selected)?;
    let mut available = Vec::new();
    for leg in ["embedding", "reranker"] {
        match doc[leg]["status"].as_str() {
            Some("AVAILABLE") => available.push(true),
            Some("UNAVAILABLE") => available.push(false),
            _ => return Err("invalid semantic leg status"),
        }
    }
    let expected = if available[0] && available[1] {
        "AVAILABLE"
    } else if available[0] || available[1] {
        "PARTIAL"
    } else {
        "UNAVAILABLE"
    };
    if doc["status"] != expected
        || value["exit_code"] != if expected == "AVAILABLE" { 0 } else { 2 }
    {
        return Err("worker exit and completeness disagree");
    }
    let embedding = checked_rows(&doc["embedding_rank"], batch, Scores::Embedding)?;
    let embedding_protocol = if bound.is_some_and(|b| b["embedding"]["protocol"] == "ollama") {
        "ollama-embeddings"
    } else {
        "openai-embeddings"
    };
    if (available[0]
        && (embedding.len() != batch.len() || doc["embedding"]["protocol"] != embedding_protocol))
        || (!available[0] && !embedding.is_empty())
    {
        return Err("embedding completeness mismatch");
    }
    let scores = if classifier_selected {
        Scores::Classifier
    } else {
        Scores::Logprobs
    };
    let protocol = if classifier_selected {
        classifier::PROTOCOL
    } else {
        TOKEN_PROTOCOL
    };
    let reranker = &doc["reranker"];
    if classifier_selected
        && (reranker["protocol"] != protocol
            || (available[1]
                && (!classifier_running
                    || reranker["runtime_version"] != classifier::RELEASE
                    || reranker["model_version"] != classifier::MODEL_SHA256)))
    {
        return Err("classifier worker identity mismatch");
    }
    let rerank = checked_rows(&reranker["rank"], batch, scores)?;
    let partial = if doc["reranker"].get("partial_scores").is_some() {
        if classifier_selected {
            return Err("classifier must return the whole batch");
        }
        checked_rows(&doc["reranker"]["partial_scores"], batch, scores)?
    } else {
        Vec::new()
    };
    if !partial.is_empty() && doc["reranker"]["protocol"] != protocol {
        return Err("partial rerank protocol mismatch");
    }
    if available[1] {
        if rerank.len() != batch.len()
            || !partial.is_empty()
            || doc["reranker"]["protocol"] != protocol
        {
            return Err("rerank completeness mismatch");
        }
    } else if !rerank.is_empty() {
        return Err("unavailable reranker supplied a complete rank");
    }
    Ok((
        embedding,
        if available[1] { rerank } else { partial },
        available[0],
        available[1],
    ))
}

pub(super) async fn search(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    body: Result<Json<Body>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Json(body) = match body {
        Ok(json) => json,
        // The framework's own rejection is a different body: it carries no `code`, and it repeats
        // the deserializer's internal wording - including the field names it expected - back to
        // the caller. Answer the documented envelope instead, without that detail.
        Err(_) => {
            return error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "the request body was not accepted",
            );
        }
    };
    if body.q.trim().is_empty() || body.q.chars().count() > 2048 {
        return error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "query must contain 1..2048 characters",
        );
    }
    if (body.reranker.is_some() || body.model_selection.is_some())
        && crate::request_actor(&headers) != Ok("human")
    {
        return error(
            StatusCode::FORBIDDEN,
            "a selected local search model requires an explicit human request",
        );
    }
    let task = run(runtime, body.q, body.reranker, body.model_selection);
    match tokio::time::timeout(Duration::from_secs(90), task).await {
        Ok(response) => response,
        Err(_) => error(
            StatusCode::GATEWAY_TIMEOUT,
            "semantic search exceeded overall 90 second deadline",
        ),
    }
}
async fn run(
    runtime: Runtime,
    q: String,
    requested: Option<Reranker>,
    selection: Option<ModelSelection>,
) -> Response {
    let deadline = Instant::now() + Duration::from_secs(90);
    let classifier_selected = requested.is_some();
    let models = match active_models(&runtime, selection.as_ref(), classifier_selected).await {
        Ok(models) => models,
        Err(response) => return response,
    };
    let frame = models.as_ref().map(QueryModels::frame);
    // This is a frozen selection receipt, not a claim that either leg ran.
    let add_selection = |body: &mut Value| {
        if let (Some(selection), Some(models)) = (&selection, &models) {
            let identity = |model: &config::Resolved| {
                json!({
                    "profile_id":model.profile_id,"model":model.profile.model
                })
            };
            body["model_selection"] = json!(selection);
            body["model_bindings"] = json!({
                "embedding":models.embedding.as_ref().map(identity),
                "rerank":models.rerank.as_ref().map(identity)
            });
        }
    };
    let candidates = match current(&runtime).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if candidates.is_empty() {
        let mut reranker = json!({"complete":false,"rank":[]});
        if requested.is_some() {
            reranker["protocol"] = classifier::PROTOCOL.into();
        }
        let mut reply = json!({"schema":"archeaxis.semantic-search/v1","q":q,"status":"EMPTY","complete":false,"candidate_count":0,
        "candidates":[],"embedding":{"complete":false,"rank":[]},"reranker":reranker,"index_persisted":false});
        add_selection(&mut reply);
        return Json(reply).into_response();
    }
    if candidates.iter().any(|c| {
        c["body"]
            .as_str()
            .is_none_or(|b| b.trim().is_empty() || b.chars().count() > 8192)
    }) {
        return error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "eligible knowledge body exceeds worker capacity; no text was truncated",
        );
    }
    let mut permits = Vec::new();
    if let Some(selected) = &models {
        let mut seen = HashSet::new();
        for resolved in selected.embedding.iter().chain(selected.rerank.iter()) {
            if seen.insert(&resolved.profile_id) {
                match runtime
                    .executor
                    .model_permit(&resolved.profile_id, resolved.options.as_ref())
                {
                    Ok(permit) => permits.push(permit),
                    Err(reason) => return error(StatusCode::SERVICE_UNAVAILABLE, reason),
                }
            }
        }
    }
    let permits = Arc::new(permits);
    let mut embedding_dimensions = None;
    let mut classifier_slot = None;
    let classifier_session = if classifier_selected {
        let enabled = runtime
            .executor
            .store()
            .submit_wait(|conn| {
                archeaxis_store_sqlite::capability_settings::is_enabled(conn, "search.semantic")
            })
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or(false);
        if !enabled {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                "semantic capability is disabled",
            );
        }
        match runtime.semantic_classifier.clone() {
            Some(profile) => match runtime.semantic_classifier_slot.try_lock() {
                Ok(slot) => {
                    classifier_slot = Some(slot);
                    classifier::start(profile, deadline).await.map(Some)
                }
                Err(_) => Err("CLASSIFIER_BUSY"),
            },
            None => Err("CLASSIFIER_NOT_REGISTERED"),
        }
    } else {
        Ok(None)
    };
    if candidates.iter().any(|c| {
        !c["anchor_id"].is_null()
            && (c["source_revision"].is_null()
                || c["source_revision"] != c["current_source_revision"])
    }) {
        return error(
            StatusCode::CONFLICT,
            "eligible knowledge has a stale source binding",
        );
    }
    let mut embedding = Vec::new();
    let mut rerank = Vec::new();
    let mut batches = Vec::new();
    let mut embedding_complete = true;
    let mut rerank_complete = true;
    let mut provenance = None;
    let mut cursor = 0;
    while cursor < candidates.len() {
        let mut end = (cursor + 16).min(candidates.len());
        let request = loop {
            let mut request = json!({"schema":SCHEMA,"query":q,"candidates":candidates[cursor..end].iter().map(|c|json!({
                "knowledge_id":c["knowledge_id"],"knowledge_version":c["knowledge_version"],"body":c["body"],"status":"accepted"})).collect::<Vec<_>>()});
            if let Some(bound) = &frame {
                request["query_models"] = bound.clone();
            }
            if classifier_selected {
                request["classifier"] = match &classifier_session {
                    Ok(Some(session)) => json!({"port":session.port,"token":session.token}),
                    Err(reason) => json!({"unavailable":reason}),
                    Ok(None) => unreachable!("selected classifier session must be resolved"),
                };
            }
            // Python's validation serializes ensure_ascii=True; reserve separators too.
            let upper_bound = request
                .to_string()
                .chars()
                .map(|c| {
                    if c.is_ascii() {
                        1
                    } else if u32::from(c) > 0xffff {
                        12
                    } else {
                        6
                    }
                })
                .sum::<usize>()
                + 2048;
            if upper_bound <= 256000 {
                break request;
            }
            if end == cursor + 1 {
                return error(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "knowledge exceeds worker byte capacity; no text was truncated",
                );
            }
            end -= 1;
        };
        let batch = &candidates[cursor..end];
        match active_models(&runtime, selection.as_ref(), classifier_selected).await {
            Ok(active) if active == models => {}
            Ok(_) => return error(StatusCode::CONFLICT, "semantic settings changed"),
            Err(response) => return response,
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return error(
                StatusCode::GATEWAY_TIMEOUT,
                "semantic search deadline exceeded",
            );
        }
        let raw = if frame.is_some() {
            // Keep the permits through process cleanup, even if the HTTP
            // client goes away. Never detach the outer loop or a later batch.
            let executor = runtime.executor.clone();
            let lease = Arc::clone(&permits);
            tokio::spawn(async move {
                let _lease = lease;
                executor
                    .derived_json("search.semantic", request, remaining)
                    .await
            })
            .await
            .unwrap_or_else(|_| Err("semantic worker join failed".into()))
        } else {
            runtime
                .executor
                .derived_json("search.semantic", request, remaining)
                .await
        };
        let result = match raw {
            Ok(v) => v,
            Err(reason) => return error(StatusCode::SERVICE_UNAVAILABLE, &reason),
        };
        let (e, r, ec, rc) = match validate_batch(
            &result,
            batch,
            classifier_selected,
            matches!(classifier_session, Ok(Some(_))),
            frame.as_ref(),
        ) {
            Ok(v) => v,
            Err(reason) => return error(StatusCode::BAD_GATEWAY, reason),
        };
        let doc = &result["document"];
        if frame.is_some() && ec {
            let dimensions = doc["embedding"]["dimensions"].as_u64();
            if !dimensions.is_some_and(|n| (1..=4096).contains(&n))
                || embedding_dimensions.is_some() && dimensions != embedding_dimensions
            {
                return error(
                    StatusCode::BAD_GATEWAY,
                    "semantic embedding dimensions changed",
                );
            }
            embedding_dimensions = dimensions;
        }
        let identity = json!([
            doc["engine_version"],
            doc["embedding"]["model"],
            doc["embedding"]["model_version"],
            doc["reranker"]["model"],
            doc["reranker"]["model_version"]
        ]);
        if provenance.as_ref().is_some_and(|p| p != &identity) {
            return error(
                StatusCode::BAD_GATEWAY,
                "semantic provider identity changed across batches",
            );
        }
        provenance = Some(identity);
        embedding.extend(e);
        rerank.extend(r);
        embedding_complete &= ec;
        rerank_complete &= rc;
        batches.push(json!({"candidate_ids":batch.iter().map(|c|c["knowledge_id"].clone()).collect::<Vec<_>>(),"worker_outcome":result}));
        cursor = end;
    }
    drop(classifier_session);
    drop(classifier_slot);
    let latest = match current(&runtime).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if latest != candidates {
        return error(
            StatusCode::CONFLICT,
            "knowledge or source revisions changed during semantic ranking",
        );
    }
    match active_models(&runtime, selection.as_ref(), classifier_selected).await {
        Ok(active) if active == models => {}
        Ok(_) => return error(StatusCode::CONFLICT, "semantic settings changed"),
        Err(response) => return response,
    }
    sort(&mut embedding);
    sort(&mut rerank);
    let complete = embedding_complete && rerank_complete;
    let status = if complete {
        "AVAILABLE"
    } else if !embedding.is_empty() || !rerank.is_empty() {
        "PARTIAL"
    } else {
        "UNAVAILABLE"
    };
    let mut reranker = json!({"complete":rerank_complete,"rank":rerank});
    if classifier_selected {
        reranker["protocol"] = classifier::PROTOCOL.into();
    }
    let mut reply = json!({"schema":"archeaxis.semantic-search/v1","q":q,"status":status,"complete":complete,"candidate_count":candidates.len(),
        "candidates":candidates,"embedding":{"complete":embedding_complete,"rank":embedding},"reranker":reranker,
        "batches":batches,"index_persisted":false,"ranking_basis":"query-time worker responses over Core-owned current accepted knowledge; no persistent vector index"});
    add_selection(&mut reply);
    Json(reply).into_response()
}
