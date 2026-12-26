//! Synthetic Core Document persistence for inert OpenMAIC scene candidates.
//! These tests do not start Node, call a model, or qualify an installed app.
use archeaxis_domain::{
    course::{self, OpenMaicPending, OpenMaicPreparation},
    document,
};
use archeaxis_store_sqlite::{authorization_fence, capability_settings, init_workspace};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const NAMESPACE: &str = "archeaxis_openmaic_scene_candidate";

#[test]
fn package_projection_binds_the_exact_document_revision_for_a_later_reader() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let request = request(&source, "slide");
    let ticket = pending(&mut conn, "projection_identity", &request);
    let created = course::commit_openmaic_scene(
        &mut conn,
        "projection_identity",
        &request,
        &ticket,
        &result(&request, "canvas"),
    )
    .unwrap();
    let doc = &created["document"];
    let id = doc["document_id"].as_str().unwrap();
    let old_report = course::openmaic_package_projection(&conn, &[id.to_owned()]).unwrap();
    let mut updated = doc["editor_json"].clone();
    updated["content"][0]["content"][0]["text"] =
        json!("An edited human note, same candidate attrs");
    let changed = document::save(&mut conn, id, 1, updated).unwrap();
    let new_report = course::openmaic_package_projection(&conn, &[id.to_owned()]).unwrap();
    assert_eq!(old_report["scenes"][0]["document_version"], 1);
    assert_eq!(
        old_report["scenes"][0]["document_content_sha256"],
        doc["content_sha256"]
    );
    assert_eq!(
        new_report["scenes"][0]["source_snapshot"],
        request["source"]
    );
    assert_eq!(new_report["scenes"][0]["document_version"], 2);
    assert_eq!(
        new_report["scenes"][0]["document_content_sha256"],
        changed["content_sha256"]
    );
    let pinned = document::read(&conn, id, Some(1)).unwrap();
    assert_eq!(
        pinned["content_sha256"],
        old_report["scenes"][0]["document_content_sha256"]
    );
    assert_eq!(old_report["renderer_executed"], false);
}

#[test]
fn reader_finds_only_the_recorded_material_even_after_revision_and_restart() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let first = material(&mut conn);
    let same_title = material(&mut conn);
    let source_id = first["document_id"].as_str().unwrap();
    let mut ids = Vec::new();
    for (name, source) in [("lesson_a", &first), ("lesson_b", &same_title)] {
        let input = request(source, "quiz");
        let ticket = pending(&mut conn, name, &input);
        let saved = course::commit_openmaic_scene(
            &mut conn,
            name,
            &input,
            &ticket,
            &result(&input, "unused"),
        )
        .unwrap();
        ids.push(
            saved["document"]["document_id"]
                .as_str()
                .unwrap()
                .to_owned(),
        );
    }
    document::save(&mut conn, source_id, 1, editor("New source")).unwrap();
    drop(conn);
    let mut cold = init_workspace(db.to_str().unwrap()).unwrap();
    let list = course::openmaic_package_projection(&cold, &ids).unwrap();
    let rows = &list["scenes"];
    assert_eq!(
        rows[0]["source_snapshot"],
        request(&first, "quiz")["source"]
    );
    assert_eq!(
        rows[1]["source_snapshot"],
        request(&same_title, "quiz")["source"]
    );
    assert_ne!(rows[0]["source_snapshot"], rows[1]["source_snapshot"]);
    assert!(!list.to_string().contains("SYNTHETIC answer"));
    assert!(!list.to_string().contains("Synthetic source"));
    // Even a self-consistent replacement frame cannot move a saved lesson
    // onto another material by editing the candidate's metadata.
    let second = document::read(&cold, &ids[1], Some(1)).unwrap();
    let mut edit = document::read(&cold, &ids[0], Some(1)).unwrap()["editor_json"].clone();
    for key in ["request_frame", "input_sha256", "worker_document"] {
        edit["attrs"][NAMESPACE][key] = second["editor_json"]["attrs"][NAMESPACE][key].clone();
    }
    document::save(&mut cold, &ids[0], 1, edit).unwrap();
    let after = course::openmaic_package_projection(&cold, &ids).unwrap();
    assert_eq!(
        after["scenes"][0].get("source_snapshot"),
        Some(&Value::Null)
    );
    assert_eq!(after["scenes"][1], rows[1]);
}

fn editor(text: &str) -> Value {
    json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":text}]}]})
}

fn material(conn: &mut Connection) -> Value {
    document::create_optional(
        conn,
        None,
        None,
        "Synthetic material",
        editor("Synthetic source"),
    )
    .unwrap()
}

#[test]
fn selected_question_controls_scene_content_and_retry_identity() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let question = document::create_optional(
        &mut conn,
        None,
        None,
        "Imported question",
        json!({"type":"doc","content":[],"attrs":{"archeaxis_deeptutor_question": {
            "schema":"archeaxis.deeptutor-question/v1","origin":"user_import_unverified",
            "source_material":{"document_id":source["document_id"],"version":source["version"],
                "content_sha256":source["content_sha256"]},"question":{
                    "question_id":"selected","question":"哪些是质数？","question_type":"multi_choice",
                    "options":{"A":"2","B":"3","C":"4"},"correct_answer":"B,A",
                    "explanation":"2 和 3 是质数。"}}}}),
    )
    .unwrap();
    let supplied = request(&question, "quiz");
    let snapshot = serde_json::from_value(supplied["source"].clone()).unwrap();
    let mut selection = supplied.clone();
    let fields = selection.as_object_mut().unwrap();
    fields.remove("source");
    fields.remove("content");
    selection["outline"]["quizConfig"] = json!({"questionCount":2});
    assert!(
        course::prepare_openmaic_question_scene(&mut conn, "reused", supplied, &snapshot).is_err()
    );
    let (prepared, result_ticket) =
        course::prepare_openmaic_question_scene(&mut conn, "reused", selection.clone(), &snapshot)
            .unwrap();
    let OpenMaicPreparation::Pending(ticket) = result_ticket else {
        panic!("a new selection must dispatch");
    };
    assert_eq!(
        prepared["content"]["questions"],
        json!([{"id":"selected","question":"哪些是质数？",
        "type":"multiple","options":[{"value":"A","label":"2"},{"value":"B","label":"3"},
            {"value":"C","label":"4"}],"answer":["B","A"],"hasAnswer":true,
        "analysis":"2 和 3 是质数。"}])
    );
    let first = course::commit_openmaic_scene(
        &mut conn,
        "reused",
        &prepared,
        &ticket,
        &result(&prepared, "unused"),
    )
    .unwrap();
    assert_eq!(first["source_derivation"], "core_mapped_question_snapshot");
    assert!(course::prepare_openmaic_scene(&mut conn, "reused", &prepared).is_err());
    drop(conn);
    let mut reopened = init_workspace(path.to_str().unwrap()).unwrap();
    let (_, replay) = course::prepare_openmaic_question_scene(
        &mut reopened,
        "reused",
        selection.clone(),
        &snapshot,
    )
    .unwrap();
    let OpenMaicPreparation::Existing(saved) = replay else {
        panic!("an exact retry must read the saved scene");
    };
    assert_eq!(first, saved);
    let mut wrong = snapshot;
    wrong.content_sha256 = "1".repeat(64);
    assert!(
        course::prepare_openmaic_question_scene(&mut reopened, "wrong", selection, &wrong).is_err()
    );
}

fn request(material: &Value, kind: &str) -> Value {
    let content = if kind == "slide" {
        json!({"elements":[{"id":"e1","type":"text","content":"SYNTHETIC slide"}],
            "background":{"type":"solid","color":"#ffffff"},
            "remark":"SYNTHETIC original lecture note","extra":"retained input"})
    } else {
        json!({"questions":[{"id":"q1","question":"SYNTHETIC question", "answer":"SYNTHETIC answer"}]})
    };
    json!({"schema":"archeaxis.openmaic-scene-build/v1", "request_id":"req_1", "attempt":1,
        "source":{"document_id":material["document_id"],"version":material["version"],"content_sha256":material["content_sha256"]},
        "stage_id":"stage_1","scene_id":"scene_1",
        "outline":{"id":"outline_1","type":kind,"title":"Synthetic course", "order":0,
            "description":"SYNTHETIC original description", "keyPoints":["SYNTHETIC original point"]},
        "content":content,"actions":[]})
}

fn result(request: &Value, random_canvas_id: &str) -> Value {
    let mut input = serde_json::to_vec(request).unwrap();
    input.push(b'\n');
    let content = match request["outline"]["type"].as_str() {
        Some("slide") => {
            json!({"type":"slide","canvas":{"id":random_canvas_id,"elements":request["content"]["elements"],
            "background":request["content"]["background"]}})
        }
        Some("pbl") => json!({"type":"pbl","projectV2":request["content"]["projectV2"]}),
        _ => json!({"type":"quiz","questions":request["content"]["questions"]}),
    };
    json!({"schema":"archeaxis.openmaic-scene-build-result/v1", "status":"CANDIDATE",
        "request_id":request["request_id"],"attempt":request["attempt"],
        "input_sha256":hex::encode(Sha256::digest(&input)),"source":request["source"],
        "source_binding":"client_declared_unverified","provider":"openmaic","provider_version":"1.3.0",
        "generation_version":"0.3.28","authority_effect":"candidate_only","model_call":"NOT_INVOKED",
        "canonical_bindings_verified":false,"human_review_required":true,"active_content_executed":false,
        "rendering_authorized":false,"retry_bytes_stable":false,
        "scene":{"id":request["scene_id"],"stageId":request["stage_id"],"outlineId":request["outline"]["id"],
            "type":request["outline"]["type"],"title":request["outline"]["title"],"order":request["outline"]["order"],
            "content":content,"actions":request["actions"],"createdAt":10,"updatedAt":10}})
}

fn pending(conn: &mut Connection, id: &str, request: &Value) -> OpenMaicPending {
    match course::prepare_openmaic_scene(conn, id, request).unwrap() {
        OpenMaicPreparation::Pending(value) => value,
        OpenMaicPreparation::Existing(_) => panic!("expected a fresh request"),
    }
}

#[test]
fn initial_pbl_project_roundtrips_exactly_and_runtime_state_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let mut frame = request(&material(&mut conn), "pbl");
    // Native OpenMAIC PBL 1.3.0 planner skeleton and its empty runtime seeds.
    frame["content"] = json!({"projectV2":{
        "uiPhase":"hero","title":"Build a weather station","description":"Record sensor readings.",
        "learningObjective":"Explain observations.","gains":["Read sensors"],"tags":["science"],
        "language":"en-US","proficiency":"beginner","status":"active",
        "roles":[{"id":"role_a-1","type":"instructor","name":"Instructor","systemPrompt":"Guide the exercise."}],
        "threads":[{"agentId":"role_a-1","messages":[]}],
        "milestones":[{"id":"ms_a-1","title":"Assemble station","status":"active","order":0,
            "briefing":"","microtasks":[{"id":"mt_a-1","title":"Connect sensor","status":"todo",
                "assignee":"user","hints":["Check pin numbers"],"order":0}],
            "documents":[{"id":"doc-a","title":"Wiring guide","content":"# Sensor wiring","docType":"markdown"}]}],
        "submissions":[],"evaluations":[],"engagementEvents":[],
        "createdAt":"2026-12-02T00:00:00.000Z","updatedAt":"2026-12-02T00:00:00.000Z"
    }});
    assert!(course::openmaic_refusal(&frame).is_none());
    for (pointer, rejected) in [
        ("/actions", json!([{"id":"x","type":"discussion"}])),
        (
            "/content/projectV2/threads/0/messages",
            json!([{"role":"assistant"}]),
        ),
        ("/content/projectV2/milestones/0/status", json!("completed")),
        (
            "/content/projectV2/milestones/0/microtasks/0",
            json!({"id":"x","run":"shell"}),
        ),
    ] {
        let mut invalid = frame.clone();
        *invalid.pointer_mut(pointer).unwrap() = rejected;
        assert_eq!(
            course::openmaic_refusal(&invalid).unwrap()["reason"],
            "UNSUPPORTED_PBL_TEMPLATE"
        );
        assert!(course::prepare_openmaic_scene(&mut conn, "practice_wrong", &invalid).is_err());
    }
    let mut scenario = frame.clone();
    scenario["content"]["projectV2"]["scenario"] = json!({"setting":"Role play"});
    assert_eq!(
        course::openmaic_refusal(&scenario).unwrap()["reason"],
        "UNSUPPORTED_PBL_TEMPLATE"
    );
    let ticket = pending(&mut conn, "practice", &frame);
    let worker = result(&frame, "unused");
    let mut changed = worker.clone();
    changed["scene"]["content"]["projectV2"]["title"] = json!("Changed");
    assert!(
        course::commit_openmaic_scene(&mut conn, "practice", &frame, &ticket, &changed).is_err()
    );
    let saved =
        course::commit_openmaic_scene(&mut conn, "practice", &frame, &ticket, &worker).unwrap();
    let id = saved["document"]["document_id"]
        .as_str()
        .unwrap()
        .to_owned();

    use archeaxis_domain::{anchor, knowledge, source, teaching as teaching_records};
    use teaching_records::{ProducerKind, RecordKind, RecordPrivacy, RecordScope, TeachingRecord};
    fn snapshot(doc: &Value) -> Value {
        json!({"document_id":doc["document_id"], "version":doc["version"], "content_sha256":doc["content_sha256"]})
    }
    const PRACTICE_PREPARATION_ATTR: &str = "archeaxis_pbl_practice_preparation";
    let preparation_marker = json!({
        "schema":"archeaxis.pbl-practice-preparation/v1", "scene":snapshot(&saved["document"]),
        "material":frame["source"], "milestone_id":"ms_a-1"
    });
    let mut preparation_editor = editor("Prepare milestone evidence.");
    preparation_editor["attrs"][PRACTICE_PREPARATION_ATTR] = preparation_marker;
    let mut wrong = preparation_editor.clone();
    wrong["attrs"][PRACTICE_PREPARATION_ATTR]["milestone_id"] = json!("missing");
    assert!(document::create_optional(&mut conn, None, None, "Wrong milestone", wrong).is_err());
    let mut wrong = preparation_editor.clone();
    wrong["attrs"][PRACTICE_PREPARATION_ATTR]["material"] = snapshot(&material(&mut conn));
    assert!(document::create_optional(&mut conn, None, None, "Wrong material", wrong).is_err());
    let preparation = document::create_optional(
        &mut conn,
        None,
        None,
        "Fixed preparation",
        preparation_editor,
    )
    .unwrap();

    let source::ImportOutcome::Imported { source_id, .. } =
        source::import_source(&mut conn, b"Synthetic source", "evidence.md", None).unwrap()
    else {
        panic!("expected source fixture");
    };
    let source_hash = hex::encode(Sha256::digest(b"Synthetic source"));
    let aid = anchor::add_anchor(&mut conn, &source_id, &source_hash, r#"{"line":1}"#).unwrap();
    let kid = knowledge::create_knowledge(
        &mut conn,
        "FACTUAL_CLAIM",
        "Milestone evidence",
        "accepted",
        None,
        Some(&aid),
        "human",
    )
    .unwrap();
    let wrong_source = b"Unrelated immutable original";
    let source::ImportOutcome::Imported {
        source_id: wrong_source_id,
        ..
    } = source::import_source(&mut conn, wrong_source, "unrelated.md", None).unwrap()
    else {
        panic!("expected unrelated source fixture");
    };
    let wrong_anchor = anchor::add_anchor(
        &mut conn,
        &wrong_source_id,
        &hex::encode(Sha256::digest(wrong_source)),
        r#"{"line":1}"#,
    )
    .unwrap();
    let wrong_knowledge = knowledge::create_knowledge(
        &mut conn,
        "NOTE",
        "Milestone evidence",
        "accepted",
        None,
        Some(&wrong_anchor),
        "human",
    )
    .unwrap();
    assert_ne!(kid, wrong_knowledge);
    let content = json!({"schema":"archeaxis.pbl-practice-requirement/v1", "preparation":snapshot(&preparation),"text":"I will document sensor calibration."});
    let requirement = TeachingRecord {
        schema: teaching_records::RECORD_SCHEMA.into(),
        record_id: "milestone_requirement".into(),
        kind: RecordKind::Requirement,
        knowledge_id: kid.clone(),
        knowledge_version: kid,
        course_id: None,
        parent_id: None,
        purpose: "Prepare the milestone".into(),
        scope: RecordScope::Personal,
        privacy: RecordPrivacy::LocalOnly,
        content: content.to_string(),
        feedback_class: None,
        assessment_id: None,
        rubric_version: None,
        assisted: false,
        producer_kind: ProducerKind::HumanAuthored,
    };
    let mut bad = requirement.clone();
    let mut wrong = content.clone();
    wrong["preparation"]["content_sha256"] = json!("f".repeat(64));
    bad.content = wrong.to_string();
    assert!(teaching_records::put(&mut conn, &bad).is_err());
    bad.content = requirement.content.clone();
    bad.knowledge_id = wrong_knowledge.clone();
    bad.knowledge_version = wrong_knowledge;
    assert!(matches!(teaching_records::put(&mut conn, &bad),
        Err(teaching_records::TeachingError::Invalid(message)) if message.contains("anchor differs")));

    assert!(
        teaching_records::get(&conn, &bad.record_id)
            .unwrap()
            .is_none()
    );
    use archeaxis_domain::ui_state;
    let initial = ui_state::read(&mut conn).unwrap();
    let draft = json!({
        "page_id":"08", "context_item_key":null, "knowledge_id":requirement.knowledge_id,
        "course_id":null, "item_key":null, "assessment_id":null, "parent":null,
        "form":{"kind":"requirement","purpose":requirement.purpose,"content":content["text"],
            "scope":"personal","privacy":"local_only","assisted":false,
            "feedback_class":null,"rubric_version":"","producer_kind":"human_authored"},
        "preparation":{"document_id":preparation["document_id"],"version":1,"title":preparation["title"]},
        "saved_preparation":"","pending_record":requirement
    });
    let mut state = initial["state"].clone();
    state["page_id"] = json!("08");
    state["teaching_drafts"]["08:"] = draft.clone();
    let mut request = json!({
        "workspace_id":initial["workspace_id"], "restore_epoch":initial["restore_epoch"],
        "state_revision":initial["state_revision"], "state":state
    });
    for (pointer, changed) in [
        (
            "/state/teaching_drafts/08:/form/content",
            json!("Different form text"),
        ),
        ("/state/teaching_drafts/08:/preparation/version", json!(2)),
        (
            "/state/teaching_drafts/08:/preparation/document_id",
            json!("different_document"),
        ),
        (
            "/state/teaching_drafts/08:/pending_record/content",
            json!(wrong.to_string()),
        ),
    ] {
        let mut invalid = request.clone();
        *invalid.pointer_mut(pointer).unwrap() = changed;
        assert!(ui_state::write(&mut conn, serde_json::from_value(invalid).unwrap()).is_err());
        assert_eq!(ui_state::read(&mut conn).unwrap(), initial);
    }

    let frozen =
        ui_state::write(&mut conn, serde_json::from_value(request.clone()).unwrap()).unwrap();
    assert_eq!(frozen["state"]["teaching_drafts"]["08:"], draft);
    drop(conn);
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    assert_eq!(ui_state::read(&mut conn).unwrap(), frozen);
    assert!(
        teaching_records::get(&conn, &requirement.record_id)
            .unwrap()
            .is_none()
    );
    request["state_revision"] = frozen["state_revision"].clone();
    request["state"]["teaching_drafts"] = json!({});
    assert!(ui_state::write(&mut conn, serde_json::from_value(request.clone()).unwrap()).is_err());
    assert!(
        !teaching_records::put(&mut conn, &requirement)
            .unwrap()
            .duplicate
    );
    let cleared = ui_state::write(&mut conn, serde_json::from_value(request).unwrap()).unwrap();
    assert!(
        cleared["state"]["teaching_drafts"].is_null()
            || cleared["state"]["teaching_drafts"]
                .as_object()
                .unwrap()
                .is_empty()
    );

    let mut proposal = requirement.clone();
    proposal.record_id = "milestone_proposal".into();
    proposal.kind = RecordKind::Proposal;
    proposal.parent_id = Some(requirement.record_id.clone());
    proposal.content = "Ordinary proposal for the fixed requirement.".into();
    assert!(
        !teaching_records::put(&mut conn, &proposal)
            .unwrap()
            .duplicate
    );
    drop(conn);

    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let teaching = teaching_records::get(&conn, &requirement.record_id)
        .unwrap()
        .unwrap();
    assert_eq!(teaching.record, requirement);
    assert_eq!(teaching.scoring_status, "not_scored");
    let child = teaching_records::get(&conn, &proposal.record_id)
        .unwrap()
        .unwrap();
    assert_eq!(child.record, proposal);
    assert_eq!(
        child.record.parent_id.as_deref(),
        Some(teaching.record.record_id.as_str())
    );
    assert!(
        teaching_records::put(&mut conn, &requirement)
            .unwrap()
            .duplicate
    );
    let closed_preparation =
        document::read(&conn, preparation["document_id"].as_str().unwrap(), Some(1)).unwrap();
    assert_eq!(snapshot(&closed_preparation), content["preparation"]);

    let cold = document::read(&conn, &id, Some(1)).unwrap();
    let receipt = &cold["editor_json"]["attrs"][NAMESPACE];
    assert_eq!(receipt["worker_document"], worker);
    assert_eq!(
        serde_json::from_str::<Value>(receipt["request_frame"].as_str().unwrap()).unwrap(),
        frame
    );
    let projection = course::openmaic_package_projection(&conn, &[id]).unwrap();
    assert_eq!(projection["scenes"][0]["scene_type"], "pbl");
    assert_eq!(projection["scenes"][0]["playability"], "not_playable");
    assert!(projection["scenes"][0]["renderer"].is_null());
    assert!(matches!(
        course::prepare_openmaic_scene(&mut conn, "practice", &frame).unwrap(),
        OpenMaicPreparation::Existing(_)
    ));
}

#[test]
fn slide_preserves_complete_input_and_first_scene_across_retry_and_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let request = request(&source, "slide");
    let ticket = pending(&mut conn, "client_1", &request);
    let first_worker = result(&request, "random_canvas_1");
    let first =
        course::commit_openmaic_scene(&mut conn, "client_1", &request, &ticket, &first_worker)
            .unwrap();
    let saved = &first["document"]["editor_json"]["attrs"][NAMESPACE];
    let stored_frame = saved["request_frame"].as_str().unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(stored_frame).unwrap(),
        request
    );
    assert!(stored_frame.ends_with('\n'));
    assert_eq!(saved["worker_document"], first_worker);
    assert!(
        saved
            .to_string()
            .contains("SYNTHETIC original lecture note")
    );
    assert!(saved.to_string().contains("SYNTHETIC original description"));
    assert!(saved.to_string().contains("SYNTHETIC original point"));
    assert_eq!(first["document"]["source_id"], Value::Null);
    assert_eq!(first["candidate_document_status"], "current");
    assert_eq!(first["source_snapshot_status"], "current");
    assert_eq!(saved["source_derivation"], "client_declared_unverified");
    assert_eq!(saved["rendering_authorized"], false);
    match course::prepare_openmaic_scene(&mut conn, "client_1", &request).unwrap() {
        OpenMaicPreparation::Existing(value) => assert_eq!(value, first),
        _ => panic!("same request must be found before calling the worker"),
    }
    // A concurrent second worker may have made different random IDs. It must
    // return the first Document instead of appending or replacing it.
    let second = course::commit_openmaic_scene(
        &mut conn,
        "client_1",
        &request,
        &ticket,
        &result(&request, "random_canvas_2"),
    )
    .unwrap();
    assert_eq!(second, first);
    let document_id = first["document"]["document_id"]
        .as_str()
        .unwrap()
        .to_owned();
    drop(conn);
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    assert_eq!(
        document::read(&conn, &document_id, Some(1)).unwrap(),
        first["document"]
    );
    assert!(matches!(
        course::prepare_openmaic_scene(&mut conn, "client_1", &request).unwrap(),
        OpenMaicPreparation::Existing(_)
    ));
}

#[test]
fn quiz_answers_are_stored_but_a_different_request_cannot_reuse_the_id() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let request = request(&source, "quiz");
    let ticket = pending(&mut conn, "client_2", &request);
    let stored = course::commit_openmaic_scene(
        &mut conn,
        "client_2",
        &request,
        &ticket,
        &result(&request, "unused"),
    )
    .unwrap();
    assert!(stored.to_string().contains("SYNTHETIC answer"));
    let mut other = request.clone();
    other["content"]["questions"][0]["answer"] = json!("DIFFERENT");
    assert!(course::prepare_openmaic_scene(&mut conn, "client_2", &other).is_err());
    assert!(
        course::commit_openmaic_scene(
            &mut conn,
            "client_2",
            &other,
            &ticket,
            &result(&other, "unused")
        )
        .is_err()
    );
    let count: i64 = conn
        .query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 2); // source and exactly one candidate
}

#[test]
fn changed_material_restore_epoch_or_capability_prevents_new_commit() {
    for change in ["material", "restore", "capability"] {
        let dir = tempfile::tempdir().unwrap();
        let mut conn =
            init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
        let source = material(&mut conn);
        let request = request(&source, "slide");
        let ticket = pending(&mut conn, "client_3", &request);
        match change {
            "material" => {
                document::save(
                    &mut conn,
                    source["document_id"].as_str().unwrap(),
                    1,
                    editor("changed"),
                )
                .unwrap();
            }
            "restore" => {
                let tx = conn.transaction().unwrap();
                authorization_fence::install_after_restore(&tx).unwrap();
                tx.commit().unwrap();
            }
            _ => capability_settings::set_enabled(&conn, "course.openmaic.scene-build", false)
                .unwrap(),
        }
        assert!(
            course::commit_openmaic_scene(
                &mut conn,
                "client_3",
                &request,
                &ticket,
                &result(&request, "canvas")
            )
            .is_err(),
            "{change}"
        );
        let count: i64 = conn
            .query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }
}

#[test]
fn invalid_worker_receipt_never_creates_a_candidate() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let request = request(&source, "slide");
    let ticket = pending(&mut conn, "client_4", &request);
    assert!(
        course::commit_openmaic_scene(
            &mut conn,
            "different_client",
            &request,
            &ticket,
            &result(&request, "canvas")
        )
        .is_err(),
        "admission must bind the create ID"
    );
    for change in ["digest", "source", "candidate", "scene", "authority"] {
        let mut worker = result(&request, "canvas");
        match change {
            "digest" => worker["input_sha256"] = json!("0".repeat(64)),
            "source" => worker["source"]["version"] = json!(99),
            "candidate" => worker["status"] = json!("UPSTREAM_NULL"),
            "scene" => worker["scene"]["content"]["canvas"]["elements"] = json!([]),
            _ => worker["rendering_authorized"] = json!(true),
        }
        assert!(
            course::commit_openmaic_scene(&mut conn, "client_4", &request, &ticket, &worker)
                .is_err(),
            "{change}"
        );
    }
    let count: i64 = conn
        .query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn oversized_or_unsupported_request_is_rejected_before_worker() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let mut oversized = request(&source, "slide");
    oversized["content"]["remark"] = json!("x".repeat(256_000));
    assert!(course::prepare_openmaic_scene(&mut conn, "client_5", &oversized).is_err());
    let mut unsupported = request(&source, "slide");
    unsupported["outline"]["type"] = json!("interactive");
    assert!(course::prepare_openmaic_scene(&mut conn, "client_5", &unsupported).is_err());
}

#[test]
fn retry_reports_both_current_historical_and_unavailable_without_replacing_v1() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    assert!(
        archeaxis_domain::ui_state::existing_workspace_id(&conn)
            .unwrap()
            .is_none()
    );
    let source = material(&mut conn);
    let request = request(&source, "slide");
    let ticket = pending(&mut conn, "client_status", &request);
    let workspace = archeaxis_domain::ui_state::existing_workspace_id(&conn)
        .unwrap()
        .unwrap();
    let first = course::commit_openmaic_scene(
        &mut conn,
        "client_status",
        &request,
        &ticket,
        &result(&request, "canvas_status"),
    )
    .unwrap();
    let candidate_id = first["document"]["document_id"]
        .as_str()
        .unwrap()
        .to_owned();
    let source_id = source["document_id"].as_str().unwrap().to_owned();
    let before = conn.total_changes();
    match course::prepare_openmaic_scene(&mut conn, "client_status", &request).unwrap() {
        OpenMaicPreparation::Existing(receipt) => assert_eq!(receipt, first),
        _ => panic!("retry must read existing candidate"),
    }
    assert_eq!(
        conn.total_changes(),
        before,
        "existing retry must not write another identity"
    );
    assert_eq!(
        archeaxis_domain::ui_state::existing_workspace_id(&conn)
            .unwrap()
            .unwrap(),
        workspace
    );

    document::save(&mut conn, &candidate_id, 1, editor("later candidate edit")).unwrap();
    document::save(&mut conn, &source_id, 1, editor("later material edit")).unwrap();
    let historical =
        match course::prepare_openmaic_scene(&mut conn, "client_status", &request).unwrap() {
            OpenMaicPreparation::Existing(receipt) => receipt,
            _ => panic!("v1 remains the idempotent candidate"),
        };
    assert_eq!(historical["candidate_document_status"], "historical");
    assert_eq!(historical["source_snapshot_status"], "historical");
    assert_eq!(historical["document"], first["document"]);
    assert_eq!(historical["document"]["version"], 1);

    // A failed integrity recheck is unavailable, not evidence of a valid
    // current or historical snapshot. Only synthetic fixture rows are changed.
    conn.execute(
        "UPDATE document_versions SET content_sha256='corrupt' WHERE document_id=?1 AND version=2",
        [&candidate_id],
    )
    .unwrap();
    conn.execute(
        "UPDATE document_versions SET content_sha256='corrupt' WHERE document_id=?1 AND version=2",
        [&source_id],
    )
    .unwrap();
    let unavailable =
        match course::prepare_openmaic_scene(&mut conn, "client_status", &request).unwrap() {
            OpenMaicPreparation::Existing(receipt) => receipt,
            _ => panic!("v1 remains the idempotent candidate"),
        };
    assert_eq!(unavailable["candidate_document_status"], "unavailable");
    assert_eq!(unavailable["source_snapshot_status"], "unavailable");
    assert_eq!(unavailable["document"], first["document"]);
}

/// Frame bytes exactly as the domain function serializes them.
fn frame(request: &Value) -> String {
    let mut bytes = serde_json::to_vec(request).unwrap();
    bytes.push(b'\n');
    String::from_utf8(bytes).unwrap()
}

fn frame_sha(request: &Value) -> String {
    hex::encode(Sha256::digest(frame(request).as_bytes()))
}

fn commit(conn: &mut Connection, client: &str, request: &Value, canvas: &str) -> Value {
    let ticket = pending(conn, client, request);
    course::commit_openmaic_scene(conn, client, request, &ticket, &result(request, canvas)).unwrap()
}

#[test]
fn slide_candidate_reports_the_projection_loss_core_derived() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let request = request(&source, "slide");
    let stored = commit(&mut conn, "client_loss", &request, "canvas_loss");
    let saved = &stored["document"]["editor_json"]["attrs"][NAMESPACE];
    assert_eq!(saved["schema"], "archeaxis.openmaic-scene-document/v2");
    let contract = &saved["contract"];
    assert_eq!(
        contract["contract"],
        "archeaxis.openmaic-scene-projection/v2"
    );
    // The outline description and key points are never carried into a scene, and a
    // text slide also drops its lecture note. They are listed, not silently removed.
    assert_eq!(contract["lossless"], false);
    assert_eq!(
        contract["omitted"],
        json!([
            "content.extra",
            "content.remark",
            "outline.description",
            "outline.keyPoints"
        ])
    );
    assert_eq!(stored["projection"]["status"], "RECORDED");
    assert_eq!(stored["projection"]["derived_by"], "core");
    assert_eq!(stored["projection"]["report"], *contract);
    assert_eq!(
        stored["contract_version"],
        "archeaxis.openmaic-scene-document/v2"
    );
    // The complete request is still stored byte-for-byte, so the loss is a
    // projection loss in the scene, not deletion from the candidate Document.
    let saved_frame = saved["request_frame"].as_str().unwrap();
    assert_eq!(saved_frame, frame(&request));
    assert!(saved_frame.contains("SYNTHETIC original lecture note"));
    assert!(saved_frame.contains("retained input"));
    // A retry reads the same report rather than recomputing a different one.
    match course::prepare_openmaic_scene(&mut conn, "client_loss", &request).unwrap() {
        OpenMaicPreparation::Existing(value) => assert_eq!(value, stored),
        _ => panic!("the committed candidate must be found"),
    }
}

#[test]
fn playable_slide_and_quiz_are_distinguished_from_unplayable_content() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);

    let mut playable = request(&source, "slide");
    playable["content"]["elements"] = json!([
        {"id":"t1","type":"text","content":"可播放文本","left":40,"top":40,
         "width":320,"height":80,"rotate":0}
    ]);
    let stored = commit(&mut conn, "client_playable", &playable, "canvas_playable");
    let render = &stored["document"]["editor_json"]["attrs"][NAMESPACE]["render"];
    assert_eq!(render["schema"], "archeaxis.openmaic-scene-render/v1");
    assert_eq!(render["playable"], true);
    assert_eq!(render["renderer"], "openmaic-canvas-text");
    assert_eq!(render["counts"]["elements"], 1);
    assert_eq!(render["unsupported"], json!([]));
    assert_eq!(stored["render"]["report"], *render);
    assert_eq!(
        stored["document"]["editor_json"]["attrs"][NAMESPACE]["rendering_authorized"],
        false
    );

    // A media element is not drawn by the text renderer. The scene is still stored,
    // but the candidate says which element cannot be played instead of dropping it.
    let mut media = request(&source, "slide");
    media["outline"]["id"] = json!("outline_media");
    media["scene_id"] = json!("scene_media");
    media["content"]["elements"] = json!([
        {"id":"t1","type":"text","content":"文本","left":0,"top":0,"width":100,"height":50,"rotate":0},
        {"id":"m1","type":"image","src":"https://example.invalid/a.png"}
    ]);
    let stored = commit(&mut conn, "client_media", &media, "canvas_media");
    let render = &stored["document"]["editor_json"]["attrs"][NAMESPACE]["render"];
    assert_eq!(render["playable"], false);
    assert_eq!(render["counts"]["elements"], 2);
    assert_eq!(render["counts"]["unsupported"], 1);
    assert_eq!(
        render["unsupported"][0]["path"],
        "content.canvas.elements[1]"
    );
    assert_eq!(
        render["unsupported"][0]["reason"],
        "only text elements are rendered"
    );

    // The slide element list is only the ids it can key: absent geometry cannot be
    // drawn, so it is reported rather than defaulted silently.
    let mut unpositioned = request(&source, "slide");
    unpositioned["outline"]["id"] = json!("outline_blank");
    unpositioned["scene_id"] = json!("scene_blank");
    let stored = commit(&mut conn, "client_blank", &unpositioned, "canvas_blank");
    let render = &stored["document"]["editor_json"]["attrs"][NAMESPACE]["render"];
    assert_eq!(render["playable"], false);
    assert_eq!(
        render["unsupported"][0]["reason"],
        "element needs bounded canvas geometry"
    );

    // A quiz without a question type or with a non-list answer cannot be scored.
    let mut quiz = request(&source, "quiz");
    quiz["outline"]["id"] = json!("outline_quiz");
    quiz["scene_id"] = json!("scene_quiz");
    let stored = commit(&mut conn, "client_quiz", &quiz, "unused");
    let render = &stored["document"]["editor_json"]["attrs"][NAMESPACE]["render"];
    assert_eq!(render["playable"], false);
    assert_eq!(render["counts"]["questions"], 1);
    assert_eq!(
        render["unsupported"][0]["reason"],
        "only single/multiple/short_answer questions are scored"
    );
}

#[test]
fn one_fixed_png_slide_checks_the_source_and_cas_before_dispatch_and_publish() {
    use archeaxis_domain::source::{self, ImportOutcome};
    use archeaxis_store_sqlite::raw_objects;
    use base64::{Engine, engine::general_purpose::STANDARD};

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let material = material(&mut conn);
    let png = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBY8AAAAASUVORK5CYII=").unwrap();
    let register = |conn: &mut Connection, bytes: &[u8]| match source::import_source(
        conn,
        bytes,
        "picture.png",
        None,
    )
    .unwrap()
    {
        ImportOutcome::Imported { source_id, sha256 }
        | ImportOutcome::Duplicate { source_id, sha256 } => (source_id, sha256),
    };
    let (source_id, sha256) = register(&mut conn, &png);
    let mut slide = request(&material, "slide");
    let picture = json!({"id":"image_1","type":"image","src":"donor_asset_1","left":10,"top":20,"width":320,"height":200,
        "rotate":0,"fixedRatio":true,"source_reference":{"kind":"source","source_id":source_id,"sha256":sha256}});
    slide["content"]["elements"] = json!([picture]);

    let mut mismatch = slide.clone();
    mismatch["content"]["elements"][0]["source_reference"]["sha256"] = json!("0".repeat(64));
    assert!(course::prepare_openmaic_scene(&mut conn, "wrong_picture_pin", &mismatch).is_err());
    let mut second = slide.clone();
    second["content"]["elements"] = json!([picture, picture]);
    assert!(course::prepare_openmaic_scene(&mut conn, "two_pictures", &second).is_err());
    let mut wide_png = png.clone();
    wide_png[16..20].copy_from_slice(&4097_u32.to_be_bytes());
    let (wide_id, wide_sha) = register(&mut conn, &wide_png);
    let mut wide = slide.clone();
    wide["content"]["elements"][0]["source_reference"] =
        json!({"kind":"source","source_id":wide_id,"sha256":wide_sha});
    assert!(course::prepare_openmaic_scene(&mut conn, "wide_picture", &wide).is_err());

    let id = "fixed_slide_picture";
    let ticket = pending(&mut conn, id, &slide);
    let worker = result(&slide, "bound_picture");
    let path_in_cas = raw_objects::root(&conn).unwrap().join(&sha256);
    std::fs::write(&path_in_cas, b"not the registered bytes").unwrap();
    assert!(course::commit_openmaic_scene(&mut conn, id, &slide, &ticket, &worker).is_err());
    let document_id = course::openmaic_scene_document_id(id);
    assert!(matches!(
        document::read(&conn, &document_id, None),
        Err(document::Error::NotFound)
    ));
    std::fs::write(&path_in_cas, &png).unwrap();
    let stored = course::commit_openmaic_scene(&mut conn, id, &slide, &ticket, &worker).unwrap();
    assert_eq!(
        stored["render"]["report"]["renderer"],
        "openmaic-canvas-static"
    );
    assert_eq!(stored["render"]["report"]["playable"], true);
    assert_eq!(stored["render"]["report"]["unsupported"], json!([]));
    drop(conn);
    let cold = init_workspace(path.to_str().unwrap()).unwrap();
    let doc = document::read(&cold, &document_id, Some(1)).unwrap();
    assert_eq!(
        doc["editor_json"]["attrs"][NAMESPACE]["worker_document"]["scene"]["content"]["canvas"]["elements"]
            [0],
        picture
    );
    let report = course::openmaic_package_projection(&cold, &[document_id]).unwrap();
    assert_eq!(report["scenes"][0]["renderer"], "openmaic-canvas-static");
    assert_eq!(report["renderer_executed"], false);
}

#[test]
fn fixed_mp4_slide_preserves_one_bound_manual_playback_step() {
    use archeaxis_domain::source::{self, ImportOutcome};
    use archeaxis_store_sqlite::raw_objects;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let material = material(&mut conn);
    let mp4 = include_bytes!("../../../tests/fixtures/golden/golden-video-anchor.mp4");
    let ImportOutcome::Imported { source_id, sha256 } =
        source::import_source(&mut conn, mp4, "fixed.mp4", None).unwrap()
    else {
        panic!("fresh workspace must register the exact MP4");
    };
    let video = json!({"id":"video_1","type":"video","src":"donor_movie","autoplay":false,"ext":"mp4",
        "left":10,"top":20,"width":320,"height":200,"rotate":0,
        "source_reference":{"kind":"source","source_id":source_id,"sha256":sha256}});
    let action = json!({"id":"play_1","type":"play_video","elementId":"video_1"});
    let mut slide = request(&material, "slide");
    slide["content"]["elements"] = json!([video]);
    slide["actions"] = json!([action]);

    let mut wrong = slide.clone();
    wrong["actions"][0]["elementId"] = json!("other");
    assert!(course::prepare_openmaic_scene(&mut conn, "wrong_video_target", &wrong).is_err());
    let mut auto = slide.clone();
    auto["content"]["elements"][0]["autoplay"] = json!(true);
    assert!(course::prepare_openmaic_scene(&mut conn, "video_autoplay", &auto).is_err());
    let mut two = slide.clone();
    two["content"]["elements"] = json!([video, video]);
    assert!(course::prepare_openmaic_scene(&mut conn, "two_videos", &two).is_err());
    let mut bad_file = mp4.to_vec();
    bad_file[4..8].copy_from_slice(b"free");
    let ImportOutcome::Imported {
        source_id: bad_id,
        sha256: bad_sha,
    } = source::import_source(&mut conn, &bad_file, "fake.mp4", None).unwrap()
    else {
        panic!("distinct bytes must register a distinct source");
    };
    let mut bad = slide.clone();
    bad["content"]["elements"][0]["source_reference"] =
        json!({"kind":"source","source_id":bad_id,"sha256":bad_sha});
    assert!(course::prepare_openmaic_scene(&mut conn, "fake_mp4", &bad).is_err());

    let id = "fixed_video_slide";
    let ticket = pending(&mut conn, id, &slide);
    let worker = result(&slide, "bound_video");
    let path_in_cas = raw_objects::root(&conn).unwrap().join(&sha256);
    std::fs::write(&path_in_cas, &bad_file).unwrap();
    assert!(course::commit_openmaic_scene(&mut conn, id, &slide, &ticket, &worker).is_err());
    std::fs::write(&path_in_cas, mp4).unwrap();
    let stored = course::commit_openmaic_scene(&mut conn, id, &slide, &ticket, &worker).unwrap();
    assert_eq!(
        stored["render"]["report"]["renderer"],
        "openmaic-canvas-static"
    );
    assert_eq!(stored["render"]["report"]["playable"], true);
    drop(conn);
    let cold = init_workspace(path.to_str().unwrap()).unwrap();
    let document_id = course::openmaic_scene_document_id(id);
    let doc = document::read(&cold, &document_id, Some(1)).unwrap();
    let scene = &doc["editor_json"]["attrs"][NAMESPACE]["worker_document"]["scene"];
    assert_eq!(scene["content"]["canvas"]["elements"][0], video);
    assert_eq!(scene["actions"], json!([action]));
    assert_eq!(
        course::openmaic_package_projection(&cold, &[document_id]).unwrap()["renderer_executed"],
        false
    );
}

#[test]
fn legacy_v1_candidate_reads_with_an_explicit_not_recorded_report() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let request = request(&source, "slide");
    let worker = result(&request, "legacy_canvas");
    let attrs = json!({
        "schema":"archeaxis.openmaic-scene-document/v1",
        "create_request_id":"client_legacy",
        "input_sha256":frame_sha(&request),
        "request_frame":frame(&request),
        "worker_document":worker,
        "source_snapshot_status_at_commit":"current",
        "source_derivation":"client_declared_unverified",
        "rendering_authorized":false,
        "human_review_required":true,
    });
    let editor = json!({"type":"doc","attrs":{NAMESPACE:attrs},
        "content":[{"type":"paragraph","attrs":{"block_id":"openmaic_scene_candidate"},
            "content":[{"type":"text","text":"legacy candidate"}]}]});
    let internal = course::openmaic_internal_request_id("client_legacy");
    let seeded = document::create_optional_with_request(
        &mut conn,
        None,
        None,
        "legacy candidate",
        editor,
        Some(&internal),
    )
    .unwrap();
    assert_eq!(
        seeded["document_id"],
        course::openmaic_scene_document_id("client_legacy")
    );
    let read = match course::prepare_openmaic_scene(&mut conn, "client_legacy", &request).unwrap() {
        OpenMaicPreparation::Existing(value) => value,
        _ => panic!("a seeded v1 candidate must be readable"),
    };
    assert_eq!(
        read["contract_version"],
        "archeaxis.openmaic-scene-document/v1"
    );
    assert_eq!(read["projection"]["status"], "NOT_RECORDED");
    assert_eq!(read["render"]["status"], "NOT_RECORDED");
    assert!(read["projection"].get("report").is_none());
    assert_eq!(read["document"]["document_id"], seeded["document_id"]);
    // A v1 candidate is never rewritten in place, and a request that differs from
    // its stored frame still conflicts rather than silently upgrading the version.
    let mut changed = request.clone();
    changed["outline"]["title"] = json!("different title");
    assert!(course::prepare_openmaic_scene(&mut conn, "client_legacy", &changed).is_err());
    assert_eq!(
        document::read(&conn, seeded["document_id"].as_str().unwrap(), Some(1)).unwrap()["editor_json"],
        seeded["editor_json"]
    );
}

#[test]
fn tampered_projection_or_render_report_is_refused_on_readback() {
    for change in ["contract", "render"] {
        let dir = tempfile::tempdir().unwrap();
        let mut conn =
            init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
        let source = material(&mut conn);
        let request = request(&source, "slide");
        let stored = commit(&mut conn, "client_tamper", &request, "canvas_tamper");
        let id = stored["document"]["document_id"]
            .as_str()
            .unwrap()
            .to_owned();
        let editor = document::read(&conn, &id, Some(1)).unwrap()["editor_json"].clone();
        let mut tampered = editor.clone();
        let saved = &mut tampered["attrs"][NAMESPACE];
        if change == "contract" {
            saved["contract"]["omitted"] = json!([]);
            saved["contract"]["lossless"] = json!(true);
        } else {
            // Flip the stored verdict instead of writing a fixed `true`: a text slide is
            // already playable, so a fixed value would not actually tamper with the report.
            let playable = saved["render"]["playable"].as_bool().unwrap();
            saved["render"]["playable"] = json!(!playable);
        }
        document::save(&mut conn, &id, 1, tampered).unwrap();
        assert!(
            course::prepare_openmaic_scene(&mut conn, "client_tamper", &request).is_err(),
            "{change}"
        );
    }
}

#[test]
fn unsupported_scene_version_or_kind_is_named_before_any_worker() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let source = material(&mut conn);
    let slide = request(&source, "slide");
    assert_eq!(course::openmaic_refusal(&slide), None);
    assert_eq!(course::openmaic_refusal(&request(&source, "quiz")), None);

    let mut interactive = slide.clone();
    interactive["outline"]["type"] = json!("interactive");
    let refusal = course::openmaic_refusal(&interactive).unwrap();
    assert_eq!(refusal["reason"], "UNSUPPORTED_SCENE");
    assert_eq!(refusal["scene_type"], "interactive");
    assert_eq!(refusal["supported_scene_types"], json!(["slide", "quiz"]));

    let mut future = slide.clone();
    future["schema"] = json!("archeaxis.openmaic-scene-build/v2");
    let refusal = course::openmaic_refusal(&future).unwrap();
    assert_eq!(refusal["reason"], "UNSUPPORTED_REQUEST_VERSION");
    assert_eq!(refusal["declared"], "archeaxis.openmaic-scene-build/v2");

    let mut versioned = slide.clone();
    versioned["content"]["schemaVersion"] = json!(2);
    let refusal = course::openmaic_refusal(&versioned).unwrap();
    assert_eq!(refusal["reason"], "UNSUPPORTED_SCENE_VERSION");
    assert_eq!(refusal["declared"], 2);
    assert_eq!(refusal["supported_scene_versions"], json!([1]));

    // The same declarations are refused at the write boundary even when a caller
    // skips the naming pre-check, and none of them creates a worker ticket.
    for request in [interactive, future, versioned] {
        assert!(course::prepare_openmaic_scene(&mut conn, "client_refuse", &request).is_err());
    }
    let count: i64 = conn
        .query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn pending_ticket_cannot_cross_workspaces_with_identical_material_and_epoch() {
    let dir = tempfile::tempdir().unwrap();
    let mut left = init_workspace(dir.path().join("left.sqlite").to_str().unwrap()).unwrap();
    let mut right = init_workspace(dir.path().join("right.sqlite").to_str().unwrap()).unwrap();
    let left_source = document::create_optional_with_request(
        &mut left,
        None,
        None,
        "Same",
        editor("identical synthetic source"),
        Some("same_material"),
    )
    .unwrap();
    let right_source = document::create_optional_with_request(
        &mut right,
        None,
        None,
        "Same",
        editor("identical synthetic source"),
        Some("same_material"),
    )
    .unwrap();
    assert_eq!(left_source["document_id"], right_source["document_id"]);
    assert_eq!(
        left_source["content_sha256"],
        right_source["content_sha256"]
    );
    assert_eq!(
        authorization_fence::authorization_epoch(&left).unwrap(),
        None
    );
    assert_eq!(
        authorization_fence::authorization_epoch(&right).unwrap(),
        None
    );
    let request = request(&left_source, "slide");
    let left_pending = pending(&mut left, "client_cross", &request);
    let right_pending = pending(&mut right, "client_cross", &request);
    let left_id = archeaxis_domain::ui_state::existing_workspace_id(&left)
        .unwrap()
        .unwrap();
    let right_id = archeaxis_domain::ui_state::existing_workspace_id(&right)
        .unwrap()
        .unwrap();
    assert_ne!(left_id, right_id);
    assert!(
        course::commit_openmaic_scene(
            &mut right,
            "client_cross",
            &request,
            &left_pending,
            &result(&request, "crossed")
        )
        .is_err()
    );
    let count: i64 = right
        .query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 1);
    assert!(
        course::commit_openmaic_scene(
            &mut right,
            "client_cross",
            &request,
            &right_pending,
            &result(&request, "owned")
        )
        .is_ok()
    );
}
