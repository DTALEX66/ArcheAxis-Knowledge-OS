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

// Differential fixture uses real persisted business writers, not synthetic projection rows.
// reference mode bypasses ONLY the new predicate and executes the old unfiltered checks.
fn exact_grant_projection_equivalence_fixture() {
    use crate::{ai_asset, context_grant, knowledge, machine_evaluation, provider_material_grant};

    fn same_output(reference: Result<Value,Error>, candidate: Result<Value,Error>) {
        match (reference,candidate) {
            (Ok(a),Ok(b))=>assert_eq!(a,b,"differential public value"),
            (Err(a),Err(b))=>assert_eq!(format!("{a:?}"),format!("{b:?}"),"differential refusal"),
            (a,b)=>panic!("differential result kind {a:?} vs {b:?}"),
        }
    }
    fn fixed(d:&Value)->Value {
        json!({"kind":"document","id":d["document_id"],"revision":format!("{}:{}",d["version"],d["content_sha256"].as_str().unwrap())})
    }
    fn kp(k:&str)->Value { json!({"kind":"knowledge","id":k,"revision":k}) }
    fn context(k:Option<&str>,state:&str,operations:&[&str],expiry:Option<u64>)->Value {
        json!({"type":"doc","content":[],"attrs":{"archeaxis_context_grant":{
            "schema":"archeaxis.context-grant/v1","purpose":"profile-equivalence",
            "consumer":"local-machine","operations":operations,"knowledge_id":k,"provenance":[],
            "authorization_basis":"synthetic explicit owner basis","expires_at":expiry,"state":state}}})
    }
    fn permission(d:&Value)->context_grant::Consumption {
        context_grant::Consumption { document_id:d["document_id"].as_str().unwrap().into(),
            version:d["version"].as_i64().unwrap(),content_sha256:d["content_sha256"].as_str().unwrap().into(),
            purpose:"profile-equivalence".into() }
    }
    fn material_snapshot(d:&Value)->provider_material_grant::Snapshot {
        provider_material_grant::Snapshot { document_id:d["document_id"].as_str().unwrap().into(),
            version:d["version"].as_i64().unwrap(),content_sha256:d["content_sha256"].as_str().unwrap().into() }
    }
    fn provider(d:&Value)->Value {
        json!({"type":"doc","content":[],"attrs":{"archeaxis_provider_material_grant":{
            "schema":"archeaxis.provider-material-grant/v1","purpose":"practice",
            "consumer":"deeptutor","operations":["practice"],"material":material_snapshot(d),
            "authorization_basis":"synthetic explicit owner basis","expires_at":null,"state":"granted"}}})
    }
    fn asset_grant(d:&Value,consumer:&str,operation:&str)->Value {
        json!({"type":"doc","content":[],"attrs":{"archeaxis_asset_context_grant":{
            "schema":"archeaxis.asset-context-grant/v1","asset":ai_asset::snapshot(d).unwrap(),
            "purpose":"owned purpose","consumer":consumer,"operations":[operation],
            "authorization_basis":"synthetic explicit owner basis","expires_at":null,"state":"granted"}}})
    }
    fn adopted_asset(c:&mut Connection)->Value {
        // Same canonical asset/rubric writer shape as domain/tests/ai_assets.rs.
        let candidate=document::create_optional(c,None,None,"owned synthetic asset",
            json!({"type":"doc","content":[],"attrs":{"archeaxis_ai_asset":{
                "schema":"archeaxis.ai-asset/v1","kind":"memory","content":{"inert_text":"synthetic only"},
                "purpose":"owned purpose","scope":[],"provenance":[],"expires_at":null,"state":"candidate",
                "members":[],"conflicts":[],"revises":null,"review":null,
                "source_payload":{"dialect":"unknown","original":"preserved"}}}})).unwrap();
        let rubric=machine_evaluation::create_rubric(c,"human",&machine_evaluation::Rubric {
            schema:machine_evaluation::RUBRIC_SCHEMA.into(),request_id:"exact-grant-synthetic-rubric".into(),
            title:"owned rubric".into(),purpose:"asset usefulness".into(),
            criteria:vec![machine_evaluation::Criterion { criterion_id:"c1".into(),label:"fit".into(),
                expectation:"human observed fit".into() }],sources:vec![],
        }).unwrap();
        let mut e=candidate["editor_json"].clone();
        e["attrs"]["archeaxis_ai_asset"]["state"]=json!("adopted");
        e["attrs"]["archeaxis_ai_asset"]["review"]=json!({"asset":ai_asset::snapshot(&candidate).unwrap(),
            "rubric":ai_asset::snapshot(&rubric).unwrap(),"reviewer":"owner annotation","basis":"synthetic observed criterion",
            "judgments":[{"criterion_id":"c1","outcome":"passed","basis":"observed fit"}],"outcome":"passed"});
        document::save(c,candidate["document_id"].as_str().unwrap(),1,e).unwrap()
    }
    fn read_pin(c:&mut Connection,p:&Value)->Value {
        let q:Preview=request(c,json!({"pin":p}));preview(c,q).unwrap()
    }
    fn compare(c:&mut Connection,extra:&[Value],stage:&str) {
        let body=json!({"limit":100,"sort":"title_asc","group_by_source":true});
        let ref_list=with_unfiltered_grants(||list(c,body.clone()));
        let candidate_list=list(c,body);
        same_output(ref_list,candidate_list);
        let mut pins=extra.to_vec();
        // The same actual source-only snapshot is compared for each visible pin.
        let all=list(c,json!({"limit":100})).unwrap();
        pins.extend(all["items"].as_array().unwrap().iter().map(|item|item["pin"].clone()));
        let mut unique=BTreeSet::new();
        pins.retain(|p|unique.insert(serde_json::to_string(p).unwrap()));
        for p in &pins {
            let typed:Pin=serde_json::from_value(p.clone()).unwrap();
            let a=with_unfiltered_grants(||objects::load(&*c,Some(&typed)));
            let b=objects::load(&*c,Some(&typed));
            match (a,b) {
                (Ok(a),Ok(b))=>{
                    assert_eq!(serde_json::to_value(&a).unwrap(),serde_json::to_value(&b).unwrap(),"exact projection {stage} {p}");
                    assert_eq!(a.iter().map(|r|&r.search_text).collect::<Vec<_>>(),
                               b.iter().map(|r|&r.search_text).collect::<Vec<_>>(),"exact non-exported search text");
                }
                (Err(a),Err(b))=>assert_eq!(format!("{a:?}"),format!("{b:?}")),
                (a,b)=>panic!("exact projection mismatch {stage} {p}: {a:?} vs {b:?}"),
            }
            let q:Preview=request(c,json!({"pin":p}));
            let old=with_unfiltered_grants(||preview(c,q));
            let q:Preview=request(c,json!({"pin":p}));
            let new=preview(c,q);
            same_output(old,new);
        }
        println!("{}",json!({"event":"grant_equivalence_stage","stage":stage,
            "unique_exact_pins":pins.len(),"actual_projection_preview_and_public_list_equal":true}));
    }

    let (_dir,mut c)=database();
    let make_k=|c:&mut Connection,name:&str|knowledge::create_knowledge(c,"PERSONAL_DEFINITION",name,
        "accepted",None,None,"human").unwrap();
    let a=make_k(&mut c,"active A");let b=make_k(&mut c,"other B");
    let expired=make_k(&mut c,"expired");let cleared=make_k(&mut c,"cleared");
    let candidate=make_k(&mut c,"candidate");
    let g1=document::create_optional(&mut c,None,None,"answer A",context(Some(&a),"granted",&["answer"],None)).unwrap();
    let g2=document::create_optional(&mut c,None,None,"retest B",context(Some(&b),"granted",&["retest"],None)).unwrap();
    let g3=document::create_optional(&mut c,None,None,"expired",context(Some(&expired),"granted",&["answer"],Some(1))).unwrap();
    let g4=document::create_optional(&mut c,None,None,"cleared",context(Some(&cleared),"granted",&["answer"],None)).unwrap();
    let g5=document::create_optional(&mut c,None,None,"candidate",context(Some(&candidate),"candidate",&["answer"],None)).unwrap();
    // Two real source identities and version-bound provider material snapshots.
    let source::ImportOutcome::Imported{ source_id:s1,sha256:h1 }=source::import_source(&mut c,b"synthetic A","same.txt",None).unwrap() else {panic!("source A")};
    let source::ImportOutcome::Imported{ source_id:s2,sha256:h2 }=source::import_source(&mut c,b"synthetic B","same.txt",None).unwrap() else {panic!("source B")};
    let note1=document::create(&mut c,&s1,&h1,"same note",doc("material V1")).unwrap();
    let note2=document::create(&mut c,&s2,&h2,"same note",doc("other material")).unwrap();
    let pg1=document::create_optional(&mut c,None,None,"provider A",provider(&note1)).unwrap();
    let pg2=document::create_optional(&mut c,None,None,"provider B",provider(&note2)).unwrap();
    let asset=adopted_asset(&mut c);
    let local=document::create_optional(&mut c,None,None,"local asset",asset_grant(&asset,"local-machine","answer")).unwrap();
    let manual=document::create_optional(&mut c,None,None,"manual asset",asset_grant(&asset,"manual-context-packet","read_packet")).unwrap();
    let legacy=document::create_optional(&mut c,None,None,"legacy private transition",doc("public original")).unwrap();
    let mut hidden=doc("do not expose changed owner-internal record");
    hidden["attrs"]=json!({"archeaxis_deeptutor_teaching_feedback_candidate":{}});
    let legacy_new=document::save(&mut c,legacy["document_id"].as_str().unwrap(),1,hidden).unwrap();
    let bad= json!({"kind":"document","id":note1["document_id"],"revision":format!("1:{}","0".repeat(64))});
    assert!(document::create_optional(&mut c,None,None,"invalid grant",
        context(Some(&a),"granted",&[],None)).is_err());
    let mut pins=vec![fixed(&g1),fixed(&g2),fixed(&g3),fixed(&g4),fixed(&g5),fixed(&pg1),fixed(&pg2),
        fixed(&note1),fixed(&note2),fixed(&asset),fixed(&local),fixed(&manual),fixed(&legacy),fixed(&legacy_new),
        kp(&a),kp(&b),kp(&expired),kp(&cleared),kp(&candidate),bad.clone(),
        json!({"kind":"source","id":s1,"revision":h1}),json!({"kind":"source","id":s2,"revision":h2})];
    assert_eq!(read_pin(&mut c,&kp(&a))["item"]["ai_status"],"active");
    assert_eq!(read_pin(&mut c,&kp(&b))["item"]["ai_scope"],"local_retest");
    assert_eq!(read_pin(&mut c,&kp(&expired))["item"]["ai_status"],"expired");
    assert_eq!(read_pin(&mut c,&kp(&candidate))["item"]["ai_status"],"not_granted");
    assert_eq!(read_pin(&mut c,&fixed(&note1))["item"]["ai_scope"],"deeptutor_practice");
    assert_eq!(read_pin(&mut c,&fixed(&asset))["item"]["ai_scope"],"local_asset");
    assert_eq!(read_pin(&mut c,&fixed(&manual))["item"]["ai_status"],"not_granted");
    let q:Preview=request(&c,json!({"pin":bad}));assert!(matches!(preview(&mut c,q),Err(Error::Missing)));
    let q:Preview=request(&c,json!({"pin":fixed(&legacy)}));assert!(matches!(preview(&mut c,q),Err(Error::Missing)));
    compare(&mut c,&pins,"active_candidate_expired_distinct_targets_and_invalid_pins");

    let before=list(&mut c,json!({"limit":1,"sort":"title_asc"})).unwrap();
    let cursor=before["next_cursor"].clone();
    let now:u64=c.query_row("SELECT unixepoch('now')",[],|r|r.get::<_,i64>(0)).unwrap().try_into().unwrap();
    assert_eq!(context_grant::consume(&c,&permission(&g1),context_grant::Operation::Answer,&a,now).unwrap()["current_permission_valid"],true);
    let rev1=document::save(&mut c,g1["document_id"].as_str().unwrap(),1,context(Some(&a),"revoked",&["answer"],None)).unwrap();
    let rev4=document::save(&mut c,g4["document_id"].as_str().unwrap(),1,context(None,"revoked",&[],None)).unwrap();
    let note_new=document::save(&mut c,note1["document_id"].as_str().unwrap(),1,doc("material V2")).unwrap();
    let mut p_rev=pg2["editor_json"].clone();p_rev["attrs"]["archeaxis_provider_material_grant"]["state"]=json!("revoked");
    let pg_rev=document::save(&mut c,pg2["document_id"].as_str().unwrap(),1,p_rev).unwrap();
    let mut ar=local["editor_json"].clone();ar["attrs"]["archeaxis_asset_context_grant"]["state"]=json!("revoked");
    let asset_rev=document::save(&mut c,local["document_id"].as_str().unwrap(),1,ar).unwrap();
    pins.extend([fixed(&rev1),fixed(&rev4),fixed(&note_new),fixed(&pg_rev),fixed(&asset_rev)]);
    assert!(context_grant::consume(&c,&permission(&g1),context_grant::Operation::Answer,&a,now).is_err());
    assert!(context_grant::consume(&c,&permission(&rev1),context_grant::Operation::Answer,&a,now).is_err());
    assert_eq!(read_pin(&mut c,&kp(&a))["item"]["ai_status"],"revoked");
    assert_eq!(read_pin(&mut c,&kp(&a))["item"]["ai_scope"],"local_answer");
    let old_grant=read_pin(&mut c,&fixed(&g1));assert_eq!(old_grant["item"]["ai_status"],"revoked");
    assert!(old_grant["item"]["ai_scope"].is_null());
    let cleared_grant=read_pin(&mut c,&fixed(&rev4));assert_eq!(cleared_grant["item"]["ai_status"],"revoked");
    assert!(cleared_grant["item"]["ai_scope"].is_null());
    assert_eq!(read_pin(&mut c,&kp(&cleared))["item"]["ai_status"],"not_granted");
    assert_eq!(read_pin(&mut c,&fixed(&note1))["item"]["ai_status"],"unknown");
    assert_eq!(read_pin(&mut c,&fixed(&note_new))["item"]["ai_status"],"not_granted");
    assert_eq!(read_pin(&mut c,&fixed(&note2))["item"]["ai_status"],"revoked");
    assert_eq!(read_pin(&mut c,&fixed(&asset))["item"]["ai_status"],"revoked");
    let next=json!({"limit":1,"sort":"title_asc","cursor":cursor});
    assert!(matches!(with_unfiltered_grants(||list(&mut c,next.clone())),Err(Error::Conflict)));
    assert!(matches!(list(&mut c,next),Err(Error::Conflict)));
    compare(&mut c,&pins,"current_revoked_cleared_and_historical_grant_or_material");

    // A corrupted unrelated row is never turned into a usable grant. Keep the
    // original all-row hash and document verification; compare both read paths.
    let broken=document::create_optional(&mut c,None,None,"synthetic corruption probe",
        context(Some(&b),"candidate",&["answer"],None)).unwrap();
    let raw=json!({"type":"doc","attrs":{"archeaxis_context_grant":{"state":"granted"}},"content":[]}).to_string();
    c.execute("UPDATE document_versions SET editor_json=?1 WHERE document_id=?2 AND version=1",
        rusqlite::params![raw,broken["document_id"].as_str().unwrap()]).unwrap();
    pins.push(fixed(&broken));
    compare(&mut c,&pins,"invalid_unrelated_raw_grant_hash");
    assert_eq!(context_grant::consume(&c,&permission(&g2),context_grant::Operation::Retest,&b,now).unwrap()["current_permission_valid"],true);
    let saved=list(&mut c,json!({"limit":1})).unwrap();
    let old_body=json!({"limit":1,"cursor":saved["next_cursor"]});
    let old_ref:Query=request(&c,old_body.clone());let old_candidate:Query=request(&c,old_body);
    let tx=c.transaction().unwrap();authorization_fence::install_after_restore(&tx).unwrap();tx.commit().unwrap();
    assert!(matches!(with_unfiltered_grants(||query(&mut c,old_ref)),Err(Error::Conflict)));
    assert!(matches!(query(&mut c,old_candidate),Err(Error::Conflict)));
    assert!(context_grant::consume(&c,&permission(&g2),context_grant::Operation::Retest,&b,now).is_err());
    assert_eq!(read_pin(&mut c,&kp(&b))["item"]["ai_status"],"revoked");
    compare(&mut c,&pins,"restore_fence_and_stale_cursor");
    println!("{}",json!({"event":"grant_equivalence_complete","actual_consume_refusal_preserved":true,
        "actual_stale_cursor_refused":true,"actual_restore_fence_preserved":true,
        "all_projection_preview_and_list_outputs_equal":true}));
}

#[test]
fn exact_grant_projection_matches_unfiltered_reference() {
    exact_grant_projection_equivalence_fixture();
}
