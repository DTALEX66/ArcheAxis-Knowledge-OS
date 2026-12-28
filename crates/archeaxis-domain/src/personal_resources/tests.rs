use super::*;
use crate::{document, source};
use archeaxis_store_sqlite::{authorization_fence, init_workspace};
use serde::de::DeserializeOwned;
use std::collections::BTreeSet;

fn database() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let conn = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    crate::ui_state::workspace_id(&conn).unwrap();
    (dir, conn)
}

fn request<T: DeserializeOwned>(c: &Connection, mut body: Value) -> T {
    body["workspace_id"] = json!(crate::ui_state::workspace_id(c).unwrap());
    body["restore_epoch"] = json!(crate::ui_state::epoch(c).unwrap());
    serde_json::from_value(body).unwrap()
}

fn list(c: &mut Connection, body: Value) -> Result<Value, Error> {
    let q = request(c, body);
    query(c, q)
}

fn change(c: &mut Connection, mut body: Value) -> Result<Value, Error> {
    body["expected_revision"] = list(c, json!({}))?["revision"].clone();
    let q = request(c, body);
    organize(c, q)
}

fn doc(text: &str) -> Value {
    json!({"type":"doc","content":[{"type":"paragraph","attrs":{"block_id":"block1"},
           "content":[{"type":"text","text":text}]}]})
}

#[test]
fn real_index_crosses_500_and_keeps_equal_key_boundaries() {
    let (_dir, mut c) = database();
    assert_eq!(list(&mut c, json!({})).unwrap()["total"], 0);
    let tx = c.transaction().unwrap();
    let mut expected = BTreeSet::new();
    for i in 0..1003 {
        let name = if i == 0 {
            "早期材料.txt"
        } else {
            "同名.txt"
        };
        let outcome =
            source::import_source_tx(&tx, format!("材料{i}").as_bytes(), name, None).unwrap();
        let source::ImportOutcome::Imported { source_id, .. } = outcome else {
            panic!("distinct originals")
        };
        assert!(expected.insert(source_id));
    }
    tx.commit().unwrap();
    let old = list(
        &mut c,
        json!({"filter":{"kind":"source","q":"早期","format":"txt"},"limit":1}),
    )
    .unwrap();
    assert_eq!(old["total"], 1);
    // Non-source resources must not inflate the complete source-only count.
    document::create_optional(&mut c, None, None, "同名笔记", doc("衍生资料")).unwrap();
    assert_eq!(list(&mut c, json!({})).unwrap()["total"], 1004);
    let mut all = BTreeSet::new();
    let mut cursor = Value::Null;
    let mut previous = String::new();
    loop {
        let page = list(
            &mut c,
            json!({"cursor":cursor,"filter":{"kind":"source"},"limit":67,"sort":"title_asc"}),
        )
        .unwrap();
        assert_eq!(page["total"], 1003);
        for item in page["items"].as_array().unwrap() {
            let id = item["pin"]["id"].as_str().unwrap().to_owned();
            assert!(all.insert(id.clone()));
            if item["title"] == "同名.txt" {
                assert!(previous < id);
                previous = id;
            }
            assert!(item.get("search_text").is_none());
            assert!(item["detail"].is_null());
        }
        cursor = page["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    assert_eq!(all, expected);
}

#[test]
fn cursor_binds_filter_order_source_scope_snapshot_and_restore() {
    let (_dir, mut c) = database();
    for i in 0..4 {
        source::import_source(&mut c, &[i], "同名.txt", None).unwrap();
    }
    let cursor = list(&mut c, json!({"limit":1})).unwrap()["next_cursor"].clone();
    assert!(cursor.is_string());
    // Omitting kind and explicitly selecting its default preserve the preexisting cursor fingerprint.
    assert!(
        list(
            &mut c,
            json!({"limit":1,"cursor":cursor,"filter":{"kind":""}})
        )
        .is_ok()
    );
    for body in [
        json!({"limit":1,"cursor":cursor,"sort":"title_desc"}),
        json!({"limit":1,"cursor":cursor,"group_by_source":true}),
        json!({"limit":1,"cursor":cursor,"filter":{"format":"txt"}}),
        // Same resulting rows do not authorize a cursor with a different kind filter.
        json!({"limit":1,"cursor":cursor,"filter":{"kind":"source"}}),
        json!({"limit":2,"cursor":cursor}),
        json!({"limit":1,"cursor":"1.foreign"}),
    ] {
        assert!(matches!(list(&mut c, body), Err(Error::Conflict)));
    }
    let (_dir2, mut foreign) = database();
    assert!(matches!(
        list(&mut foreign, json!({"limit":1,"cursor":cursor})),
        Err(Error::Conflict)
    ));
    let stale: Query = request(&c, json!({"limit":1,"cursor":cursor}));
    let tx = c.transaction().unwrap();
    authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    assert!(matches!(query(&mut c, stale), Err(Error::Conflict)));
    assert!(matches!(
        list(&mut c, json!({"limit":1,"cursor":cursor})),
        Err(Error::Conflict)
    ));
    let now = list(&mut c, json!({"limit":1})).unwrap()["next_cursor"].clone();
    source::import_source(&mut c, b"new", "new.txt", None).unwrap();
    assert!(matches!(
        list(&mut c, json!({"limit":1,"cursor":now})),
        Err(Error::Conflict)
    ));
    for invalid in [
        json!({"limit":0}),
        json!({"limit":101}),
        json!({"filter":{"from":"2025-02-29"}}),
        json!({"filter":{"from":"2025-02-20","to":"2025-02-10"}}),
        json!({"view":"collection"}),
        json!({"collection":"lab"}),
        json!({"view":"all","collection":"lab"}),
        json!({"filter":{"source_id":"source-a"}}),
        json!({"filter":{"kind":"source\0"}}),
        json!({"filter":{"source_revision":"a".repeat(64)}}),
    ] {
        assert!(matches!(list(&mut c, invalid), Err(Error::Invalid(_))));
    }
}

#[test]
fn source_kind_spans_presentation_categories_and_exact_same_name_pins() {
    let (_dir, mut c) = database();
    let tx = c.transaction().unwrap();
    let mut expected = BTreeSet::new();
    for (i, name) in [
        "book.pdf",
        "photo.png",
        "voice.mp3",
        "clip.mp4",
        "article.html",
        "book.pdf",
    ]
    .iter()
    .enumerate()
    {
        let origin = (i == 4).then_some(source::OriginInfo {
            kind: "url",
            origin_ref: "https://example.invalid/article",
            original_name: Some(*name),
            received_at: None,
        });
        let source::ImportOutcome::Imported { source_id, sha256 } =
            source::import_source_tx(&tx, format!("original {i}").as_bytes(), *name, origin)
                .unwrap()
        else {
            panic!("distinct bytes")
        };
        expected.insert((source_id, sha256));
    }
    tx.commit().unwrap();
    document::create_optional(&mut c, None, None, "book.pdf", doc("独立笔记")).unwrap();
    let page = list(
        &mut c,
        json!({"filter":{"kind":"source","library":"materials"},"limit":100}),
    )
    .unwrap();
    assert_eq!(page["total"], 6);
    let mut categories = BTreeSet::new();
    let mut received = BTreeSet::new();
    for row in page["items"].as_array().unwrap() {
        assert_eq!(row["pin"]["kind"], "source");
        assert_eq!(row["pin"]["id"], row["source_id"]);
        assert_eq!(row["pin"]["revision"], row["source_revision"]);
        categories.insert(row["category"].as_str().unwrap().to_owned());
        received.insert((
            row["source_id"].as_str().unwrap().to_owned(),
            row["source_revision"].as_str().unwrap().to_owned(),
        ));
    }
    assert_eq!(
        categories,
        ["original", "image", "audio", "video", "web"]
            .into_iter()
            .map(str::to_owned)
            .collect::<BTreeSet<_>>()
    );
    assert_eq!(received, expected);
    let same_name = list(
        &mut c,
        json!({"filter":{"kind":"source","q":"book.pdf"},"limit":1}),
    )
    .unwrap();
    assert_eq!(same_name["total"], 2);
    let cursor = same_name["next_cursor"].clone();
    let next = list(
        &mut c,
        json!({"filter":{"kind":"source","q":"book.pdf"},"limit":1,"cursor":cursor}),
    )
    .unwrap();
    assert_ne!(same_name["items"][0]["pin"], next["items"][0]["pin"]);
    assert!(matches!(
        list(
            &mut c,
            json!({"filter":{"kind":"document","q":"book.pdf"},"limit":1,"cursor":cursor}),
        ),
        Err(Error::Conflict)
    ));
    let no_kind = list(&mut c, json!({"filter":{"q":"book.pdf"},"limit":100})).unwrap();
    assert_eq!(no_kind["total"], 3);
}

#[test]
fn old_pin_is_read_in_its_own_version_and_marks_survive_restart() {
    let (dir, mut c) = database();
    let created =
        document::create_optional(&mut c, None, None, "同名笔记", doc("最初内容")).unwrap();
    let id = created["document_id"].as_str().unwrap();
    let pin = list(&mut c, json!({})).unwrap()["items"][0]["pin"].clone();
    let reserved: Organize = request(
        &c,
        json!({"action":"favorite_add","pin":pin,"expected_revision":0}),
    );
    let preview_request = request(&c, json!({"pin":pin}));
    let read = preview(&mut c, preview_request).unwrap();
    assert_eq!(read["revision"], 0);
    assert_eq!(list(&mut c, json!({"view":"viewed"})).unwrap()["total"], 0);
    for body in [
        json!({"action":"favorite_add","pin":pin}),
        json!({"action":"collection_add","pin":pin,"name":"甲"}),
        json!({"action":"collection_add","pin":pin,"name":"甲"}),
        json!({"action":"collection_add","pin":pin,"name":"乙"}),
        json!({"action":"view_save","name":"读过的笔记","filter":{"q":"同名"},"sort":"viewed_desc"}),
        json!({"action":"viewed","pin":pin}),
    ] {
        change(&mut c, body).unwrap();
    }
    assert!(matches!(organize(&mut c, reserved), Err(Error::Conflict)));
    document::save(&mut c, id, 1, doc("替换内容")).unwrap();
    drop(c);
    let mut c = init_workspace(dir.path().join("workspace.sqlite").to_str().unwrap()).unwrap();
    let tx = c.transaction().unwrap();
    authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    let all = list(&mut c, json!({})).unwrap();
    assert_eq!(all["items"][0]["version"], 2);
    assert_eq!(all["items"][0]["favorite"], false);
    assert_eq!(all["views"][0]["filter"]["q"], "同名");
    for body in [
        json!({"view":"collection","collection":"甲"}),
        json!({"view":"viewed"}),
        json!({"view":"favorites"}),
    ] {
        let page = list(&mut c, body).unwrap();
        assert_eq!(page["total"], 1);
        assert_eq!(page["items"][0]["pin"], pin);
        assert_eq!(page["items"][0]["collections"], json!(["乙", "甲"]));
        assert_eq!(page["items"][0]["current"], false);
    }
    let q = request(&c, json!({"pin":pin}));
    let old = preview(&mut c, q).unwrap();
    assert!(old["item"]["detail"].as_str().unwrap().contains("最初内容"));
    let mut wrong = pin.clone();
    wrong["revision"] = json!("2:missing");
    let q = request(&c, json!({"pin":wrong}));
    assert!(matches!(preview(&mut c, q), Err(Error::Missing)));
    for body in [
        json!({"action":"favorite_remove","pin":pin}),
        json!({"action":"collection_remove","pin":pin,"name":"甲"}),
        json!({"action":"view_remove","name":"读过的笔记"}),
    ] {
        change(&mut c, body).unwrap();
    }
    assert_eq!(
        list(&mut c, json!({"view":"favorites"})).unwrap()["total"],
        0
    );
    assert_eq!(
        list(&mut c, json!({"view":"collection","collection":"甲"})).unwrap()["total"],
        0
    );
    assert_eq!(
        list(&mut c, json!({"view":"collection","collection":"乙"})).unwrap()["total"],
        1
    );
    assert_eq!(list(&mut c, json!({})).unwrap()["views"], json!([]));
    assert_eq!(document::read_verified(&c, id, None).unwrap()["version"], 2);
}

#[test]
fn groups_and_related_links_depend_on_the_original_not_the_title() {
    let (_dir, mut c) = database();
    for sample in [b"AB", b"CD"] {
        let source::ImportOutcome::Imported { source_id, sha256 } =
            source::import_source(&mut c, sample, "same.txt", None).unwrap()
        else {
            panic!()
        };
        source::record_transform(&mut c, &source_id, "text", "内容", None).unwrap();
        document::create(&mut c, &source_id, &sha256, "笔记", doc("正文")).unwrap();
    }
    let page = list(&mut c, json!({"group_by_source":true})).unwrap();
    assert_eq!(page["total"], 6);
    for group in page["items"].as_array().unwrap().chunks_exact(3) {
        let first = &group[0];
        assert_eq!(first["pin"]["kind"], "source");
        assert!(group.iter().all(|r| r["source_id"] == first["source_id"]));
        let q = request(&c, json!({"pin":first["pin"]}));
        let detail = preview(&mut c, q).unwrap();
        assert_eq!(detail["related"].as_array().unwrap().len(), 2);
    }
}

#[test]
fn favorite_cursor_expires_as_soon_as_its_first_pin_is_historical() {
    let (_dir, mut c) = database();
    let first = document::create_optional(&mut c, None, None, "A", doc("first")).unwrap();
    document::create_optional(&mut c, None, None, "B", doc("second")).unwrap();
    let all = list(&mut c, json!({})).unwrap();
    for row in all["items"].as_array().unwrap() {
        change(&mut c, json!({"action":"favorite_add","pin":row["pin"]})).unwrap();
    }
    let q = json!({"view":"favorites","limit":1,"sort":"title_asc"});
    let page = list(&mut c, q.clone()).unwrap();
    assert_eq!(page["total"], 2);
    assert_eq!(page["items"][0]["current"], true);
    assert_eq!(page["items"][0]["pin"]["id"], first["document_id"]);
    let mut next = q.clone();
    next["cursor"] = page["next_cursor"].clone();
    assert_eq!(
        list(&mut c, next.clone()).unwrap()["items"][0]["title"],
        "B"
    );
    document::save(
        &mut c,
        first["document_id"].as_str().unwrap(),
        1,
        doc("edited"),
    )
    .unwrap();
    assert!(matches!(list(&mut c, next), Err(Error::Conflict)));
    let fresh = list(&mut c, q).unwrap();
    assert_eq!(fresh["total"], 2);
    assert_eq!(fresh["items"][0]["pin"], page["items"][0]["pin"]);
    assert_eq!(fresh["items"][0]["current"], false);
}

#[test]
fn material_cursor_rechecks_ai_scope_and_old_grant_never_inherits_it() {
    let (_dir, mut c) = database();
    let id = crate::knowledge::create_knowledge(
        &mut c,
        "PERSONAL_DEFINITION",
        "A",
        "accepted",
        None,
        None,
        "human",
    )
    .unwrap();
    document::create_optional(&mut c, None, None, "B", doc("second")).unwrap();
    let grant = |operation: &str, state: &str| {
        json!({
            "type":"doc","attrs":{"archeaxis_context_grant":{
                "schema":"archeaxis.context-grant/v1","purpose":"test","consumer":"local-machine",
                "operations":[operation],"knowledge_id":id,"provenance":[],
                "authorization_basis":"synthetic","expires_at":null,"state":state
            }},"content":[]
        })
    };
    let record =
        document::create_optional(&mut c, None, None, "grant", grant("answer", "granted")).unwrap();
    let grant_id = record["document_id"].as_str().unwrap();
    let grants = list(&mut c, json!({"filter":{"category":"authorization"}})).unwrap();
    let old = request(&c, json!({"pin":grants["items"][0]["pin"]}));
    let q = json!({"filter":{"library":"materials"},"limit":1,"sort":"title_asc"});
    let page = list(&mut c, q.clone()).unwrap();
    assert_eq!(page["total"], 2);
    assert_eq!(page["items"][0]["ai_scope"], "local_answer");
    let mut next = q.clone();
    next["cursor"] = page["next_cursor"].clone();
    assert!(next["cursor"].is_string());
    // An explicit recent-view mark does not reorder an alphabetical query.
    change(
        &mut c,
        json!({"action":"viewed","pin":page["items"][0]["pin"]}),
    )
    .unwrap();
    assert_eq!(
        list(&mut c, next.clone()).unwrap()["items"][0]["title"],
        "B"
    );
    document::save(&mut c, grant_id, 1, grant("retest", "granted")).unwrap();
    let historical = preview(&mut c, old).unwrap();
    assert_eq!(historical["item"]["current"], false);
    assert_eq!(historical["item"]["ai_status"], "not_granted");
    assert!(historical["item"]["ai_scope"].is_null());
    assert!(matches!(list(&mut c, next.clone()), Err(Error::Conflict)));
    let updated = list(&mut c, q.clone()).unwrap();
    assert_eq!(updated["items"][0]["ai_scope"], "local_retest");
    next["cursor"] = updated["next_cursor"].clone();
    document::save(&mut c, grant_id, 2, grant("retest", "revoked")).unwrap();
    assert!(matches!(list(&mut c, next), Err(Error::Conflict)));
    let fresh = list(&mut c, q).unwrap();
    assert_eq!(fresh["total"], 2);
    assert_eq!(fresh["items"][0]["pin"], page["items"][0]["pin"]);
    assert_eq!(fresh["items"][0]["ai_status"], "revoked");
}

#[path = "scale_tests.rs"]
mod scale_tests;
