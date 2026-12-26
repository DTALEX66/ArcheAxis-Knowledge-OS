//! Relation suggestions annotated only by actual Core-owned local machine answers.
use crate::{
    document::{self, Error},
    knowledge, response_format,
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub const QUESTION: &str = "请基于固定来源与目标知识，提出一条可供人工复核的关系建议。";
pub const WORKER_QUESTION: &str = concat!(
    "请仅依据上下文中的 source_document 与 target_knowledge，判断从前者到后者的关系。",
    "kind 只能是 related、supports、contradicts、depends_on 或 no_relation。",
    "label 简短解释建议，不能引入材料外事实。证据不足时返回 no_relation 和空 label。",
);
const SCHEMA: &str = "archeaxis.relation-proposal/v1";
const MAX_SOURCE_BYTES: usize = 16_384;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProposalSource {
    pub document_id: String,
    pub version: i64,
    pub content_sha256: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RelationProposalRequest {
    pub source: ProposalSource,
    pub source_text_sha256: String,
}

fn sha256(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

pub fn format() -> Value {
    json!({"type":"json_schema","json_schema":{
        "name":"archeaxis_response","strict":true,"schema":{
            "type":"object","properties":{"kind":{"type":"string"},"label":{"type":"string"}},
            "required":["kind","label"],"additionalProperties":false
        }
    }})
}

/// The human's opt-in preview hash authorizes exactly these fixed local bytes.
pub fn context(
    conn: &Connection,
    request: &RelationProposalRequest,
    knowledge_id: &str,
    knowledge: &str,
) -> Result<String, Error> {
    let source = document::read_verified(conn, &request.source.document_id, None)?;
    let body = source["text_projection"]
        .as_str()
        .ok_or(Error::Invalid("relation proposal source text unavailable"))?;
    if source["version"] != request.source.version
        || source["content_sha256"] != request.source.content_sha256
        || body.trim().is_empty()
        || body.len() > MAX_SOURCE_BYTES
        || sha256(body) != request.source_text_sha256
    {
        return Err(Error::Invalid(
            "relation proposal source differs from confirmed preview",
        ));
    }
    Ok(json!({
        "source_document":{"snapshot":request.source,"text":body},
        "target_knowledge":{"knowledge_id":knowledge_id,"text":knowledge}
    })
    .to_string())
}

pub fn capture(
    answer_id: &str,
    knowledge_id: &str,
    request: &RelationProposalRequest,
    answer: &Value,
) -> Result<Value, Error> {
    response_format::validate_worker(&format(), answer).map_err(Error::Invalid)?;
    let output = answer["answer"].as_str().unwrap();
    let proposed: Value = serde_json::from_str(output)
        .map_err(|_| Error::Invalid("relation proposal output is invalid"))?;
    let kind = proposed["kind"].as_str().unwrap();
    let label = proposed["label"].as_str().unwrap();
    let suggestion = if kind == "no_relation" && label.is_empty() {
        Value::Null
    } else if matches!(kind, "related" | "supports" | "contradicts" | "depends_on")
        && !label.trim().is_empty()
        && label.len() <= 1024
        && !label.chars().any(char::is_control)
    {
        proposed
    } else {
        return Err(Error::Invalid(
            "relation proposal kind or label is unsupported",
        ));
    };
    let model = answer["model"]
        .as_str()
        .filter(|model| {
            !model.trim().is_empty() && model.len() <= 256 && !model.chars().any(char::is_control)
        })
        .ok_or(Error::Invalid(
            "relation proposal model identity unavailable",
        ))?;
    Ok(
        json!({"schema":SCHEMA,"answer_id":answer_id,"source":request.source,
            "source_text_sha256":request.source_text_sha256,
            "target":{"kind":"knowledge","knowledge_id":knowledge_id},
            "suggestion":suggestion,"model":model,"output_sha256":sha256(output)
        }),
    )
}

/// Consume only a matching stored candidate from the actual local machine route.
pub(crate) fn for_adoption(
    conn: &Connection,
    answer_id: &str,
    previous: &Value,
    relation: &Value,
) -> Result<Value, Error> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='machine_tasks' AND type='table')",
        [],
        |row| row.get(0),
    )?;
    if !exists {
        return Err(Error::Invalid("relation proposal is missing"));
    }
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT conditions,model_version FROM machine_tasks
         WHERE task_id=?1 AND scope='runtime.answer' AND principal='machine'
           AND outcome='unmeasured' AND length(CAST(conditions AS BLOB))<=262144",
            [answer_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let (raw, model) = row.ok_or(Error::Invalid("relation proposal is missing"))?;
    let saved: Value = serde_json::from_str(&raw)
        .map_err(|_| Error::Invalid("stored relation proposal is invalid"))?;
    let definition: RelationProposalRequest =
        serde_json::from_value(saved["request"]["relation_proposal"].clone())
            .map_err(|_| Error::Invalid("stored answer has no fixed relation proposal binding"))?;
    let knowledge_id = saved["knowledge_id"]
        .as_str()
        .ok_or(Error::Invalid("relation proposal target unavailable"))?;
    if saved["schema"] != "archeaxis.machine-answer/v1"
        || saved["authority"] != "candidate"
        || saved["answer_id"] != answer_id
        || saved["question"] != QUESTION
        || saved["answer"]["model"] != model
        || saved["request"]["knowledge_id"] != knowledge_id
        || !saved["request"]["context_grant"].is_object()
        || saved["request"]["response_format"] != format()
        || saved["request"]["relation_proposal_prompt_sha256"] != sha256(WORKER_QUESTION)
        || previous["document_id"] != definition.source.document_id
        || previous["version"] != definition.source.version
        || previous["content_sha256"] != definition.source.content_sha256
        || previous["text_projection"].as_str().map(sha256).as_deref()
            != Some(&definition.source_text_sha256)
        || !knowledge::is_knowledge_active(conn, knowledge_id)?
    {
        return Err(Error::Invalid("relation proposal is stale or unbound"));
    }
    let receipt = capture(answer_id, knowledge_id, &definition, &saved["answer"])?;
    if saved["relation_proposal"] != receipt
        || receipt["suggestion"].is_null()
        || relation["target"] != receipt["target"]
        || relation["kind"] != receipt["suggestion"]["kind"]
        || relation["label"] != receipt["suggestion"]["label"]
        || relation.get("presentation").is_some()
    {
        return Err(Error::Invalid(
            "adopted relation differs from the saved AI candidate",
        ));
    }
    Ok(receipt)
}
