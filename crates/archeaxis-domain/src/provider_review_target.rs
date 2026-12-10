//! Admission of human-selected canonical review targets in a DeepTutor journal.
use crate::{
    document::{self, Error},
    knowledge, learning,
    object_reference::Reference,
    provider_learning,
    provider_material_grant::{Snapshot, valid_snapshot_shape},
    provider_teaching_feedback as feedback,
    research::{RELATION_SCHEMA, Relations},
    ui_state,
};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const JOURNEY_NAMESPACE: &str = "archeaxis_deeptutor_journey";
const JOURNEY_SCHEMA: &str = "archeaxis.deeptutor-journey/v1";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReviewTarget {
    item_key: String,
    assessment_id: String,
    knowledge_id: String,
    knowledge_version: String,
    #[serde(deserialize_with = "Option::deserialize")]
    source_id: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    anchor_id: Option<String>,
    activity_id: String,
    attempt_id: String,
    feedback: Snapshot,
}

#[derive(Serialize, Deserialize, PartialEq)]
struct JourneyIdentity {
    // Field order matches the existing frontend journey request ID wire format.
    material: Snapshot,
    workspace_id: String,
    restore_epoch: String,
}

impl JourneyIdentity {
    fn request_id(&self) -> Result<String, Error> {
        let basis = serde_json::to_string(self)
            .map_err(|_| Error::Invalid("DeepTutor journey identity unavailable"))?;
        Ok(format!("dt_journey_{}", provider_learning::digest(&basis)))
    }
}

fn snapshot(conn: &Connection, pin: &Snapshot) -> Result<Value, Error> {
    if !valid_snapshot_shape(pin) {
        return Err(Error::Invalid("invalid DeepTutor review document snapshot"));
    }
    let saved = document::read_verified(conn, &pin.document_id, Some(pin.version))?;
    if saved["content_sha256"] != pin.content_sha256 {
        return Err(Error::Invalid("DeepTutor review document hash mismatch"));
    }
    Ok(saved)
}

fn check_learning_target(
    conn: &Connection,
    material: &Value,
    target: &ReviewTarget,
) -> Result<(), Error> {
    let assessment = learning::assessment_for_item_key(conn, &target.item_key)?;
    if !assessment.is_some_and(|saved| {
        saved.assessment_id == target.assessment_id
            && saved.knowledge_id == target.knowledge_id
            && saved.knowledge_version == target.knowledge_version
            && saved.source_id == target.source_id
            && saved.anchor_id == target.anchor_id
    }) || !knowledge::currentness(conn, &target.knowledge_id)?
        .is_some_and(|saved| saved.active && saved.status == "accepted")
    {
        return Err(Error::Invalid(
            "DeepTutor review assessment is stale or mismatched",
        ));
    }

    // An immutable Source record can be shared by several edited Document versions.
    // Use the explicit canonical relation saved inside the exact material version.
    let linked = serde_json::from_value::<Relations>(
        material["editor_json"]["attrs"]["archeaxis_relations"].clone(),
    )
    .is_ok_and(|relations| {
        relations.schema == RELATION_SCHEMA
            && relations.relations.iter().any(|relation| {
                matches!(&relation.target, Reference::Knowledge { knowledge_id }
                if knowledge_id == &target.knowledge_id)
            })
    });
    if !linked {
        return Err(Error::Invalid(
            "DeepTutor review knowledge is not linked in the pinned material version",
        ));
    }
    Ok(())
}

pub(crate) fn validate_transition(
    conn: &Connection,
    document_id: &str,
    expected: i64,
    editor: &Value,
) -> Result<(), Error> {
    let journey = &editor["attrs"][JOURNEY_NAMESPACE];
    let Some(raw) = journey.get("review_target") else {
        return Ok(());
    };
    let target: ReviewTarget = serde_json::from_value(raw.clone())
        .map_err(|_| Error::Invalid("invalid DeepTutor review target"))?;
    let identity: JourneyIdentity = serde_json::from_value(journey.clone())
        .map_err(|_| Error::Invalid("invalid DeepTutor review journey identity"))?;
    if journey["schema"] != JOURNEY_SCHEMA
        || journey["activity"]["activity_id"] != target.activity_id
        || journey["attempt_id"] != target.attempt_id
        || journey["feedback"] != raw["feedback"]
        || target.item_key.trim().is_empty()
        || target.item_key.len() > 1024
        || target.knowledge_version != target.knowledge_id
        || !provider_learning::token(&target.activity_id, 128)
        || !provider_learning::token(&target.attempt_id, 128)
    {
        return Err(Error::Invalid(
            "DeepTutor review target differs from the saved journey",
        ));
    }
    let request_id = identity.request_id()?;
    if document_id != format!("doc_req_{}", provider_learning::digest(&request_id)) {
        return Err(Error::Invalid("DeepTutor review journal document mismatch"));
    }

    if expected > 0 {
        let previous = document::read_verified(conn, document_id, Some(expected))?;
        let prior = &previous["editor_json"]["attrs"][JOURNEY_NAMESPACE];
        // Retain an existing pin as history after supersession. A changed pin must
        // pass admission anew, and the UI must re-check currentness before opening it.
        if prior["review_target"] == *raw
            && prior["material"] == journey["material"]
            && prior["activity"]["activity_id"] == journey["activity"]["activity_id"]
            && prior["attempt_id"] == journey["attempt_id"]
            && prior["feedback"] == journey["feedback"]
        {
            return Ok(());
        }
    }

    if ui_state::existing_workspace_id(conn)
        .map_err(|_| Error::Invalid("DeepTutor review workspace identity unavailable"))?
        .as_deref()
        != Some(identity.workspace_id.as_str())
        || ui_state::epoch(conn)
            .map_err(|_| Error::Invalid("DeepTutor review restore epoch unavailable"))?
            != identity.restore_epoch
    {
        return Err(Error::Invalid(
            "DeepTutor review workspace or restore epoch mismatch",
        ));
    }
    let material = snapshot(conn, &identity.material)?;
    check_learning_target(conn, &material, &target)?;

    let activity = provider_learning::activity(conn, &target.activity_id)
        .map_err(|_| Error::Invalid("DeepTutor review activity unavailable"))?;
    let submitted: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM learning_provider_attempts
                       WHERE activity_id=?1 AND attempt_id=?2
                       AND state='submitted' AND origin_restore_epoch=?3)",
        params![
            target.activity_id,
            target.attempt_id,
            identity.restore_epoch
        ],
        |row| row.get(0),
    )?;
    if activity.provider.id != "deeptutor" || activity.material != identity.material || !submitted {
        return Err(Error::Invalid(
            "DeepTutor review requires the submitted attempt for the pinned material",
        ));
    }

    let candidate = snapshot(conn, &target.feedback)?;
    let saved = &candidate["editor_json"]["attrs"][feedback::DOCUMENT_NAMESPACE];
    if target.feedback.version != 1
        || saved["schema"] != feedback::DOCUMENT_SCHEMA
        || saved["session_id"] != request_id
        || saved["generation_route"] != feedback::GENERATION_ROUTE
        || !saved["create_request_id"].as_str().is_some_and(|request| {
            feedback::teaching_feedback_document_id(request) == target.feedback.document_id
        })
    {
        return Err(Error::Invalid(
            "DeepTutor review feedback is not from the pinned journey session",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{anchor, source};
    use serde_json::json;

    fn pin(document: &Value) -> Snapshot {
        Snapshot {
            document_id: document["document_id"].as_str().unwrap().into(),
            version: document["version"].as_i64().unwrap(),
            content_sha256: document["content_sha256"].as_str().unwrap().into(),
        }
    }

    fn feedback_document(conn: &mut Connection, session_id: &str, request_id: &str) -> Snapshot {
        let request = feedback::TeachingFeedbackRequest {
            create_request_id: request_id.into(),
            session_id: session_id.into(),
            turn_id: request_id.into(),
            profile: None,
            current_message: "Revisit the selected material".into(),
            objective_ids: vec!["practice".into()],
            focus_objective_id: "practice".into(),
            updates: vec![json!({"kind":"observation","op":"upsert"})],
            include_history: false,
        };
        let feedback::TeachingFeedbackPreparation::Pending(prepared) =
            feedback::prepare_teaching_feedback(conn, &request).unwrap()
        else {
            panic!("the test feedback request must be new");
        };
        let generation = feedback::TeachingFeedbackGeneration {
            worker_document: json!({"schema":feedback::WORKER_SCHEMA,"request_id":request_id,
                "status":"UPDATED","profile":{},"guidance":{},"changed_fields":[]}),
        };
        pin(
            &feedback::commit_teaching_feedback(conn, &request, &prepared, &generation).unwrap()["document"],
        )
    }

    #[test]
    fn links_only_the_fixed_material_feedback_attempt_and_canonical_assessment() {
        let directory = tempfile::tempdir().unwrap();
        let db_path = directory.path().join("review.sqlite");
        let mut conn = archeaxis_store_sqlite::init_workspace(db_path.to_str().unwrap()).unwrap();
        let source::ImportOutcome::Imported { source_id, sha256 } =
            source::import_source(&mut conn, b"original material", "material.txt", None).unwrap()
        else {
            panic!("the test source must be new");
        };
        let anchor_id = anchor::add_anchor(&mut conn, &source_id, &sha256, "{}").unwrap();
        let k = knowledge::create_knowledge(
            &mut conn,
            "OBSERVATION",
            "learner-reviewed source",
            "accepted",
            None,
            Some(&anchor_id),
            "human",
        )
        .unwrap();
        let item_key = "review-item";
        learning::record_card_reference(&mut conn, item_key, &k, None).unwrap();
        let assessment = learning::create_assessment(&mut conn, item_key, &k).unwrap();
        let doc = document::create_optional(&mut conn, Some(&source_id), Some(&sha256), "material", json!({
            "type":"doc","content":[],"attrs":{"archeaxis_relations":{"schema":RELATION_SCHEMA,"relations":[
                {"id":"learning-basis","kind":"related","label":"Learning basis","target":{"kind":"knowledge","knowledge_id":k}}
            ]}}
        })).unwrap();
        let material = pin(&doc);
        let identity = JourneyIdentity {
            material: material.clone(),
            workspace_id: ui_state::workspace_id(&conn).unwrap(),
            restore_epoch: ui_state::epoch(&conn).unwrap(),
        };
        let session_id = identity.request_id().unwrap();
        let feedback_pin = feedback_document(&mut conn, &session_id, "feedback_one");
        let unrelated_feedback = feedback_document(&mut conn, "other_session", "feedback_other");
        let grant = document::create_optional(&mut conn, None, None, "permission", json!({
            "type":"doc","content":[],"attrs":{"archeaxis_provider_material_grant":{
                "schema":"archeaxis.provider-material-grant/v1","purpose":"practice","consumer":"deeptutor",
                "operations":["practice"],"material":material,"authorization_basis":"human choice","expires_at":null,"state":"granted"
            }}
        })).unwrap();
        let activity = provider_learning::Activity {
            activity_id: "activity".into(),
            material,
            provider: provider_learning::Provider {
                id: "deeptutor".into(),
                version: "1.7.1".into(),
            },
            question: provider_learning::Question {
                question_id: "question".into(),
                question_version: "1".into(),
            },
            grant: Some(pin(&grant)),
        };
        provider_learning::create(&mut conn, &activity).unwrap();
        provider_learning::start(
            &mut conn,
            "activity",
            &provider_learning::Start {
                attempt_id: "attempt".into(),
            },
        )
        .unwrap();

        let mut editor = json!({"type":"doc","content":[],"attrs":{(JOURNEY_NAMESPACE):{
            "schema":JOURNEY_SCHEMA,"material":identity.material,"workspace_id":identity.workspace_id,"restore_epoch":identity.restore_epoch,
            "activity":activity,"attempt_id":"attempt","feedback":feedback_pin
        }}});
        let journal = document::create_optional_with_request(
            &mut conn,
            None,
            None,
            "journey",
            editor.clone(),
            Some(&session_id),
        )
        .unwrap();
        let journal_id = journal["document_id"].as_str().unwrap();
        let review_target = json!({"item_key":item_key,"assessment_id":assessment.assessment_id,
            "knowledge_id":k,"knowledge_version":k,"source_id":source_id,"anchor_id":anchor_id,
            "activity_id":"activity","attempt_id":"attempt","feedback":feedback_pin});
        editor["attrs"][JOURNEY_NAMESPACE]["review_target"] = review_target.clone();
        assert!(matches!(
            document::save(&mut conn, journal_id, 1, editor.clone()),
            Err(Error::Invalid(
                "DeepTutor review requires the submitted attempt for the pinned material"
            ))
        ));
        provider_learning::submit(
            &mut conn,
            "activity",
            "attempt",
            &provider_learning::Submission {
                client_event_id: "practice_event".into(),
                answer: "the original answer".into(),
                provider_correct: None,
                self_report: true,
                rating: None,
            },
        )
        .unwrap();

        let mut wrong = editor.clone();
        wrong["attrs"][JOURNEY_NAMESPACE]["feedback"] = json!(unrelated_feedback);
        wrong["attrs"][JOURNEY_NAMESPACE]["review_target"]["feedback"] = json!(unrelated_feedback);
        assert!(matches!(
            document::save(&mut conn, journal_id, 1, wrong),
            Err(Error::Invalid(
                "DeepTutor review feedback is not from the pinned journey session"
            ))
        ));
        let revised = document::save(
            &mut conn,
            &identity.material.document_id,
            1,
            json!({"type":"doc","content":[]}),
        )
        .unwrap();
        assert_eq!(revised["source_id"], doc["source_id"]);
        assert_eq!(revised["source_revision"], doc["source_revision"]);
        let mut wrong = editor.clone();
        let wrong_identity = JourneyIdentity {
            material: pin(&revised),
            ..identity
        };
        wrong["attrs"][JOURNEY_NAMESPACE]["material"] = json!(wrong_identity.material);
        assert!(matches!(
            document::create_optional_with_request(
                &mut conn,
                None,
                None,
                "another journey",
                wrong,
                Some(&wrong_identity.request_id().unwrap())
            ),
            Err(Error::Invalid(
                "DeepTutor review knowledge is not linked in the pinned material version"
            ))
        ));

        let saved = document::save(&mut conn, journal_id, 1, editor.clone()).unwrap();
        assert_eq!(saved["version"], 2);
        let cold = Connection::open(db_path).unwrap();
        let exact = document::read(&cold, journal_id, Some(2)).unwrap();
        assert_eq!(
            exact["editor_json"]["attrs"][JOURNEY_NAMESPACE]["review_target"],
            review_target
        );
        let events: i64 = cold
            .query_row("SELECT count(*) FROM learning_events", [], |row| row.get(0))
            .unwrap();
        assert_eq!(events, 0);
        drop(cold);
        knowledge::review(&mut conn, &k, "deprecated", "human", None, None).unwrap();
        // Continuing with the same saved pin is an ordinary journal write.
        editor["attrs"][JOURNEY_NAMESPACE]["reflection"] = json!("later note");
        document::save(&mut conn, journal_id, 2, editor.clone()).unwrap();
        // A subsequent rebind must re-check currentness.
        let journal = editor["attrs"][JOURNEY_NAMESPACE].as_object_mut().unwrap();
        journal.remove("review_target");
        document::save(&mut conn, journal_id, 3, editor.clone()).unwrap();
        editor["attrs"][JOURNEY_NAMESPACE]["review_target"] = review_target;
        assert!(matches!(
            document::save(&mut conn, journal_id, 4, editor),
            Err(Error::Invalid(
                "DeepTutor review assessment is stale or mismatched"
            ))
        ));
    }
}
