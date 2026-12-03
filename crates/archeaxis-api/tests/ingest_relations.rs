//! Real HTTP/CAS/Document consumer; no pre-inserted relationship fixtures.
use axum::{Router, body::Body, http::Request};
use base64::Engine;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

#[tokio::test]
async fn connected_vault_late_note_uses_verified_identity_and_fixed_backlinks() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("late-note.sqlite");
    let app = archeaxis_api::app(path.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    let batch = "vault-late-note-links";
    let batch_route = format!("/api/v1/ingest-batches/{batch}");
    let first = "notes/Index.md";
    let late = "notes/Z-late.md";
    let create_batch = |route: &str, name: &str, body: &str| {
        json!({
            "workspace_id":scope["workspace_id"], "restore_epoch":scope["restore_epoch"],
            "batch_id":route, "folder_label":"connected-vault", "expected_members":1,
            "members":[{"ordinal":0,"relative_path":name,"byte_length":body.len(),"disposition":"pending"}]
        })
    };
    let original_text = "An existing note with [[Z-late]].";
    assert_eq!(
        call(
            &app,
            "POST",
            "/api/v1/ingest-batches",
            create_batch(batch, first, original_text)
        )
        .await
        .0,
        200
    );
    let (status, original) = call(
        &app,
        "POST",
        &format!("{batch_route}/imports"),
        json!({
            "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"ordinal":0,
            "expected_sha256":format!("{:x}",Sha256::digest(original_text.as_bytes())),
            "content_base64":base64::engine::general_purpose::STANDARD.encode(original_text)
        }),
    )
    .await;
    assert_eq!(status, 202, "{original}");
    let source = async |name: &str, body: &str| {
        let (status, value) = call(
            &app,
            "POST",
            "/api/v1/imports",
            json!({"name":name,"origin_kind":"path",
            "origin_ref":format!("vault/{batch}/{}", name.replace('%', "%25")),"origin_name":name,
            "content_base64":base64::engine::general_purpose::STANDARD.encode(body)}),
        )
        .await;
        assert_eq!(status, 202, "{value}");
        value
    };
    let editor = |name: &str, body: &str| {
        json!({"type":"doc","attrs":{"obsidian_batch":batch,"obsidian_path":name},
        "content":[{"type":"paragraph","content":[{"type":"text","text":body}]}]})
    };
    let note = async |name: &str, body: &str, declared: &Value| {
        let (status, doc) = call(
            &app,
            "POST",
            "/api/v1/documents",
            json!({"title":name,"source_id":declared["source_id"],
            "source_revision":declared["sha256"],"editor_json":editor(name, body)}),
        )
        .await;
        assert_eq!(status, 201, "{doc}");
        doc
    };
    let first_doc = note(first, original_text, &original).await;
    let late_body = "[[Index]]";
    let late_source = source(late, late_body).await;
    let late_doc = note(late, late_body, &late_source).await;
    let late_witness = |name: &str, doc: &Value, source: &Value| {
        json!({"path":name,
        "document_id":doc["document_id"],"source_id":source["source_id"],"source_revision":source["sha256"]})
    };
    let late_binding = late_witness(late, &late_doc, &late_source);
    let percent_path = "notes/Progress-100%.md";
    let percent_body = "A note with a literal percent in its filename.";
    let percent_source = source(percent_path, percent_body).await;
    let percent_doc = note(percent_path, percent_body, &percent_source).await;
    let percent_binding = late_witness(percent_path, &percent_doc, &percent_source);
    let pull = |name: &str, body: &str, doc: &Value, declaration: &Value, now: &Value| {
        let mut edit = editor(name, body);
        edit["attrs"]["obsidian_sync_source"] =
            json!({"source_id":now["source_id"],"sha256":now["sha256"]});
        json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
            "source_id":declaration["source_id"],"source_revision":declaration["sha256"],"document_id":doc["document_id"],
            "expected_version":doc["version"],"content_sha256":doc["content_sha256"],"targets":[],
            "vault_pull":{"source_id":now["source_id"],"source_revision":now["sha256"],"editor_json":edit,
            "visible_ordinals":[0],"late_notes":[late_binding,percent_binding],"revision_basis":{"reference_version":doc["version"],
            "rationale":"Updated from the connected Vault.","position":{"vault_path":name,
            "source_id":now["source_id"],"sha256":now["sha256"]}}}})
    };
    let late_id = late_doc["document_id"].as_str().unwrap();
    let first_id = first_doc["document_id"].as_str().unwrap();
    let late_route = format!("{batch_route}/documents/{late_id}/vault-relations");
    let first_route = format!("{batch_route}/members/0/relations");
    let link_back = pull(late, late_body, &late_doc, &late_source, &late_source);
    let (status, late_saved) = call(&app, "PUT", &late_route, link_back.clone()).await;
    assert_eq!(status, 200, "{late_saved}");
    assert_eq!(late_saved["links"][0]["target_ordinal"], 0);
    assert_eq!(late_saved["document"]["version"], 2);
    assert_eq!(call(&app, "PUT", &late_route, link_back).await.0, 409);

    let manual = json!({"id":"manual-fixed-witness","kind":"supports","label":"Author's link",
        "target":{"kind":"document","document_id":percent_doc["document_id"],"version":1,"block_id":null}});
    let mut edited = first_doc["editor_json"].clone();
    edited["attrs"]["archeaxis_relations"] =
        json!({"schema":"archeaxis.relations/v1","relations":[manual]});
    let (status, first_prior) = call(
        &app,
        "PUT",
        &format!("/api/v1/documents/{first_id}/draft"),
        json!({"expected_version":first_doc["version"],"editor_json":edited}),
    )
    .await;
    assert_eq!(status, 200, "{first_prior}");
    let same_source = source(first, original_text).await;
    let refresh = |doc: &Value| {
        let mut request = pull(first, original_text, doc, &original, &same_source);
        request["vault_pull"]["editor_json"]["content"] = doc["editor_json"]["content"].clone();
        request["vault_pull"]["refresh_missing_links"] =
            json!({"links":{"0":"Z-late"},"added_documents":[late_id]});
        request
    };
    let mut wrong_target = refresh(&first_prior);
    wrong_target["vault_pull"]["refresh_missing_links"]["added_documents"] =
        json!([percent_doc["document_id"]]);
    let (status, noop) = call(&app, "PUT", &first_route, wrong_target).await;
    assert_eq!(status, 200, "{noop}");
    assert_eq!(noop["links"][0]["reason"], "target_not_newly_connected");
    assert_eq!(noop["document"], first_prior);
    let mut wrong_body = refresh(&first_prior);
    wrong_body["vault_pull"]["editor_json"]["content"][0]["content"][0]["text"] =
        json!("Forged body");
    assert_eq!(call(&app, "PUT", &first_route, wrong_body).await.0, 400);
    let duplicate_path = "other/Z-late.md";
    let duplicate_source = source(duplicate_path, "Another late note.").await;
    let duplicate_doc = note(duplicate_path, "Another late note.", &duplicate_source).await;
    let mut ambiguous = refresh(&first_prior);
    ambiguous["vault_pull"]["late_notes"]
        .as_array_mut()
        .unwrap()
        .push(late_witness(
            duplicate_path,
            &duplicate_doc,
            &duplicate_source,
        ));
    let (status, noop) = call(&app, "PUT", &first_route, ambiguous).await;
    assert_eq!(status, 200, "{noop}");
    assert_eq!(noop["links"][0]["reason"], "ambiguous_target");
    assert_eq!(noop["document"], first_prior);
    let (status, refreshed) = call(&app, "PUT", &first_route, refresh(&first_prior)).await;
    assert_eq!(status, 200, "{refreshed}");
    assert_eq!(refreshed["added_relations"], 1);
    assert_eq!(refreshed["removed_relations"], 0);
    assert_eq!(refreshed["document"]["text_projection"], original_text);
    assert_eq!(
        refreshed["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0],
        manual
    );
    let (status, repeated) = call(&app, "PUT", &first_route, refresh(&refreshed["document"])).await;
    assert_eq!(status, 200, "{repeated}");
    assert_eq!(repeated["added_relations"], 0);
    assert_eq!(repeated["document"], refreshed["document"]);

    let first_edit = "Revised [[Z-late]].";
    let first_source = source(first, first_edit).await;
    let forward = pull(
        first,
        first_edit,
        &refreshed["document"],
        &original,
        &first_source,
    );
    let mut wrong = forward.clone();
    wrong["vault_pull"]["late_notes"][0]["document_id"] = json!(first_id);
    assert_eq!(call(&app, "PUT", &first_route, wrong).await.0, 400);
    let other_path = "Notes/Alternate.md";
    let other_source = source(other_path, "Case collision.").await;
    let other_doc = note(other_path, "Case collision.", &other_source).await;
    let mut collision = forward.clone();
    collision["vault_pull"]["late_notes"]
        .as_array_mut()
        .unwrap()
        .push(late_witness(other_path, &other_doc, &other_source));
    let (status, refused) = call(&app, "PUT", &first_route, collision).await;
    assert_eq!(status, 400, "{refused}");
    assert!(refused["message"].as_str().unwrap().contains("collide"));
    let (status, first_saved) = call(&app, "PUT", &first_route, forward).await;
    assert_eq!(status, 200, "{first_saved}");
    assert_eq!(first_saved["links"][0]["status"], "resolved_reference");
    assert_eq!(first_saved["removed_relations"], 1);
    assert_eq!(
        first_saved["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0],
        manual
    );
    let forward_id = first_saved["links"][0]["relation_id"].as_str().unwrap();

    let late_edit = "[[Index]] with a second revision.";
    let revised_source = source(late, late_edit).await;
    let (status, late_revised) = call(
        &app,
        "PUT",
        &late_route,
        pull(
            late,
            late_edit,
            &late_saved["document"],
            &late_source,
            &revised_source,
        ),
    )
    .await;
    assert_eq!(status, 200, "{late_revised}");
    assert_eq!(late_revised["removed_relations"], 1);
    assert_eq!(late_revised["document"]["version"], 3);

    let moved_path = "relocated/Alias.md";
    let move_baseline = source(moved_path, late_edit).await;
    let moved_late = json!({"document_id":late_id,"current_path":moved_path,
        "proof_source_id":move_baseline["source_id"],"proof_sha256":move_baseline["sha256"]});
    let neighbor_path = "relocated/Neighbor.md";
    let neighbor_source = source(neighbor_path, "A moved note's neighbor.").await;
    let neighbor = note(neighbor_path, "A moved note's neighbor.", &neighbor_source).await;
    let include_move = |request: &mut Value| {
        request["vault_pull"]["late_notes"]
            .as_array_mut()
            .unwrap()
            .push(late_witness(neighbor_path, &neighbor, &neighbor_source));
        request["vault_pull"]["moved_late_notes"] = json!([moved_late]);
    };

    let renamed_link = "[[../relocated/Alias]]";
    let rename_referrer_source = source(first, renamed_link).await;
    let mut rewritten = pull(
        first,
        renamed_link,
        &first_saved["document"],
        &original,
        &rename_referrer_source,
    );
    include_move(&mut rewritten);
    let mismatched_origin = source(moved_path, "A file with no verified baseline.").await;
    let mut forged = rewritten.clone();
    forged["vault_pull"]["moved_late_notes"][0]["proof_source_id"] =
        mismatched_origin["source_id"].clone();
    forged["vault_pull"]["moved_late_notes"][0]["proof_sha256"] =
        mismatched_origin["sha256"].clone();
    let (status, invalid) = call(&app, "PUT", &first_route, forged).await;
    assert_eq!(status, 400, "{invalid}");
    assert!(
        invalid["message"]
            .as_str()
            .unwrap()
            .contains("saved member bytes")
    );
    let collision_source = source(first, late_edit).await;
    let mut collision = rewritten.clone();
    collision["vault_pull"]["moved_late_notes"][0]["current_path"] = json!(first);
    collision["vault_pull"]["moved_late_notes"][0]["proof_source_id"] =
        collision_source["source_id"].clone();
    let (status, invalid) = call(&app, "PUT", &first_route, collision).await;
    assert_eq!(status, 400, "{invalid}");
    assert!(invalid["message"].as_str().unwrap().contains("collide"));
    let (status, rewritten) = call(&app, "PUT", &first_route, rewritten).await;
    assert_eq!(status, 200, "{rewritten}");
    assert_eq!(rewritten["links"][0]["status"], "resolved_reference");
    assert_eq!(rewritten["removed_relations"], 1);
    assert_eq!(
        rewritten["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0],
        manual
    );
    assert!(
        rewritten["document"]["editor_json"]["attrs"]
            .get("archeaxis_obsidian_late_note_projection")
            .is_none()
    );

    let mut current_moved = late_revised["document"].clone();
    for body in ["[[./Neighbor]]", "[[./Neighbor]] after a subsequent edit."] {
        let moved_source = source(moved_path, body).await;
        let mut request = pull(
            moved_path,
            body,
            &current_moved,
            &late_source,
            &moved_source,
        );
        request["vault_pull"]["editor_json"]["attrs"]["obsidian_path"] = json!(late);
        include_move(&mut request);
        let (status, moved) = call(&app, "PUT", &late_route, request).await;
        assert_eq!(status, 200, "{moved}");
        assert_eq!(moved["relative_path"], moved_path);
        assert_eq!(moved["links"][0]["status"], "resolved_reference");
        assert_eq!(moved["removed_relations"], 1);
        let edge_id = &moved["links"][0]["relation_id"];
        let relationships =
            moved["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
                .as_array()
                .unwrap();
        let related = relationships
            .iter()
            .find(|row| row["id"] == *edge_id)
            .unwrap();
        assert_eq!(
            related["target"],
            json!({"kind":"document","document_id":neighbor["document_id"],"version":1,"block_id":null})
        );
        current_moved = moved["document"].clone();
    }
    let authored_body = "[[../relocated/Alias]]\n\nAn AAOS-authored [[../relocated/Neighbor]].";
    let mut authored_editor = rewritten["document"]["editor_json"].clone();
    authored_editor["content"] = editor(first, authored_body)["content"].clone();
    let (status, authored) = call(
        &app,
        "PUT",
        &format!("/api/v1/documents/{first_id}/draft"),
        json!({"expected_version":rewritten["document"]["version"],"editor_json":authored_editor}),
    )
    .await;
    assert_eq!(status, 200, "{authored}");
    let authored_source = source(first, authored_body).await;
    let discovery = |prior: &Value, observed: &Value| {
        let mut request = pull(first, authored_body, prior, &original, observed);
        request["vault_pull"]["editor_json"]["content"] = prior["editor_json"]["content"].clone();
        include_move(&mut request);
        request["vault_pull"]["refresh_missing_links"] = json!({"links":{},"discover":true,
            "added_documents":[neighbor["document_id"]]});
        request
    };
    let wrong_source = source(first, "A forged raw file with [[../relocated/Neighbor]].").await;
    let (status, invalid) = call(
        &app,
        "PUT",
        &first_route,
        discovery(&authored, &wrong_source),
    )
    .await;
    assert_eq!(status, 400, "{invalid}");
    let (status, discovered) = call(
        &app,
        "PUT",
        &first_route,
        discovery(&authored, &authored_source),
    )
    .await;
    assert_eq!(status, 200, "{discovered}");
    assert_eq!(discovered["added_relations"], 1);
    assert_eq!(discovered["removed_relations"], 0);
    assert_eq!(discovered["links"].as_array().unwrap().len(), 1);
    assert_eq!(discovered["links"][0]["target"], "../relocated/Neighbor");
    let original_links = authored["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
        .as_array()
        .unwrap();
    let discovered_links =
        discovered["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
            .as_array()
            .unwrap();
    assert_eq!(&discovered_links[..original_links.len()], original_links);
    let (status, replay) = call(
        &app,
        "PUT",
        &first_route,
        discovery(&discovered["document"], &authored_source),
    )
    .await;
    assert_eq!(status, 200, "{replay}");
    assert_eq!(replay["document"], discovered["document"]);
    drop(app);
    let app = archeaxis_api::app(path.to_str().unwrap()).unwrap();
    for (center, owner) in [
        (late_id, first_id),
        (neighbor["document_id"].as_str().unwrap(), late_id),
    ] {
        let (status, graph) = call(
            &app,
            "GET",
            &format!("/api/v1/documents/{center}/relations?version=1"),
            Value::Null,
        )
        .await;
        assert_eq!(status, 200, "{graph}");
        assert!(
            graph["edges"]
                .as_array()
                .unwrap()
                .iter()
                .any(|edge| edge["direction"] == "backlink"
                    && edge["source_snapshot"]["document_id"] == owner
                    && edge["relation"]["target"]["version"] == 1)
        );
    }
    let (_, manifest) = call(&app, "GET", &batch_route, Value::Null).await;
    assert_eq!(manifest["members"].as_array().unwrap().len(), 1);
    assert_eq!(manifest["members"][0]["relative_path"], first);
    let (_, graph) = call(
        &app,
        "GET",
        &format!(
            "/api/v1/documents/{first_id}/relations?version={}",
            first_saved["document"]["version"]
        ),
        Value::Null,
    )
    .await;
    assert!(
        graph["edges"]
            .as_array()
            .unwrap()
            .iter()
            .any(|edge| edge["relation"]["id"] == forward_id)
    );
}

#[tokio::test]
async fn connected_vault_pull_replaces_only_its_wikilinks_in_one_document_version() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("vault-wikilink-pull.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    let batch = "vault-pull-links";
    let batch_route = format!("/api/v1/ingest-batches/{batch}");
    let relation_route = format!("{batch_route}/members/0/relations");
    let file_entries = [
        (
            "notes/From.md",
            "[[Agent A]]\n![[Agent A#^first]]\n![[Agent A#^human]]\n[[Agent A#Starting heading]]\n[[Agent A#Manual heading]]",
        ),
        (
            "notes/Agent A.md",
            "First source. ^first\n\nUnique human source. ^human\n\nManual target.\n\n## Starting heading\n\n## Manual heading",
        ),
        (
            "notes/Agent B.md",
            "Second source. ^second\n\nUnmatched stored projection. ^forged\n\n## Replacement heading\n\nInside fixed section.\n\n### Child heading\n\nInside child section.\n\n## Repeated\n\nREPEATED\n--------\n\n## Incomplete section\n\nUnprojected source body.",
        ),
    ];
    let members: Vec<_> = file_entries.iter().enumerate().map(|(i,(name,body))|
        json!({"ordinal":i,"relative_path":name,"byte_length":body.len(),"disposition":"pending"})).collect();
    assert_eq!(
        call(
            &app,
            "POST",
            "/api/v1/ingest-batches",
            json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "batch_id":batch,"folder_label":"connected-vault","expected_members":3,"members":members})
        )
        .await
        .0,
        200
    );
    let editor = |name: &str, body: &str| {
        json!({"type":"doc","attrs":{"obsidian_batch":batch,"obsidian_path":name},
        "content":[{"type":"paragraph","content":[{"type":"text","text":body}]}]})
    };
    let block_id = |fragment: &str| {
        format!(
            "vault-block-{}",
            &format!("{:x}", Sha256::digest(fragment.as_bytes()))[..32]
        )
    };
    let named = |fragment: &str, body: &str, suffix: &str| {
        json!({"type":"paragraph",
        "attrs":{"block_id":block_id(fragment),"obsidian_block_suffix":suffix},
        "content":[{"type":"text","text":body}]})
    };
    let heading_id = |fragment: &str| {
        format!(
            "vault-heading-{}",
            &format!("{:x}", Sha256::digest(fragment.as_bytes()))[..32]
        )
    };
    let atx = |title: &str, level: u8| {
        json!({"type":"heading",
        "attrs":{"block_id":heading_id(title),"level":level,"obsidian_heading_fragment":title},
        "content":[{"type":"text","text":title}]})
    };
    let heading = |title: &str| atx(title, 2);
    let mut original = Vec::new();
    let mut docs = Vec::new();
    for (i, (name, text)) in file_entries.iter().enumerate() {
        let (status, source) = call(&app,"POST",&format!("{batch_route}/imports"),json!({"workspace_id":scope["workspace_id"],
            "restore_epoch":scope["restore_epoch"],"ordinal":i,"expected_sha256":format!("{:x}",Sha256::digest(text.as_bytes())),
            "content_base64":base64::engine::general_purpose::STANDARD.encode(text)})).await;
        assert_eq!(status, 202, "{source}");
        let mut note = editor(name, text);
        if i == 1 {
            note["content"] = json!([named("first", "First source.", " ^first"),
                named("human", "Unique human source.", " ^human"),
                {"type":"paragraph","attrs":{"block_id":"manual-target"},"content":[{"type":"text","text":"Manual target."}]},
                heading("Starting heading"),heading("Manual heading")]);
        } else if i == 2 {
            note["content"] = json!([
                named("second", "Second source.", " ^second"),
                named("forged", "Invented paragraph.", " ^forged"),
                heading("Replacement heading"),
                {"type":"paragraph","content":[{"type":"text","text":"Inside fixed section."}]},
                atx("Child heading", 3),
                {"type":"paragraph","content":[{"type":"text","text":"Inside child section."}]},
                heading("Repeated"),
                heading("Incomplete section")
            ]);
        }
        let (status, doc) = call(
            &app,
            "POST",
            "/api/v1/documents",
            json!({"title":name,"source_id":source["source_id"],
            "source_revision":source["sha256"],"editor_json":note}),
        )
        .await;
        assert_eq!(status, 201, "{doc}");
        original.push(source);
        docs.push(doc);
    }
    let document_id = docs[0]["document_id"].as_str().unwrap();
    let route = format!("/api/v1/documents/{document_id}");
    let target_a = docs[1]["document_id"].as_str().unwrap();
    let target_b = docs[2]["document_id"].as_str().unwrap();
    let graph_a = format!("/api/v1/documents/{target_a}/relations?version=1");
    let graph_b = format!("/api/v1/documents/{target_b}/relations?version=1");
    let envelope = |prior: &Value, targets: Value| {
        json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "source_id":original[0]["source_id"],"source_revision":original[0]["sha256"],"document_id":document_id,
        "expected_version":prior["version"],"content_sha256":prior["content_sha256"],"targets":targets})
    };
    let mut index_request = envelope(
        &docs[0],
        json!([{"ordinal":1,
        "source_id":original[1]["source_id"],"source_revision":original[1]["sha256"],"document":{
            "document_id":target_a,"version":1,"content_sha256":docs[1]["content_sha256"]}}]),
    );
    index_request["fragment_bindings"] = json!([
        {"link_ordinal":1,"target_ordinal":1,"fragment":"first","fragment_is_block":true,"block_id":block_id("first")},
        {"link_ordinal":2,"target_ordinal":1,"fragment":"human","fragment_is_block":true,"block_id":"manual-target"},
        {"link_ordinal":4,"target_ordinal":1,"fragment":"Manual heading","fragment_is_block":false,"block_id":heading_id("Manual heading")}
    ]);
    let (status, indexed) = call(&app, "POST", &relation_route, index_request).await;
    assert_eq!(status, 200, "{indexed}");
    assert_eq!(indexed["document"]["version"], 2);
    let mut manual_editor = indexed["document"]["editor_json"].clone();
    let manual = json!({"id":"manual_link","label":"Manual citation","kind":"supports","target":{"kind":"document",
        "document_id":target_a,"version":1,"block_id":null}});
    manual_editor["attrs"]["archeaxis_relations"]["relations"]
        .as_array_mut()
        .unwrap()
        .push(manual.clone());
    let (status, fixed) = call(
        &app,
        "PUT",
        &format!("{route}/draft"),
        json!({"expected_version":2,"editor_json":manual_editor}),
    )
    .await;
    assert_eq!(status, 200, "{fixed}");
    let back = |graph: &Value, expected: &str| {
        graph["edges"].as_array().unwrap().iter().any(|edge| {
            edge["direction"] == "backlink"
                && edge["source_snapshot"]["document_id"] == document_id
                && edge["relation"]["id"] == expected
        })
    };
    let legacy_id = indexed["links"][0]["relation_id"].as_str().unwrap();
    let legacy_block_id = indexed["links"][1]["relation_id"].as_str().unwrap();
    let selected_mapping_id = indexed["links"][2]["relation_id"].as_str().unwrap();
    let legacy_heading_id = indexed["links"][3]["relation_id"].as_str().unwrap();
    let selected_heading_id = indexed["links"][4]["relation_id"].as_str().unwrap();
    let indexed_relations =
        indexed["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
            .as_array()
            .unwrap();
    let original_heading = indexed_relations
        .iter()
        .find(|link| link["id"] == legacy_heading_id)
        .unwrap();
    assert_eq!(
        original_heading["target"]["block_id"],
        heading_id("Starting heading")
    );
    assert!(
        original_heading["label"]
            .as_str()
            .unwrap()
            .ends_with("#Starting heading (fixed Obsidian heading)")
    );
    let selected_heading = indexed_relations
        .iter()
        .find(|link| link["id"] == selected_heading_id)
        .unwrap();
    assert!(
        selected_heading["label"]
            .as_str()
            .unwrap()
            .ends_with("#Manual heading (human-selected block)")
    );
    let selected_mapping =
        indexed["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|link| link["id"] == selected_mapping_id)
            .unwrap()
            .clone();
    assert_eq!(selected_mapping["target"]["block_id"], "manual-target");
    let (_, graph) = call(&app, "GET", &graph_a, Value::Null).await;
    assert!(
        graph["edges"]
            .as_array()
            .unwrap()
            .iter()
            .all(|edge| edge.get("provenance").is_none())
    );
    let (status, with_provenance) = call(
        &app,
        "GET",
        &format!("{graph_a}&provenance=true"),
        Value::Null,
    )
    .await;
    assert_eq!(status, 200, "{with_provenance}");
    let edges = with_provenance["edges"].as_array().unwrap();
    let find = |relation| {
        edges
            .iter()
            .find(|edge| edge["relation"]["id"] == relation)
            .unwrap()
    };
    assert_eq!(
        find(legacy_id)["provenance"],
        json!({
            "kind":"imported","provider":"obsidian_vault","batch_id":batch,
            "member_ordinal":0,"link_ordinal":0,"source_id":original[0]["source_id"],
            "source_sha256":original[0]["sha256"]
        })
    );
    assert_eq!(find("manual_link")["provenance"], json!({"kind":"unknown"}));
    assert!(
        back(&graph, legacy_id)
            && back(&graph, legacy_block_id)
            && back(&graph, legacy_heading_id)
            && back(&graph, selected_mapping_id)
            && back(&graph, selected_heading_id)
            && back(&graph, "manual_link")
    );

    let large = format!("[[Agent A]]\n{}", "x".repeat(256 * 1024));
    let mut current = fixed.clone();
    let mut historic = vec![fixed];
    let mut successor_id = String::new();
    let mut successor_block_id = String::new();
    let mut successor_heading_id = String::new();
    for (step, (body, reason, visible)) in [
        ("[[Agent B]]\n![[Agent B#^second]]\n[[Agent B#Replacement heading]]", "", vec![0, 1, 2]),
        (
            "[[absent]]\n![[Agent B#^missing]]\n[[Agent B#Repeated]]\n![[Agent B#^forged]]\n![[Agent B#Replacement heading]]\n![[Agent B#Incomplete section]]",
            "missing_target",
            vec![0, 1, 2],
        ),
        ("No wikilink.", "", vec![0, 1, 2]),
        ("[[Agent B]] detached", "target_not_connected", vec![0, 1]),
        (
            large.as_str(),
            "source_above_relation_byte_budget",
            vec![0, 1, 2],
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let (status, edited_source) = call(
            &app,
            "POST",
            "/api/v1/imports",
            json!({"name":file_entries[0].0,"origin_kind":"path",
            "origin_ref":format!("vault/{batch}/notes/From.md"),"origin_name":file_entries[0].0,
            "content_base64":base64::engine::general_purpose::STANDARD.encode(body)}),
        )
        .await;
        assert_eq!(status, 202, "{edited_source}");
        let mut request = envelope(&current, json!([]));
        let mut edited = editor(file_entries[0].0, body);
        edited["attrs"]["obsidian_sync_source"] =
            json!({"source_id":edited_source["source_id"],"sha256":edited_source["sha256"]});
        // Caller attempts to overwrite the stored manual bundle. Only the Core-owned projection may change.
        edited["attrs"]["archeaxis_relations"] =
            json!({"schema":"archeaxis.relations/v1","relations":[]});
        request["vault_pull"] = json!({"source_id":edited_source["source_id"],"source_revision":edited_source["sha256"],
            "editor_json":edited,"visible_ordinals":visible,"revision_basis":{"reference_version":current["version"],
            "rationale":"Updated from the connected Obsidian Vault.","position":{"vault_path":file_entries[0].0,
            "source_id":edited_source["source_id"],"sha256":edited_source["sha256"]}}});
        let (status, saved) = call(&app, "PUT", &relation_route, request.clone()).await;
        assert_eq!(status, 200, "{}", saved["message"]);
        assert_eq!(
            saved["document"]["version"],
            current["version"].as_i64().unwrap() + 1
        );
        assert_eq!(saved["document"]["text_projection"], body);
        assert_eq!(call(&app, "PUT", &relation_route, request).await.0, 409);
        assert_eq!(
            call(&app, "GET", &route, Value::Null).await.1,
            saved["document"]
        );
        let edges = saved["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
            .as_array()
            .unwrap();
        assert!(edges.contains(&manual));
        assert!(edges.contains(&selected_mapping));
        assert!(edges.contains(selected_heading));
        assert!(!edges.iter().any(|edge| edge["id"] == legacy_id));
        assert!(!edges.iter().any(|edge| edge["id"] == legacy_block_id));
        assert!(!edges.iter().any(|edge| edge["id"] == legacy_heading_id));
        let (_, graph) = call(&app, "GET", &graph_a, Value::Null).await;
        assert!(
            back(&graph, "manual_link")
                && back(&graph, selected_mapping_id)
                && back(&graph, selected_heading_id)
                && !back(&graph, legacy_id)
                && !back(&graph, legacy_block_id)
                && !back(&graph, legacy_heading_id)
        );
        let (_, graph) = call(&app, "GET", &graph_b, Value::Null).await;
        if step == 0 {
            assert_eq!(saved["removed_relations"], 3);
            successor_id = saved["links"][0]["relation_id"]
                .as_str()
                .unwrap()
                .to_owned();
            assert!(back(&graph, &successor_id));
            successor_block_id = saved["links"][1]["relation_id"]
                .as_str()
                .unwrap()
                .to_owned();
            assert!(back(&graph, &successor_block_id));
            successor_heading_id = saved["links"][2]["relation_id"].as_str().unwrap().to_owned();
            assert!(back(&graph, &successor_heading_id));
            let next_heading = edges.iter().find(|edge| edge["id"] == successor_heading_id).unwrap();
            assert_eq!(next_heading["target"], json!({"kind":"document","document_id":target_b,"version":1,"block_id":heading_id("Replacement heading")}));
            assert!(next_heading.get("presentation").is_none());
            let projected = edges
                .iter()
                .find(|edge| edge["id"] == successor_block_id)
                .unwrap();
            assert_eq!(
                projected["target"],
                json!({"kind":"document","document_id":target_b,"version":1,"block_id":block_id("second")})
            );
            assert_eq!(projected["presentation"], "embed");
            assert!(
                projected["label"]
                    .as_str()
                    .unwrap()
                    .ends_with(" (fixed Obsidian block)")
            );
        } else {
            assert!(!back(&graph, &successor_id));
            assert!(!back(&graph, &successor_block_id));
            assert!(!back(&graph, &successor_heading_id));
            if step == 1 || step == 3 {
                assert_eq!(saved["links"][0]["reason"], reason);
            } else {
                assert_eq!(saved["links"], json!([]));
            }
        }
        if step == 1 {
            assert_eq!(saved["removed_relations"], 3);
            assert_eq!(
                saved["links"][1]["reason"],
                "fragment_definition_unavailable"
            );
            assert_eq!(
                saved["links"][2]["reason"],
                "fragment_definition_unavailable"
            );
            assert_eq!(saved["links"][3]["reason"], "fragment_target_not_projected");
            let section_id = saved["links"][4]["relation_id"].as_str().unwrap();
            assert_eq!(saved["links"][4]["status"], "resolved_reference");
            assert!(back(&graph, section_id));
            let section = edges.iter().find(|edge| edge["id"] == section_id).unwrap();
            assert_eq!(section["presentation"], "embed");
            assert_eq!(section["target"], json!({"kind":"document","document_id":target_b,"version":1,"block_id":heading_id("Replacement heading")}));
            assert_eq!(section.as_object().unwrap().len(), 5);
            assert_eq!(saved["document"]["editor_json"]["attrs"]["archeaxis_obsidian_heading_sections"],
                json!({"schema":"archeaxis.obsidian-heading-sections/v1","targets":{(section_id):section["target"]}}));
            assert_eq!(saved["links"][5]["reason"], "fragment_resolution_not_supported");
        }
        if step == 2 {
            assert!(saved["document"]["editor_json"]["attrs"].get("archeaxis_obsidian_heading_sections").is_none());
        }
        if step == 4 {
            assert_eq!(saved["projection_status"], reason);
        }
        current = saved["document"].clone();
        historic.push(current.clone());
    }

    // The cursor keeps the original ordinals while the referrer and its target
    // both move. The relative link only resolves from the referrer's new folder.
    let moved_owner = "deep/folder/Reading.md";
    let moved_target = "targets/Beta.md";
    let owner_proof = external_bytes(&app, batch, moved_owner, &large).await;
    let target_proof = external_bytes(&app, batch, moved_target, file_entries[2].1).await;
    let moved_members = json!([
        {"ordinal":0,"current_path":moved_owner,"proof_source_id":owner_proof["source_id"],"proof_sha256":owner_proof["sha256"]},
        {"ordinal":2,"current_path":moved_target,"proof_source_id":target_proof["source_id"],"proof_sha256":target_proof["sha256"]},
    ]);
    let edited_body = "[[../../targets/Beta#Replacement heading]]";
    let edited_source = external_bytes(&app, batch, moved_owner, edited_body).await;
    let mut edited = editor(file_entries[0].0, edited_body);
    edited["attrs"]["obsidian_sync_source"] =
        json!({"source_id":edited_source["source_id"],"sha256":edited_source["sha256"]});
    let mut request = envelope(&current, json!([]));
    request["vault_pull"] = json!({"source_id":edited_source["source_id"],"source_revision":edited_source["sha256"],
        "editor_json":edited,"visible_ordinals":[0,1,2],"moved_members":moved_members,
        "revision_basis":{"reference_version":current["version"],"rationale":"Updated from the connected Obsidian Vault.",
        "position":{"vault_path":moved_owner,"source_id":edited_source["source_id"],"sha256":edited_source["sha256"]}}});

    let wrong_bytes = external_bytes(&app, batch, moved_target, "Different file.").await;
    let mut forged = request.clone();
    forged["vault_pull"]["moved_members"][1]["proof_source_id"] = wrong_bytes["source_id"].clone();
    forged["vault_pull"]["moved_members"][1]["proof_sha256"] = wrong_bytes["sha256"].clone();
    let (status, problem) = call(&app, "PUT", &relation_route, forged).await;
    assert!((400..500).contains(&status), "{status}: {problem}");
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, current);

    let (status, moved) = call(&app, "PUT", &relation_route, request.clone()).await;
    assert_eq!(status, 200, "{moved}");
    assert_eq!(moved["links"][0]["target_ordinal"], 2);
    assert_eq!(
        moved["document"]["editor_json"]["attrs"]["obsidian_path"],
        file_entries[0].0
    );
    let moved_link = moved["links"][0]["relation_id"].as_str().unwrap();
    let edges = moved["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
        .as_array()
        .unwrap();
    let link = edges.iter().find(|edge| edge["id"] == moved_link).unwrap();
    assert_eq!(
        link["target"],
        json!({"kind":"document","document_id":target_b,"version":1,"block_id":heading_id("Replacement heading")})
    );
    assert!(edges.contains(&manual));
    assert!(back(
        &call(&app, "GET", &graph_b, Value::Null).await.1,
        moved_link
    ));

    // The next pull must reconstruct ownership from the last verified aliases
    // so that it removes its own previous edge and leaves manual edges intact.
    let next_text = "[[Agent B#Replacement heading]]";
    let next_source = external_bytes(&app, batch, moved_owner, next_text).await;
    let mut next_editor = editor(file_entries[0].0, next_text);
    next_editor["attrs"]["obsidian_sync_source"] =
        json!({"source_id":next_source["source_id"],"sha256":next_source["sha256"]});
    let mut later = envelope(&moved["document"], json!([]));
    later["vault_pull"] = json!({"source_id":next_source["source_id"],"source_revision":next_source["sha256"],
        "editor_json":next_editor,"visible_ordinals":[0,1,2],"moved_members":request["vault_pull"]["moved_members"],
        "revision_basis":{"reference_version":moved["document"]["version"],"rationale":"Updated from the connected Obsidian Vault.",
        "position":{"vault_path":moved_owner,"source_id":next_source["source_id"],"sha256":next_source["sha256"]}}});
    let (status, replaced) = call(&app, "PUT", &relation_route, later).await;
    assert_eq!(status, 200, "{replaced}");
    assert_eq!(replaced["links"][0]["reason"], "missing_target");
    assert_eq!(replaced["removed_relations"], 1);
    assert!(!back(
        &call(&app, "GET", &graph_b, Value::Null).await.1,
        moved_link
    ));
    assert!(
        replaced["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
            .as_array()
            .unwrap()
            .contains(&manual)
    );
    historic.push(moved["document"].clone());
    for version in historic {
        assert_eq!(
            call(
                &app,
                "GET",
                &format!("{route}/versions/{}", version["version"]),
                Value::Null
            )
            .await
            .1,
            version
        );
    }
}

async fn external_bytes(app: &Router, batch: &str, path: &str, text: &str) -> Value {
    let (status, source) = call(
        app,
        "POST",
        "/api/v1/imports",
        json!({"name":path,"origin_kind":"path",
        "origin_ref":format!("vault/{batch}/{path}"),"origin_name":path,
        "content_base64":base64::engine::general_purpose::STANDARD.encode(text)}),
    )
    .await;
    assert_eq!(status, 202, "{source}");
    source
}

#[tokio::test]
async fn fragment_review_invalid_targets_leave_the_same_store_writer_usable() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("parser-review.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    for (case, (text, fragment, block)) in [
        ("`a\n中`# Heading", "Heading", false),
        ("text ^named\n`abc` ^named", "named", true),
        ("text ^named `abc`", "named", true),
        ("<!--\n# Heading\n-->", "Heading", false),
        ("<!--\ntext ^named\n-->", "named", true),
        ("> ~~~\n> text ^named\n> ~~~", "named", true),
    ]
    .into_iter()
    .enumerate()
    {
        let batch = format!("parser-review-{case}");
        let link = format!("[[peer#{}{fragment}]]", if block { "^" } else { "" });
        let files = [("index.md", link.as_str()), ("peer.md", text)];
        let members: Vec<_> = files.iter().enumerate().map(|(i, (path, text))|json!({"ordinal":i,"relative_path":path,"byte_length":text.len(),"disposition":"pending"})).collect();
        assert_eq!(call(&app,"POST","/api/v1/ingest-batches",json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"batch_id":batch,"folder_label":"parser-review","expected_members":2,"members":members})).await.0, 200);
        let mut sources = Vec::new();
        let mut docs = Vec::new();
        for (ordinal, (path, content)) in files.iter().enumerate() {
            let (status, source) = call(&app,"POST",&format!("/api/v1/ingest-batches/{batch}/imports"),json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"ordinal":ordinal,"expected_sha256":format!("{:x}",Sha256::digest(content.as_bytes())),"content_base64":base64::engine::general_purpose::STANDARD.encode(content)})).await;
            assert_eq!(status, 202, "{source}");
            let (status, doc) = call(&app,"POST","/api/v1/documents",json!({"source_id":source["source_id"],"source_revision":source["sha256"],"title":path,"editor_json":{"type":"doc","content":[{"type":"paragraph","attrs":{"block_id":"selected_block"},"content":[{"type":"text","text":content}]}]}})).await;
            assert_eq!(status, 201, "{doc}");
            sources.push(source);
            docs.push(doc);
        }
        let request = json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"source_id":sources[0]["source_id"],"source_revision":sources[0]["sha256"],"document_id":docs[0]["document_id"],"expected_version":1,"content_sha256":docs[0]["content_sha256"],"targets":[{"ordinal":1,"source_id":sources[1]["source_id"],"source_revision":sources[1]["sha256"],"document":{"document_id":docs[1]["document_id"],"version":1,"content_sha256":docs[1]["content_sha256"]}}],"fragment_bindings":[{"link_ordinal":0,"target_ordinal":1,"fragment":fragment,"fragment_is_block":block,"block_id":"selected_block"}]});
        let (status, refused) = call(
            &app,
            "POST",
            &format!("/api/v1/ingest-batches/{batch}/members/0/relations"),
            request,
        )
        .await;
        // Exercise the same Store after the potentially hostile parser input, before asserting
        // rejection, so a writer-thread panic is visible as a second failed operation.
        let (save_status, saved) = call(&app,"POST","/api/v1/documents",json!({"title":"After rejected fragment","editor_json":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Writer remains usable"}]}]}})).await;
        assert_eq!(
            save_status, 201,
            "case {case}: rejected={status} {refused}; save={saved}"
        );
        assert_eq!(status, 400, "case {case}: {refused}");
        let document_path = format!(
            "/api/v1/documents/{}",
            docs[0]["document_id"].as_str().unwrap()
        );
        assert_eq!(
            call(&app, "GET", &document_path, Value::Null).await.1,
            docs[0]
        );
        let graph_path = format!("{document_path}/relations");
        assert_eq!(
            call(&app, "GET", &graph_path, Value::Null).await.1["edges"],
            json!([])
        );
    }
}

#[tokio::test]
async fn explicit_fragment_mapping_pins_a_real_block_at_the_existing_http_boundary() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("fragments.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    let files = [
        (
            "index.md",
            "[[peer#Heading]] ![[peer#^named]] [[peer#unmapped]]",
        ),
        ("peer.md", "# Heading\nContent ^named"),
    ];
    let members:Vec<_> = files.iter().enumerate().map(|(i,(path,text))|json!({"ordinal":i,"relative_path":path,"byte_length":text.len(),"disposition":"pending"})).collect();
    let (status, _) = call(&app,"POST","/api/v1/ingest-batches",json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"batch_id":"fragments","folder_label":"selected-copy","expected_members":2,"members":members})).await;
    assert_eq!(status, 200);
    let mut sources = Vec::new();
    let mut docs = Vec::new();
    for (ordinal, (path, text)) in files.iter().enumerate() {
        let (status,source)=call(&app,"POST","/api/v1/ingest-batches/fragments/imports",json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"ordinal":ordinal,"expected_sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"content_base64":base64::engine::general_purpose::STANDARD.encode(text)})).await;
        assert_eq!(status, 202, "{source}");
        let (status,doc)=call(&app,"POST","/api/v1/documents",json!({"source_id":source["source_id"],"source_revision":source["sha256"],"title":path,"editor_json":{"type":"doc","content":[{"type":"paragraph","attrs":{"block_id":"selected_block"},"content":[{"type":"text","text":text}]}]}})).await;
        assert_eq!(status, 201, "{doc}");
        sources.push(source);
        docs.push(doc);
    }
    let mut request = json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"source_id":sources[0]["source_id"],"source_revision":sources[0]["sha256"],"document_id":docs[0]["document_id"],"expected_version":1,"content_sha256":docs[0]["content_sha256"],"targets":[{"ordinal":1,"source_id":sources[1]["source_id"],"source_revision":sources[1]["sha256"],"document":{"document_id":docs[1]["document_id"],"version":1,"content_sha256":docs[1]["content_sha256"]}}],"fragment_bindings":[{"link_ordinal":0,"target_ordinal":1,"fragment":"Heading","fragment_is_block":false,"block_id":"selected_block"},{"link_ordinal":1,"target_ordinal":1,"fragment":"named","fragment_is_block":true,"block_id":"selected_block"}]});
    let path = "/api/v1/ingest-batches/fragments/members/0/relations";
    let (status, receipt) = call(&app, "POST", path, request.clone()).await;
    assert_eq!(
        status, 200,
        "explicit mapping must reach the existing writer: {receipt}"
    );
    assert_eq!(receipt["added_relations"], 2, "{receipt}");
    assert_eq!(receipt["updated_relations"], 0);
    assert_eq!(
        receipt["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][1]["presentation"],
        "embed"
    );
    assert!(
        receipt["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0]
            .get("presentation")
            .is_none()
    );
    assert_eq!(
        receipt["links"][2]["reason"],
        "fragment_resolution_not_supported"
    );
    let reference = json!({"kind":"document","document_id":docs[1]["document_id"],"version":1,"block_id":"selected_block"});
    assert_eq!(
        receipt["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0]["target"],
        reference
    );
    assert_eq!(call(&app, "POST", path, request.clone()).await.0, 409);
    request["expected_version"] = receipt["document"]["version"].clone();
    request["content_sha256"] = receipt["document"]["content_sha256"].clone();
    let (status, repeated) = call(&app, "POST", path, request).await;
    assert_eq!(status, 200);
    assert_eq!(repeated["added_relations"], 0);
    let graph_path = format!(
        "/api/v1/documents/{}/relations",
        docs[0]["document_id"].as_str().unwrap()
    );
    let graph = call(&app, "GET", &graph_path, Value::Null).await.1;
    assert_eq!(graph["edges"].as_array().unwrap().len(), 2);
    drop(app);
    let reopened = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(
        call(&reopened, "GET", &graph_path, Value::Null).await.1["edges"],
        graph["edges"]
    );
    let fixed_path = format!(
        "/api/v1/documents/{}/versions/1",
        docs[1]["document_id"].as_str().unwrap()
    );
    let (status, pinned) = call(&reopened, "GET", &fixed_path, Value::Null).await;
    assert_eq!(status, 200, "{pinned}");
    assert_eq!(pinned["blocks"][0]["block_id"], "selected_block");
}

#[tokio::test]
async fn contained_parent_links_reach_existing_api_graph_without_rewriting_original_targets() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("workspace.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    let files = [
        (
            "notes/index.md",
            "[[target]] and ![[../assets/evidence.svg]]\n`[[ghost]]`\n```md\n[[ghost]]\n```",
        ),
        ("notes/target.md", "Target note"),
        ("notes/assets-only.md", "[Evidence](../assets/evidence.svg)"),
        ("assets/evidence.svg", "<svg/>"),
    ];
    let members: Vec<_> = files.iter().enumerate().map(|(i,(path,text))|
        json!({"ordinal":i,"relative_path":path,"byte_length":text.len(),"disposition":"pending"})).collect();
    let (status, manifest) = call(&app,"POST","/api/v1/ingest-batches",json!({
        "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "batch_id":"contained","folder_label":"selected-copy","expected_members":4,"members":members})).await;
    assert_eq!(status, 200, "{manifest}");
    let mut sources = Vec::new();
    for (ordinal, (_, text)) in files.iter().enumerate() {
        let (status, source) = call(&app,"POST","/api/v1/ingest-batches/contained/imports",json!({
            "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"ordinal":ordinal,
            "expected_sha256":format!("{:x}",Sha256::digest(text.as_bytes())),
            "content_base64":base64::engine::general_purpose::STANDARD.encode(text)})).await;
        assert_eq!(status, 202, "{source}");
        sources.push(source);
    }
    let mut docs = Vec::new();
    for ordinal in 0..3 {
        let (status, doc) = call(&app,"POST","/api/v1/documents",json!({
            "source_id":sources[ordinal]["source_id"],"source_revision":sources[ordinal]["sha256"],
            "title":files[ordinal].0,"editor_json":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Edited body [[body-ghost]]"}]}]}})).await;
        assert_eq!(status, 201, "{doc}");
        docs.push(doc);
    }
    let targets: Vec<_> = (1..4).map(|i|json!({"ordinal":i,"source_id":sources[i]["source_id"],"source_revision":sources[i]["sha256"],
        "document":docs.get(i).map(|d|json!({"document_id":d["document_id"],"version":d["version"],"content_sha256":d["content_sha256"]}))})).collect();
    let mut request = json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "source_id":sources[0]["source_id"],"source_revision":sources[0]["sha256"],
        "document_id":docs[0]["document_id"],"expected_version":docs[0]["version"],"content_sha256":docs[0]["content_sha256"],"targets":targets});
    let path = "/api/v1/ingest-batches/contained/members/0/relations";
    let (status, receipt) = call(&app, "POST", path, request.clone()).await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(
        receipt["added_relations"], 2,
        "same-batch parent embed lost at real API boundary: {receipt}"
    );
    assert_eq!(receipt["links"].as_array().unwrap().len(), 2);
    assert_eq!(receipt["links"][1]["target"], "../assets/evidence.svg");
    assert_eq!(receipt["links"][1]["status"], "resolved_reference");
    assert_eq!(
        receipt["links"][1]["reason"],
        "embed_presentation_requested"
    );
    let asset =
        json!({"kind":"source","source_id":sources[3]["source_id"],"sha256":sources[3]["sha256"]});
    assert_eq!(
        receipt["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][1]["target"],
        asset
    );
    assert_eq!(
        receipt["document"]["editor_json"]["content"],
        docs[0]["editor_json"]["content"]
    );
    let graph_path = format!(
        "/api/v1/documents/{}/relations",
        docs[0]["document_id"].as_str().unwrap()
    );
    let (status, graph) = call(&app, "GET", &graph_path, Value::Null).await;
    assert_eq!(status, 200);
    assert_eq!(graph["edges"].as_array().unwrap().len(), 2);
    let mut markdown = request.clone();
    markdown["source_id"] = sources[2]["source_id"].clone();
    markdown["source_revision"] = sources[2]["sha256"].clone();
    markdown["document_id"] = docs[2]["document_id"].clone();
    markdown["expected_version"] = docs[2]["version"].clone();
    markdown["content_sha256"] = docs[2]["content_sha256"].clone();
    let (status, other) = call(
        &app,
        "POST",
        "/api/v1/ingest-batches/contained/members/2/relations",
        markdown,
    )
    .await;
    assert_eq!(status, 200, "{other}");
    assert_eq!(other["added_relations"], 1);
    assert_eq!(
        other["document"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0]["target"],
        asset
    );
    assert_eq!(call(&app, "POST", path, request.clone()).await.0, 409);
    request["expected_version"] = receipt["document"]["version"].clone();
    request["content_sha256"] = receipt["document"]["content_sha256"].clone();
    let (status, repeated) = call(&app, "POST", path, request).await;
    assert_eq!(status, 200, "{repeated}");
    assert_eq!(repeated["added_relations"], 0);
    assert_eq!(repeated["document"], receipt["document"]);
    drop(app);
    let reopened = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(
        call(&reopened, "GET", &graph_path, Value::Null).await.1["edges"],
        graph["edges"]
    );
}

async fn call(app: &Router, method: &str, path: &str, body: Value) -> (u16, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", "human")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes)
            .unwrap_or_else(|_| json!({"error":String::from_utf8_lossy(&bytes)})),
    )
}

#[tokio::test]
async fn explicit_relation_declaration_is_atomic_and_version_bound() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("relation-intent.sqlite");
    let app = archeaxis_api::app(path.to_str().unwrap()).unwrap();
    let empty = json!({"type":"doc","content":[]});
    let (status, target) = call(
        &app,
        "POST",
        "/api/v1/documents",
        json!({"title":"Target","editor_json":empty}),
    )
    .await;
    assert_eq!(status, 201, "{target}");
    let reference = json!({"kind":"document","document_id":target["document_id"],"version":1});
    let editor = json!({"type":"doc","content":[],"attrs":{"archeaxis_relations":{
        "schema":"archeaxis.relations/v1","relations":[
            {"id":"explicit","label":"Declaration","kind":"related","target":reference},
            {"id":"ingest_spoof","label":"AI or imported by label only","kind":"related","target":reference}
        ]
    }}});
    let request = json!({"title":"Relations","editor_json":editor,"create_request_id":"new-relations",
        "relation_intent":{"request_id":"explicit-choice","declare":["explicit"]}});
    let (status, created) = call(&app, "POST", "/api/v1/documents", request.clone()).await;
    assert_eq!(status, 201, "{created}");
    let (status, replay) = call(&app, "POST", "/api/v1/documents", request.clone()).await;
    assert_eq!((status, replay), (201, created.clone()));
    let mut forged_replay = request;
    forged_replay["relation_intent"]["declare"] = json!(["ingest_spoof"]);
    assert_eq!(
        call(&app, "POST", "/api/v1/documents", forged_replay)
            .await
            .0,
        409
    );

    let path = format!(
        "/api/v1/documents/{}",
        created["document_id"].as_str().unwrap()
    );
    let (status, graph) = call(&app, "GET", &format!("{path}/relations"), Value::Null).await;
    assert_eq!(status, 200, "{graph}");
    assert!(
        graph["edges"]
            .as_array()
            .unwrap()
            .iter()
            .all(|edge| edge.get("provenance").is_none())
    );
    let automatic = json!({"expected_version":1,"editor_json":created["editor_json"]});
    let (status, saved) = call(&app, "PUT", &format!("{path}/draft"), automatic).await;
    assert_eq!(status, 200, "{saved}");
    assert_eq!(saved["version"], 2);
    let (_, graph) = call(
        &app,
        "GET",
        &format!("{path}/relations?provenance=true"),
        Value::Null,
    )
    .await;
    assert_eq!(
        graph["edges"][0]["provenance"],
        json!({
            "kind":"human_declared", "requested_by":"human", "request_id":"explicit-choice"
        })
    );
    assert_eq!(graph["edges"][1]["provenance"], json!({"kind":"unknown"}));

    let fake = json!({"expected_version":2,"editor_json":saved["editor_json"],
        "relation_intent":{"request_id":"fake","declare":["ingest_spoof"]}});
    assert_eq!(
        call(&app, "PUT", &format!("{path}/draft"), fake).await.0,
        400
    );
    let (_, unchanged) = call(&app, "GET", &path, Value::Null).await;
    assert_eq!(unchanged["version"], 2);
    let mut edited = saved["editor_json"].clone();
    edited["attrs"]["archeaxis_relations"]["relations"][0]["label"] =
        json!("Different relation text");
    let (status, revised) = call(
        &app,
        "PUT",
        &format!("{path}/draft"),
        json!({"expected_version":2,"editor_json":edited}),
    )
    .await;
    assert_eq!(status, 200, "{revised}");
    let (_, latest) = call(
        &app,
        "GET",
        &format!("{path}/relations?provenance=true"),
        Value::Null,
    )
    .await;
    assert_eq!(latest["edges"][0]["provenance"], json!({"kind":"unknown"}));
    let (_, historical) = call(
        &app,
        "GET",
        &format!("{path}/relations?version=1&provenance=true"),
        Value::Null,
    )
    .await;
    assert_eq!(
        historical["edges"][0]["provenance"]["kind"],
        "human_declared"
    );
}

#[tokio::test]
async fn imported_note_links_reach_the_existing_document_graph() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("workspace.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    let files = [
        ("notes/a.md", "See [[b]] and ![[image.svg]]."),
        ("notes/b.md", "Target note"),
        ("image.svg", "<svg/>"),
    ];
    let members: Vec<_> = files.iter().enumerate().map(|(i,(path, text))|
        json!({"ordinal":i,"relative_path":path,"byte_length":text.len(),"disposition":"pending"})).collect();
    let (status, manifest) = call(&app,"POST","/api/v1/ingest-batches",json!({
        "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "batch_id":"vault","folder_label":"selected-copy","expected_members":files.len(),"members":members})).await;
    assert_eq!(status, 200, "{manifest}");
    let mut imported = Vec::new();
    for (ordinal, (_, text)) in files.iter().enumerate() {
        let (status,source) = call(&app,"POST","/api/v1/ingest-batches/vault/imports",json!({
            "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"ordinal":ordinal,
            "expected_sha256":format!("{:x}",Sha256::digest(text.as_bytes())),
            "content_base64":base64::engine::general_purpose::STANDARD.encode(text)})).await;
        assert_eq!(status, 202, "{source}");
        imported.push(source);
    }
    for source in &imported {
        let (status, actual) = call(
            &app,
            "GET",
            &format!("/api/v1/sources/{}", source["source_id"].as_str().unwrap()),
            Value::Null,
        )
        .await;
        assert_eq!(
            status, 200,
            "single-source identity must not require a capped listing: {actual}"
        );
        assert_eq!(actual["source_id"], source["source_id"]);
        assert_eq!(actual["source_revision"], source["sha256"]);
        assert_eq!(actual["sha256"], source["sha256"]);
        assert!(actual["imported_at"].is_string());
        assert!(actual["original_name"].is_string());
    }
    assert_eq!(
        call(&app, "GET", "/api/v1/sources/missing", Value::Null)
            .await
            .0,
        404
    );
    let mut docs = Vec::new();
    for ordinal in 0..2 {
        let (status,doc) = call(&app,"POST","/api/v1/documents",json!({
            "source_id":imported[ordinal]["source_id"],"source_revision":imported[ordinal]["sha256"],
            "title":files[ordinal].0,"editor_json":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":files[ordinal].1}]}]}})).await;
        assert_eq!(status, 201, "{doc}");
        docs.push(doc);
    }
    let path = format!(
        "/api/v1/documents/{}/relations",
        docs[0]["document_id"].as_str().unwrap()
    );
    let (_, before) = call(&app, "GET", &path, Value::Null).await;
    assert_eq!(
        before["edges"],
        json!([]),
        "import and ordinary document creation alone do not consume links"
    );
    let body = json!({"workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "source_id":imported[0]["source_id"],"source_revision":imported[0]["sha256"],
        "document_id":docs[0]["document_id"],"expected_version":docs[0]["version"],"content_sha256":docs[0]["content_sha256"],
        "targets":[{"ordinal":1,"source_id":imported[1]["source_id"],"source_revision":imported[1]["sha256"],
            "document":{"document_id":docs[1]["document_id"],"version":1,"content_sha256":docs[1]["content_sha256"]}},
            {"ordinal":2,"source_id":imported[2]["source_id"],"source_revision":imported[2]["sha256"],"document":null}]});
    let mut stale_scope = body.clone();
    stale_scope["restore_epoch"] = json!("old-epoch");
    let (status, refused) = call(
        &app,
        "POST",
        "/api/v1/ingest-batches/vault/members/0/relations",
        stale_scope,
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(refused["code"], "AAK-INGEST-RELATION-001");
    assert!(
        refused.get("current_version").is_none(),
        "scope failure must not invent a zero Document version"
    );
    let (status, receipt) = call(
        &app,
        "POST",
        "/api/v1/ingest-batches/vault/members/0/relations",
        body.clone(),
    )
    .await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["added_relations"], 2);
    assert_eq!(receipt["input_kind"], "immutable_original_markdown");
    assert_eq!(
        receipt["document"]["editor_json"]["content"],
        docs[0]["editor_json"]["content"]
    );
    let (status, graph) = call(&app, "GET", &path, Value::Null).await;
    assert_eq!(status, 200, "{graph}");
    assert_eq!(
        graph["edges"].as_array().unwrap().len(),
        2,
        "real imported Markdown links are not consumed by the canonical graph: {graph}"
    );
    assert_eq!(
        call(
            &app,
            "POST",
            "/api/v1/ingest-batches/vault/members/0/relations",
            body.clone()
        )
        .await
        .0,
        409,
        "stale replay must not bypass expected version"
    );
    let mut fresh = body.clone();
    fresh["expected_version"] = receipt["document"]["version"].clone();
    fresh["content_sha256"] = receipt["document"]["content_sha256"].clone();
    let (status, repeat) = call(
        &app,
        "POST",
        "/api/v1/ingest-batches/vault/members/0/relations",
        fresh,
    )
    .await;
    assert_eq!(status, 200, "{repeat}");
    assert_eq!(repeat["added_relations"], 0);
    assert_eq!(repeat["document"], receipt["document"]);
    let mut unknown = body.clone();
    unknown["arbitrary_links"] = json!([]);
    assert_eq!(
        call(
            &app,
            "POST",
            "/api/v1/ingest-batches/vault/members/0/relations",
            unknown
        )
        .await
        .0,
        422
    );
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/ingest-batches/vault/members/0/relations")
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", "machine")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 403);
    drop(app);
    let reopened = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (status, after) = call(&reopened, "GET", &path, Value::Null).await;
    assert_eq!(status, 200);
    assert_eq!(after["edges"], graph["edges"]);
    assert_eq!(
        call(
            &reopened,
            "POST",
            "/api/v1/ingest-batches/vault/members/0/relations",
            body
        )
        .await
        .0,
        409
    );
}
