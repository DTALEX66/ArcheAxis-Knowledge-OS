use super::*;
use crate::{anchor, course, document, knowledge, learning as study, source, teaching};
use serde_json::json;

fn workspace() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("objects.sqlite");
    let conn = archeaxis_store_sqlite::init_workspace(db.to_str().unwrap()).unwrap();
    (dir, conn)
}

fn read(conn: &Connection, only: Option<&Pin>) -> Vec<Resource> {
    conn.execute_batch("PRAGMA query_only=ON").unwrap();
    let rows = load(conn, only).unwrap();
    conn.execute_batch("PRAGMA query_only=OFF").unwrap();
    assert!(only.is_none() || rows.len() <= 1);
    assert!(
        rows.iter()
            .all(|item| only.is_some() || item.detail.is_none())
    );
    rows
}

fn one<'a>(rows: &'a [Resource], kind: &str, id: &str) -> &'a Resource {
    rows.iter()
        .find(|r| r.pin.kind == kind && r.pin.id == id)
        .unwrap()
}

fn kid(conn: &mut Connection) -> String {
    knowledge::create_knowledge(
        conn,
        "PERSONAL_DEFINITION",
        "独立学习样本",
        "accepted",
        None,
        None,
        "human",
    )
    .unwrap()
}

fn editor(text: &str) -> Value {
    json!({"type":"doc","content":[{"type":"paragraph","attrs":{"block_id":"line1"},
        "content":[{"type":"text","text":text}]}]})
}

#[test]
fn document_identity_binds_both_number_and_digest() {
    let (_dir, mut conn) = workspace();
    let a = document::create_optional(&mut conn, None, None, "同名", editor("第一版")).unwrap();
    let id = a["document_id"].as_str().unwrap();
    let b = document::create_optional(&mut conn, None, None, "同名", editor("另一对象")).unwrap();
    let key = document_pin(id, 1, a["content_sha256"].as_str().unwrap());
    let v2 = document::save(&mut conn, id, 1, editor("第二版")).unwrap();
    let list = read(&conn, None);
    assert_eq!(list.len(), 2);
    assert_eq!(one(&list, "document", id).version, Some(2));
    assert_eq!(
        one(&list, "document", b["document_id"].as_str().unwrap()).category,
        "note"
    );
    let fixed = read(&conn, Some(&key));
    assert_eq!(fixed[0].detail.as_deref(), Some("第一版"));
    assert_eq!(fixed[0].status, "historical");
    let mismatched = document_pin(id, 1, v2["content_sha256"].as_str().unwrap());
    assert!(read(&conn, Some(&mismatched)).is_empty());
    assert!(read(&conn, Some(&pin("knowledge", id, id))).is_empty());
}

#[test]
fn old_pin_and_research_link_cannot_reveal_a_now_private_record() {
    let (_dir, mut conn) = workspace();
    let old =
        document::create_optional(&mut conn, None, None, "旧笔记", editor("原有个人内容")).unwrap();
    let id = old["document_id"].as_str().unwrap();
    let v1 = document_pin(id, 1, old["content_sha256"].as_str().unwrap());
    let research = json!({"type":"doc","attrs":{"archeaxis_research":{
        "schema":"archeaxis.research/v1","question":"合成研究问题",
        "materials":[{"id":"m1","note":"only-when-visible",
            "reference":{"kind":"document","document_id":id,"version":1,"block_id":"line1"}}],
        "hypotheses":[],"methods":[],"experiments":[],"counterevidence":[],
        "conclusions":[],"unresolved":[]}},"content":[]});
    let project = document::create_optional(&mut conn, None, None, "合成研究", research).unwrap();
    let before = read(&conn, None);
    let link = one(
        &before,
        "document",
        project["document_id"].as_str().unwrap(),
    );
    assert!(link.relations.contains(&v1));
    let mut updated = editor("internal-only");
    updated["attrs"] = json!({"archeaxis_deeptutor_teaching_feedback_candidate":{}});
    document::save(&mut conn, id, 1, updated).unwrap();
    assert!(read(&conn, Some(&v1)).is_empty());
    let visible = read(&conn, None);
    assert_eq!(visible.len(), 1);
    assert!(visible[0].relations.is_empty());
    assert!(!visible[0].search_text.contains("only-when-visible"));
    assert!(
        !serde_json::to_string(&read(&conn, Some(&link.pin)))
            .unwrap()
            .contains("internal-only")
    );
}

#[test]
fn original_transform_anchor_and_course_have_independent_pins() {
    let (_dir, mut conn) = workspace();
    let source::ImportOutcome::Imported {
        source_id: sid,
        sha256: sha,
    } = source::import_source(&mut conn, b"stable source", "sample.md", None).unwrap()
    else {
        unreachable!()
    };
    let tid = source::record_transform(&mut conn, &sid, "fixture", "derived", None).unwrap();
    let aid = anchor::add_anchor(
        &mut conn,
        &sid,
        &sha,
        r#"{"type":"text","start":0,"end":6,"private":"never-return"}"#,
    )
    .unwrap();
    let k = knowledge::create_knowledge(
        &mut conn,
        "FACTUAL_CLAIM",
        "stable",
        "accepted",
        None,
        Some(&aid),
        "human",
    )
    .unwrap();
    let manifest = json!({"schema":"archeaxis.course-manifest/v1","manifest_id":"m1","title":"示例",
        "domain_pack_id":"general","status":"candidate","knowledge_components":[{"component_id":"c1",
        "kind":"fact","title":"固定证据","statement":"stable","source_ids":[sid],"prerequisite_ids":[]}],
        "learning_objectives":[{"objective_id":"o1","title":"定位","statement":"验证来源","knowledge_component_ids":["c1"]}],
        "artifacts":[{"schema":"archeaxis.courseware-artifact/v1","artifact_id":"a1","artifact_type":"lesson","title":"示例讲义",
        "domain_pack_id":"general","source_ids":[sid],"knowledge_ids":["c1"],"renderer":"native-lesson","renderer_version":"1.0.0",
        "status":"candidate","interactive":false,"derived_only":true,"human_review_required":true}]});
    course::create_candidate(
        &mut conn,
        &manifest,
        &[course::CourseBinding {
            component_id: "c1".into(),
            knowledge_id: k.clone(),
            knowledge_version: k.clone(),
            source_id: sid.clone(),
            source_revision: sha.clone(),
        }],
    )
    .unwrap();
    let all = read(&conn, None);
    assert_eq!(all.len(), 6);
    let original = one(&all, "source", &sid);
    assert_eq!(original.pin.revision, sha);
    let transform = one(&all, "transform", &tid.to_string());
    assert!(transform.relations.contains(&original.pin));
    assert_eq!(
        read(&conn, Some(&transform.pin))[0].detail.as_deref(),
        Some("derived")
    );
    let anchor = one(&all, "anchor", &aid);
    assert_eq!(anchor.locator.as_ref().unwrap()["start"], 0);
    assert!(
        !serde_json::to_string(&all)
            .unwrap()
            .contains("never-return")
    );
    assert!(one(&all, "knowledge", &k).relations.contains(&anchor.pin));
    let course = one(&all, "course", "m1");
    assert!(course.relations.contains(&one(&all, "artifact", "a1").pin));
    assert!(one(&all, "artifact", "a1").created_at.is_none());
    knowledge::review(&mut conn, &k, "deprecated", "human", None, None).unwrap();
    assert_eq!(read(&conn, Some(&course.pin))[0].status, "stale");
}

#[test]
fn deprecation_removes_assessment_and_card_but_keeps_ledger_entry() {
    let (_dir, mut conn) = workspace();
    let k = kid(&mut conn);
    study::record_card_reference(&mut conn, "card1", &k, None).unwrap();
    let a = study::create_assessment(&mut conn, "card1", &k).unwrap();
    let all = read(&conn, None);
    let quiz = one(&all, "assessment", &a.assessment_id);
    let card = one(&all, "card", "card1");
    assert!(card.relations.contains(&quiz.pin));
    assert_eq!(all.len(), 3);
    knowledge::review(&mut conn, &k, "deprecated", "human", None, None).unwrap();
    assert!(read(&conn, Some(&quiz.pin)).is_empty());
    assert!(read(&conn, Some(&card.pin)).is_empty());
    let remaining = read(&conn, None);
    assert_eq!(remaining.len(), 1);
    assert_eq!(one(&remaining, "knowledge", &k).status, "deprecated");
}

#[test]
fn real_teaching_withdrawal_hides_both_parent_and_descendant() {
    let (_dir, mut conn) = workspace();
    let k = kid(&mut conn);
    let observation = teaching::TeachingRecord {
        schema: teaching::RECORD_SCHEMA.into(),
        record_id: "observation".into(),
        kind: teaching::RecordKind::Observation,
        knowledge_id: k.clone(),
        knowledge_version: k,
        course_id: None,
        parent_id: None,
        purpose: "练习观察".into(),
        scope: teaching::RecordScope::Personal,
        privacy: teaching::RecordPrivacy::LocalOnly,
        content: "合成记录".into(),
        feedback_class: None,
        assessment_id: None,
        rubric_version: None,
        assisted: false,
        producer_kind: teaching::ProducerKind::HumanAuthored,
    };
    teaching::put(&mut conn, &observation).unwrap();
    let next = teaching::TeachingRecord {
        record_id: "requirement".into(),
        kind: teaching::RecordKind::Requirement,
        parent_id: Some(observation.record_id.clone()),
        ..observation.clone()
    };
    teaching::put(&mut conn, &next).unwrap();
    let all = read(&conn, None);
    let parent = one(&all, "teaching", "observation");
    let child = one(&all, "teaching", "requirement");
    assert!(child.relations.contains(&parent.pin));
    teaching::withdraw(
        &mut conn,
        &teaching::Withdrawal {
            schema: teaching::WITHDRAWAL_SCHEMA.into(),
            withdrawal_id: "w1".into(),
            record_id: observation.record_id,
            reason: "撤回合成练习".into(),
        },
    )
    .unwrap();
    assert!(read(&conn, Some(&parent.pin)).is_empty());
    assert!(read(&conn, Some(&child.pin)).is_empty());
    assert_eq!(read(&conn, None).len(), 1);
}

fn grant(k: &str, state: &str, expiry: Option<u64>) -> Value {
    json!({"type":"doc","attrs":{"archeaxis_context_grant":{
        "schema":"archeaxis.context-grant/v1","purpose":"合成授权测试","consumer":"local-machine",
        "operations":["answer"],"knowledge_id":k,"provenance":[],"authorization_basis":"never-display",
        "expires_at":expiry,"state":state}},"content":[]})
}

#[test]
fn machine_use_cannot_follow_old_permission_after_revocation_or_restore() {
    for restore in [false, true] {
        let (_dir, mut conn) = workspace();
        let k = kid(&mut conn);
        let d =
            document::create_optional(&mut conn, None, None, "授权", grant(&k, "granted", None))
                .unwrap();
        let id = d["document_id"].as_str().unwrap();
        let rows = read(&conn, None);
        let doc = one(&rows, "document", id);
        let knowledge = one(&rows, "knowledge", &k);
        assert_eq!(knowledge.ai_status, "active");
        assert_eq!(doc.library, "ai");
        assert_eq!(doc.ai_status, "active");
        assert!(
            !serde_json::to_string(&rows)
                .unwrap()
                .contains("never-display")
        );
        if restore {
            let tx = conn.transaction().unwrap();
            archeaxis_store_sqlite::authorization_fence::install_after_restore(&tx).unwrap();
            tx.commit().unwrap();
        } else {
            document::save(&mut conn, id, 1, grant(&k, "revoked", None)).unwrap();
        }
        let old = read(&conn, Some(&doc.pin));
        assert_eq!(old[0].ai_status, "revoked");
        assert!(
            !serde_json::to_string(&old)
                .unwrap()
                .contains("never-display")
        );
        let personal = read(&conn, Some(&knowledge.pin));
        assert_eq!(personal[0].ai_status, "revoked");
        assert_eq!(personal[0].detail.as_deref(), Some("独立学习样本"));
    }
}

#[test]
fn expired_grant_does_not_hide_the_owners_object() {
    let (_dir, mut conn) = workspace();
    let k = kid(&mut conn);
    document::create_optional(
        &mut conn,
        None,
        None,
        "限时授权",
        grant(&k, "granted", Some(1)),
    )
    .unwrap();
    let rows = read(&conn, None);
    let personal = one(&rows, "knowledge", &k);
    assert_eq!(personal.ai_status, "expired");
    assert_eq!(
        read(&conn, Some(&personal.pin))[0].detail.as_deref(),
        Some("独立学习样本")
    );
}

#[test]
fn targetless_context_revocation_stays_visible_without_a_live_scope() {
    let (_dir, mut conn) = workspace();
    let k = kid(&mut conn);
    let d = document::create_optional(&mut conn, None, None, "授权", grant(&k, "granted", None))
        .unwrap();
    let id = d["document_id"].as_str().unwrap();
    let before = read(&conn, None);
    let old = one(&before, "document", id);
    assert_eq!(old.ai_status, "active");
    let mut revoke = grant(&k, "revoked", None);
    let grant = &mut revoke["attrs"]["archeaxis_context_grant"];
    grant["operations"] = json!([]);
    grant["knowledge_id"] = Value::Null;
    document::save(&mut conn, id, 1, revoke).unwrap();
    let after = read(&conn, None);
    let current = one(&after, "document", id);
    assert_eq!(current.status, "revoked");
    assert_eq!(current.ai_status, "revoked");
    assert!(current.ai_scope.is_none() && current.relations.is_empty());
    let historical = read(&conn, Some(&old.pin));
    assert_eq!(historical[0].ai_status, "revoked");
    assert!(historical[0].ai_scope.is_none());
    let target = one(&after, "knowledge", &k);
    assert_eq!(target.ai_status, "not_granted");
    assert!(target.ai_scope.is_none());
}
