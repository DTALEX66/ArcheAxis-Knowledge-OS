//! Admission for the initial OpenMAIC 1.3.0 PBL project template.
//!
//! Field names follow the donor's dependency-free DSL and planner skeleton.
//! Core retains the provided tree without running the donor's agent, thread
//! or assessment operations. Runtime progress belongs to the existing AAOS
//! external practice flow.
use serde_json::Value;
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
