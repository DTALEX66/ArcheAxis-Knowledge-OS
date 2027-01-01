use super::*;
use crate::{course, learning as study, provider_learning, teaching};

pub(super) fn load(view: &mut View<'_>) -> Result<(), Error> {
    if view.wants("course") || view.wants("artifact") {
        courses(view)?;
    }
    if view.wants("assessment") {
        assessments(view)?;
    }
    if view.wants("card") {
        cards(view)?;
    }
    if view.wants("teaching") {
        teaching_records(view)?;
    }
    if view.wants("activity") {
        activities(view)?;
    }
    Ok(())
}

fn course_pin(id: &str, manifest: &Value) -> Pin {
    pin("course", id, &digest(&[&manifest.to_string()]))
}

fn courses(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT manifest_id,title,strftime('%Y-%m-%dT%H:%M:%fZ',created_at)
         FROM general_courses WHERE ?1 IS NULL OR manifest_id=?1 OR manifest_id=(
             SELECT manifest_id FROM general_course_artifacts WHERE artifact_id=?1)",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let title: String = row.get(1)?;
        let Some(read) = course::read_candidate(view.conn, &id)? else {
            continue;
        };
        let manifest = &read["manifest"];
        if manifest["manifest_id"] != id || manifest["title"] != title {
            continue;
        }
        let key = course_pin(&id, manifest);
        let mut course = resource(key.clone(), "learning", "course", "07", &title);
        course.created_at = row.get(2)?;
        course.updated_at = course.created_at.clone();
        course.format = "course".into();
        course.status = if read["stale"] == true {
            "stale"
        } else {
            "candidate"
        }
        .into();
        let mut components = Vec::new();
        let mut source = std::collections::BTreeSet::new();
        for b in read["bindings"].as_array().into_iter().flatten() {
            if b["knowledge_id"] != b["knowledge_version"] || b["stale"] != false {
                continue;
            }
            let (Some(kid), Some(sid), Some(sha)) = (
                b["knowledge_id"].as_str(),
                b["source_id"].as_str(),
                b["source_revision"].as_str(),
            ) else {
                continue;
            };
            course.relations.push(pin("knowledge", kid, kid));
            course.relations.push(pin("source", sid, sha));
            source.insert((sid, sha));
            if let Some(c) = manifest["knowledge_components"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|c| c["component_id"] == b["component_id"])
                && let Some(name) = c["title"].as_str()
                && !components.contains(&name)
            {
                components.push(name);
            }
        }
        if source.len() == 1
            && let Some(&(sid, sha)) = source.first()
        {
            course.source_id = Some(sid.into());
            course.source_revision = Some(sha.into());
        }
        let mut artifacts = view.conn.prepare_cached(
            "SELECT artifact_id,artifact_json FROM general_course_artifacts
             WHERE manifest_id=?1 ORDER BY artifact_id",
        )?;
        let mut children = artifacts.query([&id])?;
        let mut labels = Vec::new();
        while let Some(child) = children.next()? {
            let aid: String = child.get(0)?;
            let raw: String = child.get(1)?;
            let Ok(artifact) = serde_json::from_str::<Value>(&raw) else {
                continue;
            };
            if artifact["artifact_id"] != aid
                || !manifest["artifacts"]
                    .as_array()
                    .is_some_and(|v| v.contains(&artifact))
            {
                continue;
            }
            let apin = pin("artifact", &aid, &digest(&[&key.revision, &raw]));
            course.relations.push(apin.clone());
            let label = match artifact["artifact_type"].as_str() {
                Some("lesson") => "课程讲义",
                Some("quiz") => "课堂测验",
                Some("exercise") => "练习",
                _ => "课件",
            };
            labels.push(label);
            let native =
                artifact["renderer"] == "native-lesson" && artifact["artifact_type"] == "lesson";
            if native
                && manifest["artifacts"]
                    .as_array()
                    .is_some_and(|v| v.len() == 1)
                && course.status != "stale"
            {
                course.locator =
                    Some(serde_json::json!({"artifact_id":aid,"renderer":"native-lesson"}));
            }
            if !view.wants("artifact") {
                continue;
            }
            let name = artifact
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or(label);
            let mut item = resource(
                apin,
                "learning",
                "courseware",
                "07",
                &format!("{title} · {name}"),
            );
            item.relations.push(key.clone());
            item.format = "courseware".into();
            item.locator = Some(
                serde_json::json!({"course_id":id,"renderer":if native {Some("native-lesson")} else {None}}),
            );
            item.status = course.status.clone();
            item.summary = format!("{label} · 待人工复核");
            // No independent artifact creation time exists in this schema.
            if view.only.is_some() {
                let ids = artifact["knowledge_ids"].as_array();
                let names = manifest["knowledge_components"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|c| ids.is_some_and(|ids| ids.contains(&c["component_id"])))
                    .filter_map(|c| c["title"].as_str())
                    .filter(|s| components.contains(s))
                    .collect::<Vec<_>>();
                item.detail = Some(clipped(
                    &format!("{}\n{}", item.summary, names.join("\n")),
                    4096,
                ));
            }
            view.add(item);
        }
        course.summary = format!("{} 项课件 · 待人工复核", labels.len());
        course.search_text = components.join("\n");
        if view.only.is_some() {
            course.detail = Some(clipped(
                &format!("{}\n{}", labels.join(" · "), course.search_text),
                4096,
            ));
        }
        if view.wants("course") {
            view.add(course);
        }
    }
    Ok(())
}

fn assessment_pin(a: &study::AssessmentRecord) -> Pin {
    pin(
        "assessment",
        &a.assessment_id,
        &digest(&[&a.item_key, &a.knowledge_version, &a.question, &a.content]),
    )
}

fn assessments(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT assessment_id,strftime('%Y-%m-%dT%H:%M:%fZ',created_at)
           FROM learning_assessments WHERE ?1 IS NULL OR assessment_id=?1",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let Some(a) = study::assessment_by_id(view.conn, &id)? else {
            continue;
        };
        if a.knowledge_version != a.knowledge_id || !study::assessment_readable(view.conn, &a)? {
            continue;
        }
        let mut item = resource(
            assessment_pin(&a),
            "learning",
            "assessment",
            "06",
            &line(&a.content, 80),
        );
        item.created_at = row.get(1)?;
        item.updated_at = item.created_at.clone();
        item.status = "saved".into();
        item.format = "question".into();
        item.relations
            .push(pin("knowledge", &a.knowledge_id, &a.knowledge_version));
        if let Some(anchor) = &a.anchor_id {
            materials::attach_anchor(view.conn, &mut item, anchor, None)?;
            if item.source_id != a.source_id {
                continue;
            }
        }
        item.locator.get_or_insert_with(|| serde_json::json!({}))["item_key"] =
            serde_json::json!(a.item_key);
        // The source is independently readable. Saved answers never enter this projection.
        text_preview(view, &mut item, &a.question);
        view.add(item);
    }
    Ok(())
}

fn cards(view: &mut View<'_>) -> Result<(), Error> {
    // Do not call ensure_card_references() from this read path. Include real cards only,
    // not arbitrary event-only log entries. A review changes progress, not the fixed target.
    let mut stmt = view.conn.prepare(
        "WITH cards AS (
            SELECT item_key,MIN(referenced_at) first_seen,MAX(referenced_at) last_seen
              FROM card_references WHERE ?1 IS NULL OR item_key=?1 GROUP BY item_key
         ), progress AS (
            SELECT item_key,MAX(event_id) latest,COUNT(*) reviews FROM learning_events
             WHERE ?1 IS NULL OR item_key=?1 GROUP BY item_key
         )
         SELECT c.item_key,strftime('%Y-%m-%dT%H:%M:%fZ',c.first_seen),
                strftime('%Y-%m-%dT%H:%M:%fZ',max(c.last_seen,coalesce(e.created_at,c.last_seen))),
                coalesce(p.reviews,0),strftime('%Y-%m-%dT%H:%M:%fZ',e.next_review)
           FROM cards c LEFT JOIN progress p ON p.item_key=c.item_key
           LEFT JOIN learning_events e ON e.event_id=p.latest",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let key: String = row.get(0)?;
        let assessment = study::assessment_for_item_key(view.conn, &key)?;
        let mut links = Vec::new();
        if let Some(a) = &assessment {
            if a.knowledge_id != a.knowledge_version || !study::assessment_readable(view.conn, a)? {
                continue;
            }
            links.push(assessment_pin(a));
            links.push(pin("knowledge", &a.knowledge_id, &a.knowledge_version));
        } else {
            let mut refs = view.conn.prepare_cached(
                "SELECT k.knowledge_id FROM card_references r JOIN knowledge k ON k.knowledge_id=r.knowledge_id
                 LEFT JOIN knowledge_v3_metadata v ON v.knowledge_id=k.knowledge_id
                 WHERE r.item_key=?1 AND (k.status='accepted' OR
                      (k.status='candidate' AND k.knowledge_type IN ('PERSONAL_DEFINITION','PERSONAL_EXPERIENCE')))
                   AND (v.valid_from IS NULL OR julianday(v.valid_from)<=julianday('now'))
                   AND (v.valid_to IS NULL OR julianday(v.valid_to)>julianday('now'))
                 ORDER BY k.knowledge_id",
            )?;
            let mut matches = refs.query([&key])?;
            while let Some(r) = matches.next()? {
                let id: String = r.get(0)?;
                links.push(pin("knowledge", &id, &id));
            }
            if links.is_empty() {
                continue;
            }
        }
        let revision = digest(
            &links
                .iter()
                .map(|p| p.revision.as_str())
                .collect::<Vec<_>>(),
        );
        let title = study::item_display_title(view.conn, &key)?;
        let mut item = resource(
            pin("card", &key, &revision),
            "learning",
            "card",
            "06",
            &title,
        );
        item.created_at = row.get(1)?;
        item.updated_at = row.get(2)?;
        item.relations = links;
        item.format = "card".into();
        let reviews: i64 = row.get(3)?;
        let next: Option<String> = row.get(4)?;
        item.status = if reviews > 0 { "recorded" } else { "saved" }.into();
        item.summary = format!("{} 次学习记录", reviews);
        if let Some(when) = next {
            item.summary.push_str(&format!(" · 下次复习 {when}"));
        }
        if view.only.is_some() {
            item.detail = Some(item.summary.clone());
        }
        view.add(item);
    }
    Ok(())
}

fn readable_teaching(conn: &Connection, id: &str) -> Result<Option<teaching::RecordView>, Error> {
    let r = match teaching::get(conn, id) {
        Ok(Some(r)) if !r.withdrawn => r,
        Err(teaching::TeachingError::Storage(e)) => return Err(e.into()),
        _ => return Ok(None),
    };
    if let Some(id) = &r.record.assessment_id {
        let Some(a) = study::assessment_by_id(conn, id)? else {
            return Ok(None);
        };
        if a.knowledge_id != r.record.knowledge_id
            || a.knowledge_version != r.record.knowledge_version
            || !study::assessment_readable(conn, &a)?
        {
            return Ok(None);
        }
    }
    Ok(Some(r))
}

fn teaching_records(view: &mut View<'_>) -> Result<(), Error> {
    use teaching::RecordKind::*;
    let mut stmt = view.conn.prepare(
        "SELECT record_id,strftime('%Y-%m-%dT%H:%M:%fZ',created_at)
           FROM teaching_records WHERE ?1 IS NULL OR record_id=?1",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let Some(record) = readable_teaching(view.conn, &id)? else {
            continue;
        };
        let r = record.record;
        let page = match r.kind {
            Observation | Requirement => "08",
            Proposal => "09",
            Delivery => "10",
            TeachBack => "11",
            Feedback | Revision => "12",
        };
        let category = if matches!(r.kind, Requirement | Proposal) {
            "plan"
        } else {
            "teaching"
        };
        let mut item = resource(
            pin("teaching", &id, &record.content_sha256),
            "learning",
            category,
            page,
            &r.purpose,
        );
        item.created_at = row.get(1)?;
        item.updated_at = item.created_at.clone();
        item.status = "recorded".into();
        item.format = "text".into();
        if let Some(id) = &r.parent_id
            && let Some(parent) = readable_teaching(view.conn, id)?
        {
            item.relations
                .push(pin("teaching", id, &parent.content_sha256));
        }
        if let Some(id) = &r.assessment_id
            && let Some(a) = study::assessment_by_id(view.conn, id)?
        {
            item.relations.push(assessment_pin(&a));
        }
        if let Some(id) = &r.course_id
            && let Some(course) = course::read_candidate(view.conn, id)?
        {
            item.relations.push(course_pin(id, &course["manifest"]));
        }
        if record.knowledge_state.is_some() {
            item.relations
                .push(pin("knowledge", &r.knowledge_id, &r.knowledge_version));
        }
        text_preview(view, &mut item, &r.content);
        view.add(item);
    }
    Ok(())
}

fn activities(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT a.activity_id,a.request_sha256,
                strftime('%Y-%m-%dT%H:%M:%fZ',a.created_at),
                strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(MAX(coalesce(t.completed_at,t.created_at)),a.created_at)),
                sum(CASE WHEN t.state='submitted' THEN 1 ELSE 0 END)
           FROM learning_provider_activities a LEFT JOIN learning_provider_attempts t ON t.activity_id=a.activity_id
           WHERE ?1 IS NULL OR a.activity_id=?1 GROUP BY a.activity_id",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let a = match provider_learning::activity(view.conn, &id) {
            Ok(a) => a,
            Err(provider_learning::Error::Storage(e)) => return Err(e.into()),
            Err(_) => continue,
        };
        let material = &a.material;
        let Some(target) = documents::exact(
            view.conn,
            &material.document_id,
            material.version,
            &material.content_sha256,
        )?
        else {
            continue;
        };
        let revision: String = row.get(1)?;
        let label = if a.provider.id == "openmaic" {
            "课堂练习"
        } else {
            "辅导练习"
        };
        let mut item = resource(
            pin("activity", &id, &revision),
            "learning",
            "activity",
            "06",
            label,
        );
        item.format = "practice".into();
        item.created_at = row.get(2)?;
        item.updated_at = row.get(3)?;
        item.relations.push(target);
        // Historical activity is visible to its owner without disclosing answers or
        // granting a new practice attempt. A provider must re-authorize on start.
        item.status = provider_learning::material_status(view.conn, material).into();
        item.summary = format!("已提交 {} 次", row.get::<_, i64>(4)?);
        if view.only.is_some() {
            item.detail = Some(item.summary.clone());
        }
        view.add(item);
    }
    Ok(())
}
