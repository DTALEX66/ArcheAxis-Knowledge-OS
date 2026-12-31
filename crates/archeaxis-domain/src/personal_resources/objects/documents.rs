//! A document has one identity even when it carries multiple business attributes.
use super::*;
use crate::{ai_asset, document, research};

pub(super) fn load(view: &mut View<'_>) -> Result<(), Error> {
    if view.wants("document") {
        documents(view)?;
    }
    if view.wants("check") {
        checks(view)?;
    }
    Ok(())
}

fn eligible(attrs: &Value) -> bool {
    // Candidate answer turns, machine evaluations and provider journals are working
    // records. Their private payloads and their counts are not personal resources.
    ![
        "archeaxis_machine_evaluation",
        "archeaxis_deeptutor_question_turn_candidate",
        "archeaxis_deeptutor_teaching_feedback_candidate",
        "archeaxis_deeptutor_journey",
        "archeaxis_scene_slider",
    ]
    .iter()
    .any(|key| attrs.get(*key).is_some())
}

fn verified(conn: &Connection, id: &str, version: i64) -> Result<Option<Value>, Error> {
    // Human visibility is determined by the current record as well as by the
    // pinned revision. A formerly personal note can become an internal record.
    // Never use old snapshots, references or checks to bypass the new boundary.
    let current: Option<i64> = conn.query_row(
        "SELECT max(current_version) FROM documents WHERE document_id=?1",
        [id],
        |r| r.get(0),
    )?;
    let Some(current) = current.filter(|v| *v >= version && version > 0) else {
        return Ok(None);
    };
    let read = |version| -> Result<Option<Value>, Error> {
        match document::read_verified(conn, id, Some(version)) {
            Ok(doc) if eligible(&doc["editor_json"]["attrs"]) => Ok(Some(doc)),
            Err(document::Error::Sql(e)) => Err(e.into()),
            _ => Ok(None),
        }
    };
    if current != version && read(current)?.is_none() {
        return Ok(None);
    }
    read(version)
}

pub(super) fn exact(
    conn: &Connection,
    id: &str,
    version: i64,
    hash: &str,
) -> Result<Option<Pin>, Error> {
    Ok(verified(conn, id, version)?
        .filter(|doc| doc["content_sha256"] == hash)
        .map(|_| document_pin(id, version, hash)))
}

fn documents(view: &mut View<'_>) -> Result<(), Error> {
    let version = match view.only {
        None => None,
        Some(p) => {
            let Some(v) = p
                .revision
                .split_once(':')
                .and_then(|(v, _)| v.parse::<i64>().ok())
                .filter(|v| *v > 0)
            else {
                return Ok(());
            };
            Some(v)
        }
    };
    let mut stmt = view.conn.prepare(
        "SELECT d.document_id,d.current_version,v.version,v.content_sha256,
                strftime('%Y-%m-%dT%H:%M:%fZ',d.created_at),
                strftime('%Y-%m-%dT%H:%M:%fZ',v.created_at)
           FROM documents d JOIN document_versions v
           ON d.document_id=v.document_id AND v.version=coalesce(?2,d.current_version)
          WHERE ?1 IS NULL OR d.document_id=?1",
    )?;
    let mut rows = stmt.query(params![view.id(), version])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let current: i64 = row.get(1)?;
        let version: i64 = row.get(2)?;
        let hash: String = row.get(3)?;
        let key = document_pin(&id, version, &hash);
        if view.only.is_some_and(|p| p != &key) {
            continue;
        }
        let Some(doc) = verified(view.conn, &id, version)? else {
            continue;
        };
        let mut item = resource(
            key,
            "materials",
            "document",
            "03",
            doc["title"].as_str().unwrap_or_default(),
        );
        item.version = Some(version);
        item.created_at = row.get(4)?;
        item.updated_at = row.get(5)?;
        item.status = "saved".into();
        item.format = "document".into();
        if let (Some(sid), Some(sha)) = (doc["source_id"].as_str(), doc["source_revision"].as_str())
        {
            if !attach_source(view.conn, &mut item, sid, sha)? {
                continue;
            }
        } else {
            item.category = "note".into();
        }
        let attrs = &doc["editor_json"]["attrs"];
        if !classify(view, &mut item, &doc, attrs)? {
            continue;
        }
        if item.library != "ai" && item.library != "learning" {
            item.tags = doc["tags"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v["name"].as_str().map(str::to_owned))
                .collect();
            add_relations(view.conn, &mut item, attrs)?;
        }
        if version != current {
            item.status = "historical".into();
        }
        if view.only.is_some() && item.detail.is_none() {
            item.detail = Some(item.summary.clone());
        }
        view.add(item);
    }
    Ok(())
}

fn classify(
    view: &View<'_>,
    item: &mut Resource,
    doc: &Value,
    attrs: &Value,
) -> Result<bool, Error> {
    if let Some(namespace) = grants::TYPES
        .into_iter()
        .find(|key| attrs.get(*key).is_some())
    {
        authorize_record(view.conn, item, namespace, &attrs[namespace])?;
    } else if attrs.get(ai_asset::NAMESPACE).is_some() {
        let Ok(Some(asset)) = ai_asset::metadata(&doc["editor_json"]) else {
            return Ok(false);
        };
        let (category, label) = match asset.kind {
            ai_asset::Kind::Memory => ("memory", "记忆"),
            ai_asset::Kind::KnowledgePackage => ("context_package", "知识包"),
            ai_asset::Kind::Rule => ("rule", "规则"),
            ai_asset::Kind::Skill => ("skill", "技能"),
            ai_asset::Kind::Experience => ("experience", "经验"),
        };
        set_kind(item, "ai", category, "13");
        item.status = match asset.state {
            ai_asset::State::Candidate => "candidate",
            ai_asset::State::Withdrawn => "withdrawn",
            ai_asset::State::Adopted if asset.expires_at.is_some_and(|t| view.now >= t) => {
                "expired"
            }
            ai_asset::State::Adopted => "adopted",
        }
        .into();
        item.summary = label.into();
        if asset.state != ai_asset::State::Withdrawn {
            for reference in asset.scope.iter().chain(&asset.provenance) {
                if let Some(key) = reference_pin(view.conn, reference)? {
                    item.relations.push(key);
                }
            }
            for member in &asset.members {
                if let Some(key) = exact(
                    view.conn,
                    &member.document_id,
                    member.version,
                    &member.content_sha256,
                )? {
                    item.relations.push(key);
                }
            }
            item.summary = format!(
                "{label} · {} 项可查关联",
                item.relations
                    .iter()
                    .collect::<std::collections::BTreeSet<_>>()
                    .len()
            );
            // Never serialize the raw source payload, review basis, or arbitrary JSON.
            if let Some(text) = asset
                .content
                .as_str()
                .or_else(|| asset.content["text"].as_str())
            {
                text_preview(view, item, text);
            }
        }
    } else if attrs.get("archeaxis_machine_rubric").is_some() {
        set_kind(item, "ai", "rubric", "14");
        item.summary = "评测标准".into();
    } else if let Some(r) = attrs.get("archeaxis_research") {
        let Ok(research) = serde_json::from_value::<research::Research>(r.clone()) else {
            return Ok(false);
        };
        if research.schema != research::SCHEMA {
            return Ok(false);
        }
        set_kind(item, "research", "research", "05");
        item.summary = line(&research.question, 240);
        let mut details = vec![research.question.clone()];
        for material in &research.materials {
            if let Some(key) = reference_pin(view.conn, &material.reference)? {
                if let Some(cite) = &material.citation
                    && key.kind == "source"
                    && key.revision == cite.source_sha256
                    && let Some((sid, sha, position)) =
                        crate::anchor::get_anchor(view.conn, &cite.anchor_id)?
                    && sid == key.id
                    && sha == cite.source_sha256
                    && hex::encode(Sha256::digest(position.as_bytes()))
                        == cite.anchor_position_sha256
                {
                    item.relations.push(pin(
                        "anchor",
                        &cite.anchor_id,
                        &digest(&[&sid, &sha, &position]),
                    ));
                }
                item.relations.push(key);
                details.push(material.note.clone());
            }
        }
        for entry in research
            .hypotheses
            .iter()
            .chain(&research.methods)
            .chain(&research.experiments)
            .chain(&research.counterevidence)
            .chain(&research.unresolved)
        {
            details.push(entry.text.clone());
            for r in &entry.references {
                if let Some(key) = reference_pin(view.conn, r)? {
                    item.relations.push(key);
                }
            }
        }
        for conclusion in &research.conclusions {
            details.push(conclusion.text.clone());
            for r in conclusion.sources.iter().chain(&conclusion.basis) {
                if let Some(key) = reference_pin(view.conn, r)? {
                    item.relations.push(key);
                }
            }
        }
        item.search_text = details.join("\n");
        item.summary.push_str(&format!(
            " · {} 项结论 · {} 项待解决",
            research.conclusions.len(),
            research.unresolved.len()
        ));
        if view.only.is_some() {
            item.detail = Some(clipped(&item.search_text, 4096));
        }
    } else if let Some(c) = attrs.get("archeaxis_collection") {
        let Ok(collection) = crate::collection::parse(c) else {
            return Ok(false);
        };
        set_kind(item, "materials", "collection", "03");
        let mut count = 0;
        for record in &collection.records {
            if let Some(key) = reference_pin(view.conn, &record.reference)? {
                item.relations.push(key);
                count += 1;
            }
        }
        item.summary = format!("{count} 项可查记录 · {} 个视图", collection.views.len());
    } else if let Some(expr) = attrs.get("archeaxis_expression") {
        set_kind(item, "research", "canvas", "21");
        item.format = "canvas".into();
        item.summary = format!(
            "{} 个节点 · {} 条连线",
            count(&expr["nodes"]),
            count(&expr["edges"])
        );
        for node in expr["nodes"].as_array().into_iter().flatten() {
            if let (Some(sid), Some(hash)) = (
                node["media"]["source_id"].as_str(),
                node["media"]["sha256"].as_str(),
            ) && let Some(key) = reference_pin(
                view.conn,
                &Reference::Source {
                    source_id: sid.into(),
                    sha256: hash.into(),
                },
            )? {
                item.relations.push(key);
            }
        }
        item.search_text =
            crate::expression::text_projection(&doc["editor_json"]).unwrap_or_default();
        if view.only.is_some() {
            item.detail = Some(clipped(
                &format!("{}\n{}", item.summary, item.search_text),
                4096,
            ));
        }
    } else if attrs.get("archeaxis_canvas_document").is_some() {
        set_kind(item, "research", "canvas", "03");
        item.format = "canvas".into();
        item.summary = format!("{} 个可编辑文本块", count(&doc["blocks"]));
        item.search_text = doc["text_projection"].as_str().unwrap_or_default().into();
        if view.only.is_some() {
            item.detail = Some(clipped(
                &format!("{}\n{}", item.summary, item.search_text),
                4096,
            ));
        }
    } else if let Some((category, page, summary)) = learning_document(attrs) {
        set_kind(item, "learning", category, page);
        item.summary = summary;
        if matches!(category, "classroom" | "outline") {
            item.status = "candidate".into();
        }
    } else {
        let text = doc["text_projection"].as_str().unwrap_or_default();
        if attrs.get("archeaxis_relations").is_some() && text.trim().is_empty() {
            set_kind(item, "research", "graph", "04");
            item.summary = "文档关系".into();
        } else {
            text_preview(view, item, text);
        }
    }
    Ok(true)
}

fn count(v: &Value) -> usize {
    v.as_array().map_or(0, Vec::len)
}

fn set_kind(item: &mut Resource, library: &str, category: &str, page: &str) {
    item.library = library.into();
    item.category = category.into();
    item.page = page.into();
}

fn learning_document(attrs: &Value) -> Option<(&'static str, &'static str, String)> {
    let (category, page, label) = [
        ("archeaxis_scene_position", "progress", "06", "课堂进度"),
        (
            "archeaxis_imported_course_position",
            "progress",
            "06",
            "课程进度",
        ),
        ("archeaxis_imported_course", "course", "07", "导入课程"),
        (
            "archeaxis_visual_pptx_course",
            "courseware",
            "07",
            "演示课件",
        ),
        (
            "archeaxis_editable_pptx_course",
            "courseware",
            "07",
            "可编辑课件",
        ),
        (
            "archeaxis_deeptutor_question_acceptance",
            "question",
            "06",
            "已选练习题",
        ),
        (
            "archeaxis_deeptutor_question",
            "question",
            "06",
            "导入练习题",
        ),
        (
            "archeaxis_pbl_practice_preparation",
            "plan",
            "06",
            "实践准备",
        ),
        (
            "archeaxis_openmaic_scene_candidate",
            "classroom",
            "07",
            "课堂候选",
        ),
        (
            "archeaxis_openmaic_interactive_outline_generate_candidate",
            "outline",
            "07",
            "课堂提纲候选",
        ),
        (
            "archeaxis_openmaic_outline_generate_candidate",
            "outline",
            "07",
            "课堂提纲候选",
        ),
        (
            "archeaxis_openmaic_outline_candidate",
            "outline",
            "07",
            "课堂提纲候选",
        ),
    ]
    .into_iter()
    .find_map(|(key, cat, page, label)| attrs.get(key).map(|_| (cat, page, label)))?;
    let mut summary = label.to_owned();
    if let Some(scenes) = attrs["archeaxis_imported_course"]["scenes"].as_array() {
        summary.push_str(&format!(" · {} 个场景", scenes.len()));
    }
    Some((category, page, summary))
}

fn authorize_record(
    conn: &Connection,
    item: &mut Resource,
    namespace: &str,
    g: &Value,
) -> Result<(), Error> {
    set_kind(item, "ai", "authorization", "13");
    item.summary = match namespace {
        "archeaxis_context_grant" => "知识使用授权",
        "archeaxis_asset_context_grant" => "知识资产授权",
        "archeaxis_provider_material_grant" => "练习材料授权",
        _ => "上下文授权",
    }
    .into();
    item.status = match g["state"].as_str() {
        Some(s @ ("candidate" | "granted" | "revoked")) => s,
        _ => "unknown",
    }
    .into();
    if let Some(id) = g["knowledge_id"].as_str()
        && let Some(key) = reference_pin(
            conn,
            &Reference::Knowledge {
                knowledge_id: id.into(),
            },
        )?
    {
        item.relations.push(key);
    }
    for target in [&g["asset"], &g["material"]] {
        if let (Some(id), Some(v), Some(hash)) = (
            target["document_id"].as_str(),
            target["version"].as_i64(),
            target["content_sha256"].as_str(),
        ) && let Some(key) = exact(conn, id, v, hash)?
        {
            item.relations.push(key);
        }
    }
    Ok(())
}

fn add_relations(conn: &Connection, item: &mut Resource, attrs: &Value) -> Result<(), Error> {
    if let Some(raw) = attrs.get("archeaxis_relations")
        && let Ok(links) = serde_json::from_value::<research::Relations>(raw.clone())
        && links.schema == research::RELATION_SCHEMA
    {
        let mut labels = Vec::new();
        for rel in links.relations {
            if let Some(key) = reference_pin(conn, &rel.target)? {
                item.relations.push(key);
                labels.push(rel.label);
            }
        }
        if item.category == "graph" {
            item.summary = format!("{} 条可查看的文档关系", labels.len());
            item.search_text = labels.join("\n");
            item.detail = Some(clipped(&item.search_text, 4096));
        }
    }
    Ok(())
}

fn checks(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT c.check_id,c.document_id,c.version,c.dimension,c.receipt_json,
                strftime('%Y-%m-%dT%H:%M:%fZ',c.recorded_at),d.title,v.content_sha256
         FROM document_checks c JOIN documents d ON c.document_id=d.document_id
         JOIN document_versions v ON v.document_id=c.document_id AND c.version=v.version
         WHERE (?1 IS NULL OR c.check_id=?1)",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let did: String = row.get(1)?;
        let version: i64 = row.get(2)?;
        let dimension: String = row.get(3)?;
        let raw: String = row.get(4)?;
        let title: String = row.get(6)?;
        let hash: String = row.get(7)?;
        let Ok(data) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        if !data["event_kind"].is_null()
            || data["document_id"] != did
            || data["check_id"] != id
            || data["version"] != version
            || data["content_sha256"] != hash
            || data["dimension"] != dimension
            || !data["attempt_id"].is_null()
        {
            continue;
        }
        let Some(doc) = exact(view.conn, &did, version, &hash)? else {
            continue;
        };
        let key = pin("check", &id, &digest(&[&did, &hash, &raw]));
        let mut item = resource(key, "research", "check", "03", &title);
        item.status = match data["status"].as_str() {
            Some(
                status @ ("pending" | "unverified" | "faithful" | "mismatch" | "passed"
                | "supported" | "refuted" | "failed" | "original_unclear" | "conflicting"
                | "uncertain"),
            ) => status,
            _ => "unknown",
        }
        .into();
        item.created_at = row.get(5)?;
        item.updated_at = item.created_at.clone();
        item.version = Some(version);
        item.format = dimension.clone();
        item.summary = if dimension == "recognition_fidelity" {
            "识别保真核对"
        } else {
            "专业依据核对"
        }
        .into();
        item.locator =
            Some(serde_json::json!({"document_id":did,"version":version,"content_sha256":hash}));
        item.relations.push(doc);
        if view.only.is_some() {
            item.detail = Some(format!("{} · 文档第 {} 版", item.summary, version));
        }
        view.add(item);
    }
    Ok(())
}
