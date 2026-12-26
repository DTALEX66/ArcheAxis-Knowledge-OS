//! Admission for the initial OpenMAIC 1.3.0 PBL project template.
//!
//! Field names follow the donor's dependency-free DSL and planner skeleton.
//! Core retains the provided tree without running the donor's agent, thread
//! or assessment operations. Runtime progress belongs to the existing AAOS
//! external practice flow.
use crate::document::{self, Error};
use crate::provider_material_grant::{self, Snapshot};
use crate::teaching::{RecordKind, RecordPrivacy, RecordScope, TeachingRecord};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;

fn fields(value: &Value, allowed: &[&str]) -> bool {
    value
        .as_object()
        .is_some_and(|object| object.keys().all(|key| allowed.contains(&key.as_str())))
}

fn bounded(text: &str, max: usize) -> bool {
    text.len() <= max && !text.contains('\0')
}

fn required_text(value: &Value, max: usize) -> bool {
    value
        .as_str()
        .is_some_and(|text| !text.trim().is_empty() && bounded(text, max))
}

fn optional_text(object: &Value, keys: &[&str], max: usize) -> bool {
    keys.iter().all(|key| {
        object
            .get(*key)
            .is_none_or(|value| value.as_str().is_some_and(|text| bounded(text, max)))
    })
}

fn text_list(value: &Value, max_count: usize, max_length: usize) -> bool {
    value.as_array().is_some_and(|rows| {
        rows.len() <= max_count && rows.iter().all(|row| required_text(row, max_length))
    })
}

fn native_id(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| {
        !text.is_empty()
            && text.len() <= 128
            && text
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    })
}

fn identified_rows(value: &Value, max_count: usize, valid: impl Fn(&Value) -> bool) -> bool {
    let Some(rows) = value.as_array() else {
        return false;
    };
    let mut ids = HashSet::new();
    rows.len() <= max_count
        && rows
            .iter()
            .all(|row| native_id(&row["id"]).is_some_and(|id| ids.insert(id)) && valid(row))
}

fn order(value: &Value) -> bool {
    value.as_u64().is_some_and(|index| index <= 1_000_000)
}

fn role(role: &Value) -> bool {
    let kind = role["type"].as_str().unwrap_or("");
    fields(role, &["id", "type", "name", "description", "systemPrompt"])
        && [
            "user",
            "instructor",
            "evaluator",
            "mentor",
            "collaborator",
            "system",
        ]
        .contains(&kind)
        && required_text(&role["name"], 960)
        && optional_text(role, &["description", "systemPrompt"], 16_384)
        && (role.get("systemPrompt").is_none() || kind == "instructor")
}

fn microtask(task: &Value) -> bool {
    fields(
        task,
        &[
            "id",
            "title",
            "description",
            "status",
            "assignee",
            "hints",
            "order",
            "completionCriteria",
        ],
    ) && required_text(&task["title"], 960)
        && optional_text(task, &["description", "completionCriteria"], 4096)
        && order(&task["order"])
        && task["status"] == "todo"
        && task["assignee"] == "user"
        && text_list(&task["hints"], 24, 4096)
}

fn document(document: &Value) -> bool {
    fields(document, &["id", "title", "content", "docType"])
        && required_text(&document["title"], 960)
        && required_text(&document["content"], 16_384)
        && matches!(
            document["docType"].as_str(),
            Some("markdown" | "reference" | "starter_file")
        )
}

fn milestone(milestone: &Value) -> bool {
    fields(
        milestone,
        &[
            "id",
            "title",
            "description",
            "status",
            "order",
            "microtasks",
            "documents",
            "briefing",
            "completionCriteria",
            "debrief",
            "synthesisCheck",
        ],
    ) && required_text(&milestone["title"], 960)
        && optional_text(
            milestone,
            &["description", "briefing", "completionCriteria", "debrief"],
            4096,
        )
        && order(&milestone["order"])
        && identified_rows(&milestone["microtasks"], 24, microtask)
        && milestone
            .get("documents")
            .is_none_or(|value| identified_rows(value, 16, document))
        && milestone.get("synthesisCheck").is_none_or(|value| {
            fields(value, &["coreConcept"]) && required_text(&value["coreConcept"], 4096)
        })
}

fn initial_milestones(value: &Value) -> bool {
    identified_rows(value, 32, milestone)
        && value.as_array().is_some_and(|rows| {
            let mut orders = HashSet::new();
            !rows.is_empty()
                && rows.iter().enumerate().all(|(position, row)| {
                    row["status"] == if position == 0 { "active" } else { "locked" }
                        && orders.insert(row["order"].as_u64())
                })
        })
}

fn empty(value: &Value) -> bool {
    value.as_array().is_some_and(Vec::is_empty)
}

fn initial_threads(project: &Value) -> bool {
    let Some(roles) = project["roles"].as_array() else {
        return false;
    };
    let role_ids: HashSet<_> = roles
        .iter()
        .filter_map(|role| native_id(&role["id"]))
        .collect();
    let mut assigned = HashSet::new();
    project["threads"].as_array().is_some_and(|rows| {
        rows.len() <= roles.len()
            && rows.iter().all(|row| {
                fields(row, &["agentId", "messages"])
                    && empty(&row["messages"])
                    && native_id(&row["agentId"])
                        .is_some_and(|id| role_ids.contains(id) && assigned.insert(id))
            })
    })
}

fn initial_project(project: &Value) -> bool {
    fields(
        project,
        &[
            "title",
            "description",
            "learningObjective",
            "gains",
            "tags",
            "language",
            "languageDirective",
            "proficiency",
            "uiPhase",
            "status",
            "roles",
            "milestones",
            "submissions",
            "evaluations",
            "threads",
            "engagementEvents",
            "createdAt",
            "updatedAt",
        ],
    ) && ["title", "description", "language", "createdAt", "updatedAt"]
        .iter()
        .all(|key| {
            required_text(
                &project[*key],
                if *key == "description" { 16_384 } else { 960 },
            )
        })
        && optional_text(project, &["learningObjective", "languageDirective"], 4096)
        && project
            .get("gains")
            .is_none_or(|value| text_list(value, 32, 4096))
        && text_list(&project["tags"], 32, 256)
        && matches!(
            project["proficiency"].as_str(),
            Some("" | "beginner" | "intermediate" | "advanced")
        )
        && project["uiPhase"] == "hero"
        && project["status"] == "active"
        && identified_rows(&project["roles"], 32, role)
        && initial_milestones(&project["milestones"])
        && initial_threads(project)
        && ["submissions", "evaluations", "engagementEvents"]
            .iter()
            .all(|key| empty(&project[*key]))
}

pub(crate) fn initial_scene(request: &Value) -> bool {
    fields(
        &request["outline"],
        &["id", "type", "title", "description", "keyPoints", "order"],
    ) && fields(&request["content"], &["projectV2", "schemaVersion"])
        && empty(&request["actions"])
        && initial_project(&request["content"]["projectV2"])
}

pub const PRACTICE_PREPARATION_ATTR: &str = "archeaxis_pbl_practice_preparation";
const PREPARATION_SCHEMA: &str = "archeaxis.pbl-practice-preparation/v1";
const REQUIREMENT_SCHEMA: &str = "archeaxis.pbl-practice-requirement/v1";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PracticePreparation {
    schema: String,
    scene: Snapshot,
    material: Snapshot,
    milestone_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PracticeRequirement {
    schema: String,
    pub(crate) preparation: Snapshot,
    pub(crate) text: String,
}

fn exact_document(conn: &Connection, snapshot: &Snapshot) -> Result<Value, Error> {
    if !provider_material_grant::valid_snapshot_shape(snapshot) {
        return Err(Error::Invalid("invalid PBL document snapshot"));
    }
    let document = document::read_verified(conn, &snapshot.document_id, Some(snapshot.version))?;
    if document["content_sha256"] != snapshot.content_sha256 {
        return Err(Error::Invalid("PBL document snapshot hash mismatch"));
    }
    Ok(document)
}

fn preparation_material(conn: &Connection, editor: &Value) -> Result<Option<Value>, Error> {
    let Some(raw) = editor["attrs"].get(PRACTICE_PREPARATION_ATTR) else {
        return Ok(None);
    };
    let preparation: PracticePreparation = serde_json::from_value(raw.clone())
        .map_err(|_| Error::Invalid("invalid PBL practice preparation"))?;
    if preparation.schema != PREPARATION_SCHEMA
        || native_id(&Value::String(preparation.milestone_id.clone())).is_none()
    {
        return Err(Error::Invalid(
            "invalid PBL preparation schema or milestone",
        ));
    }
    let scene = exact_document(conn, &preparation.scene)?;
    let stored = &scene["editor_json"]["attrs"][crate::course::OPENMAIC_SCENE_NAMESPACE];
    let Some(request_id) = stored["create_request_id"].as_str() else {
        return Err(Error::Invalid("PBL preparation requires an admitted scene"));
    };
    let material = crate::course::checked_openmaic_scene_material(&scene, request_id)?;
    let candidate_scene = &stored["worker_document"]["scene"];
    if candidate_scene["type"] != "pbl"
        || material != preparation.material
        || !candidate_scene["content"]["projectV2"]["milestones"]
            .as_array()
            .is_some_and(|milestones| {
                milestones
                    .iter()
                    .any(|row| row["id"] == preparation.milestone_id)
            })
    {
        return Err(Error::Invalid(
            "PBL preparation scene, material or milestone mismatch",
        ));
    }
    exact_document(conn, &material).map(Some)
}

pub(crate) fn validate_preparation_editor(conn: &Connection, editor: &Value) -> Result<(), Error> {
    preparation_material(conn, editor).map(|_| ())
}

fn single_plain_paragraph(material: &Value) -> Option<&str> {
    let editor = &material["editor_json"];
    let [paragraph] = editor["content"].as_array()?.as_slice() else {
        return None;
    };
    let [node] = paragraph["content"].as_array()?.as_slice() else {
        return None;
    };
    let text = node["text"].as_str()?;
    (editor["type"] == "doc"
        && fields(editor, &["type", "content"])
        && paragraph["type"] == "paragraph"
        && fields(paragraph, &["type", "attrs", "content"])
        && fields(&paragraph["attrs"], &["block_id"])
        && node["type"] == "text"
        && fields(node, &["type", "text"])
        && material["text_projection"] == text)
        .then_some(text)
}

fn validate_material_knowledge(conn: &Connection, material: &Value, id: &str) -> Result<(), Error> {
    let anchor: Option<String> = conn.query_row(
        "SELECT anchor_id FROM knowledge WHERE knowledge_id=?1",
        [id],
        |row| row.get(0),
    )?;
    if let Some(origin) =
        crate::knowledge::read_verified_research_origin(conn, id, anchor.as_deref())?
    {
        return if material["document_id"] == origin.document_id
            && material["version"] == origin.version
            && material["content_sha256"] == origin.content_sha256
        {
            Ok(())
        } else {
            Err(Error::Invalid(
                "PBL knowledge research origin differs from the fixed material",
            ))
        };
    }
    let anchor = anchor.ok_or(Error::Invalid(
        "PBL knowledge needs a fixed material anchor",
    ))?;
    let (source, revision, _) = crate::anchor::get_anchor(conn, &anchor)?
        .ok_or(Error::Invalid("PBL knowledge material anchor is missing"))?;
    let original: String = conn.query_row(
        "SELECT sha256 FROM sources WHERE source_id=?1",
        [&source],
        |row| row.get(0),
    )?;
    let matches = if material["source_id"].is_null() && material["source_revision"].is_null() {
        let text = single_plain_paragraph(material).ok_or(Error::Invalid(
            "PBL source-less material must be a single plain paragraph",
        ))?;
        revision == hex::encode(Sha256::digest(text.as_bytes()))
    } else {
        material["source_id"] == source && material["source_revision"] == revision
    };
    if matches && revision == original {
        Ok(())
    } else {
        Err(Error::Invalid(
            "PBL knowledge anchor differs from the fixed material",
        ))
    }
}

pub(crate) fn parse_teaching_requirement(
    record: &TeachingRecord,
) -> Result<Option<PracticeRequirement>, Error> {
    let Ok(raw) = serde_json::from_str::<Value>(&record.content) else {
        return Ok(None);
    };
    if !raw["schema"]
        .as_str()
        .is_some_and(|value| value.starts_with("archeaxis.pbl-practice-requirement/"))
    {
        return Ok(None);
    }
    let requirement: PracticeRequirement = serde_json::from_str(&record.content)
        .map_err(|_| Error::Invalid("invalid PBL practice requirement"))?;
    if requirement.schema != REQUIREMENT_SCHEMA
        || record.kind != RecordKind::Requirement
        || record.scope != RecordScope::Personal
        || record.privacy != RecordPrivacy::LocalOnly
        || record.parent_id.is_some()
        || record.assessment_id.is_some()
        || requirement.text.trim().is_empty()
        || !bounded(&requirement.text, 65_000)
        || !provider_material_grant::valid_snapshot_shape(&requirement.preparation)
    {
        return Err(Error::Invalid("invalid PBL practice requirement root"));
    }
    Ok(Some(requirement))
}

pub(crate) fn requirement_material(
    conn: &Connection,
    requirement: &PracticeRequirement,
) -> Result<Value, Error> {
    let preparation = exact_document(conn, &requirement.preparation)?;
    preparation_material(conn, &preparation["editor_json"])?.ok_or(Error::Invalid(
        "PBL practice requirement preparation is unbound",
    ))
}

pub(crate) fn validate_teaching_requirement(
    conn: &Connection,
    record: &TeachingRecord,
) -> Result<(), Error> {
    let Some(requirement) = parse_teaching_requirement(record)? else {
        return Ok(());
    };
    let material = requirement_material(conn, &requirement)?;
    validate_material_knowledge(conn, &material, &record.knowledge_id)
}
