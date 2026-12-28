use super::*;
use serde_json::json;

pub(super) fn load(view: &mut View<'_>) -> Result<(), Error> {
    if view.wants("source") {
        sources(view)?;
    }
    if view.wants("transform") {
        transforms(view)?;
    }
    if view.wants("anchor") {
        anchors(view)?;
    }
    if view.wants("knowledge") {
        knowledge(view)?;
    }
    if view.wants("canvas") {
        canvases(view)?;
    }
    Ok(())
}

fn filename(name: &str) -> &str {
    name.split(['?', '#'])
        .next()
        .unwrap_or_default()
        .rsplit(['/', '\\'])
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("原件")
}

fn sources(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT s.source_id,s.sha256,s.original_name,
                strftime('%Y-%m-%dT%H:%M:%fZ',s.imported_at),
                EXISTS(SELECT 1 FROM source_origins o WHERE o.source_id=s.source_id AND o.origin_kind='url'),
                EXISTS(SELECT 1 FROM transforms t WHERE t.source_id=s.source_id),
                (SELECT j.state FROM jobs j WHERE j.input_ref=s.source_id
                   ORDER BY j.created_at DESC,j.rowid DESC LIMIT 1)
           FROM sources s WHERE (?1 IS NULL OR s.source_id=?1) AND (?2 IS NULL OR s.sha256=?2)",
    )?;
    let mut rows = stmt.query(params![view.id(), view.only.map(|p| &p.revision)])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let hash: String = row.get(1)?;
        let name: String = row.get(2)?;
        let title = filename(&name);
        let ext = title
            .rsplit_once('.')
            .map(|(_, ext)| ext)
            .filter(|ext| {
                !ext.is_empty() && ext.len() <= 16 && ext.bytes().all(|c| c.is_ascii_alphanumeric())
            })
            .unwrap_or("original")
            .to_ascii_lowercase();
        let web: bool = row.get(4)?;
        let category = match ext.as_str() {
            _ if web => "web",
            "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif" | "bmp" | "tiff" | "tif" | "heic" => {
                "image"
            }
            "aac" | "mp3" | "flac" | "wav" | "m4a" | "oga" | "ogg" | "opus" => "audio",
            "mp4" | "webm" | "mov" | "mkv" | "avi" | "m4v" => "video",
            _ => "original",
        };
        let mut item = resource(
            pin("source", &id, &hash),
            "materials",
            category,
            "03",
            title,
        );
        item.source_id = Some(id);
        item.created_at = row.get(3)?;
        item.updated_at = item.created_at.clone();
        item.preview = "original".into();
        let (status, label) = if row.get::<_, bool>(5)? {
            ("converted", "原件已有独立转换结果")
        } else {
            match row.get::<_, Option<String>>(6)?.as_deref() {
                Some("failed" | "rejected") => ("failed", "最近处理未成功，保留原件"),
                Some("running" | "queued") => ("processing", "原件正在处理"),
                _ => ("unparsed", "原件尚无文本转换结果"),
            }
        };
        item.status = status.into();
        item.summary = label.into();
        // The original API owns image and large/binary delivery. Never index CAS bytes.
        if view.only.is_some()
            && matches!(
                ext.as_str(),
                "txt" | "md" | "markdown" | "srt" | "vtt" | "csv" | "tsv"
            )
        {
            match archeaxis_store_sqlite::raw_objects::read_bounded(view.conn, &hash, 1024 * 1024)
                .ok()
                .and_then(|bytes| String::from_utf8(bytes).ok())
            {
                Some(text) if !text.contains('\0') => {
                    item.detail = Some(clipped(&text, 4096));
                    item.preview = "text".into();
                }
                _ => item.detail = Some("此处无法生成有界文本预览，请在原件阅读页核对。".into()),
            }
        }
        item.source_revision = Some(hash);
        item.format = ext;
        view.add(item);
    }
    Ok(())
}

fn transforms(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT t.transform_id,t.source_id,s.sha256,s.original_name,t.text,t.engine,
                strftime('%Y-%m-%dT%H:%M:%fZ',t.created_at),
                (SELECT j.job_id FROM jobs j WHERE j.transform_id=t.transform_id
                    AND j.input_ref=t.source_id AND j.state='succeeded'
                    GROUP BY j.transform_id HAVING count(*)=1)
           FROM transforms t JOIN sources s ON s.source_id=t.source_id
           WHERE ?1 IS NULL OR t.transform_id=?1",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id = row.get::<_, i64>(0)?.to_string();
        let sid: String = row.get(1)?;
        let sha: String = row.get(2)?;
        let title = format!("{} · 转换文本", filename(&row.get::<_, String>(3)?));
        let text: String = row.get(4)?;
        let engine: String = row.get(5)?;
        let revision = digest(&[&sid, &sha, &engine, &text]);
        let mut item = resource(
            pin("transform", &id, &revision),
            "materials",
            "transform",
            "03",
            &title,
        );
        item.created_at = row.get(6)?;
        item.updated_at = item.created_at.clone();
        if let Some(job) = row.get::<_, Option<String>>(7)?
            && !job.is_empty()
            && job.len() <= 256
            && job
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
        {
            item.locator = Some(json!({"job_id":job,"transform_id":row.get::<_, i64>(0)?}));
        }
        item.status = "converted".into();
        item.format = "text".into();
        item.preview = "icon".into();
        attach_source(view.conn, &mut item, &sid, &sha)?;
        text_preview(view, &mut item, &text);
        view.add(item);
    }
    Ok(())
}

/// A saved position is not a claim that the quotation still revalidates.
/// Resolve the original anchor again when entering the reader.
fn safe_locator(raw: &str) -> Option<Value> {
    let v: Value = serde_json::from_str(raw).ok()?;
    let mut result = json!({});
    if v["schema"] == "archeaxis.transform-text-selection/v1" {
        result["schema"] = v["schema"].clone();
    } else if matches!(
        v["type"].as_str()?,
        "time" | "pdf_line" | "ocr_line" | "text" | "epub" | "worker_structure" | "format_location"
    ) {
        result["type"] = v["type"].clone();
    } else {
        return None;
    }
    for key in [
        "start",
        "end",
        "attempt",
        "page",
        "line",
        "line_index",
        "page_index",
        "chapter",
        "paragraph",
        "start_ms",
        "end_ms",
        "cue_index",
        "transform_id",
        "char_start",
        "char_end",
        "selection_start_utf16",
        "selection_end_utf16",
    ] {
        if v[key].is_u64() {
            result[key] = v[key].clone();
        }
    }
    if let Some(kind) = v["kind"].as_str().filter(|s| {
        s.len() <= 40
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    }) {
        result["kind"] = Value::String(kind.into());
    }
    if matches!(v["type"].as_str(), Some("pdf_line" | "ocr_line"))
        && let Some(parts) = v["path"].as_array()
        && parts.len() == (if v["type"] == "pdf_line" { 2 } else { 1 })
        && parts
            .iter()
            .rev()
            .zip(["line-", "page-"])
            .all(|(part, prefix)| {
                part.as_str()
                    .and_then(|s| s.strip_prefix(prefix))
                    .and_then(|s| s.parse::<u64>().ok())
                    .is_some_and(|n| n > 0)
            })
    {
        result["path"] = v["path"].clone();
    }
    if v["type"] == "format_location" {
        if v["kind"] == "odf_table_cell"
            && let Some((sheet, cell)) = v["path"].as_str().and_then(|p| p.split_once('/'))
            && !sheet.is_empty()
            && sheet.len() <= 160
            && !sheet.contains([':', '\\'])
            && !sheet.chars().any(char::is_control)
            && let Some((row, col)) = cell.strip_prefix('r').and_then(|s| s.split_once('c'))
            && [row, col]
                .iter()
                .all(|n| n.parse::<u32>().is_ok_and(|v| v > 0))
        {
            result["path"] = v["path"].clone();
        }
        for key in [
            "sheet",
            "sheet_index",
            "row",
            "column",
            "cell",
            "cell_index",
            "slide",
        ] {
            let value = &v["where"][key];
            if value.is_u64()
                || value
                    .as_str()
                    .is_some_and(|s| s.len() <= 100 && !s.contains(['/', '\\']))
            {
                result["where"][key] = value.clone();
            }
        }
    }
    Some(result)
}

fn anchors(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT a.anchor_id,a.source_id,a.source_revision,a.position,s.original_name,
                strftime('%Y-%m-%dT%H:%M:%fZ',a.created_at)
           FROM anchors a JOIN sources s ON s.source_id=a.source_id AND s.sha256=a.source_revision
           WHERE ?1 IS NULL OR a.anchor_id=?1",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let source: String = row.get(1)?;
        let sha: String = row.get(2)?;
        let position: String = row.get(3)?;
        let title = format!("{} · 引用", filename(&row.get::<_, String>(4)?));
        let key = pin("anchor", &id, &digest(&[&source, &sha, &position]));
        let mut item = resource(key, "materials", "citation", "03", &title);
        item.created_at = row.get(5)?;
        item.updated_at = item.created_at.clone();
        attach_source(view.conn, &mut item, &source, &sha)?;
        item.locator = safe_locator(&position);
        item.format = item
            .locator
            .as_ref()
            .and_then(|v| v["type"].as_str())
            .unwrap_or("anchor")
            .into();
        item.status = "saved".into();
        item.summary = "已固定原件版本，打开原件时核对引用位置".into();
        if view.only.is_some() {
            item.detail = item.locator.as_ref().map(|v| v.to_string());
        }
        view.add(item);
    }
    Ok(())
}

pub(super) fn attach_anchor(
    conn: &Connection,
    item: &mut Resource,
    id: &str,
    expected_position: Option<&str>,
) -> Result<(), Error> {
    if let Some((source, sha, position)) = crate::anchor::get_anchor(conn, id)?
        && expected_position.is_none_or(|h| h == hex::encode(Sha256::digest(position.as_bytes())))
        && attach_source(conn, item, &source, &sha)?
    {
        item.relations
            .push(pin("anchor", id, &digest(&[&source, &sha, &position])));
        let mut location = safe_locator(&position).unwrap_or_else(|| json!({}));
        location["anchor_id"] = json!(id);
        item.locator = Some(location);
    }
    Ok(())
}

fn knowledge(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "WITH reviewed AS (
            SELECT knowledge_id,MAX(created_at) last_review,
              MAX(CASE WHEN action='correction_recorded' AND json_valid(note) THEN
                  json_extract(note,'$.schema')='archeaxis.machine-correction/v1'
                  AND json_extract(note,'$.correction_candidate_id')=knowledge_id ELSE 0 END) corrected
            FROM review_events WHERE ?1 IS NULL OR knowledge_id=?1 GROUP BY knowledge_id
         )
         SELECT k.knowledge_id,k.knowledge_type,k.body,k.status,k.anchor_id,m.source_type,
                strftime('%Y-%m-%dT%H:%M:%fZ',k.created_at),
                strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(r.last_review,k.created_at)),
                coalesce(r.corrected,0),
                EXISTS(SELECT 1 FROM knowledge_supersedes x WHERE x.old_knowledge_id=k.knowledge_id)
           FROM knowledge k
           LEFT JOIN knowledge_v3_metadata m ON m.knowledge_id=k.knowledge_id
           LEFT JOIN reviewed r ON r.knowledge_id=k.knowledge_id
          WHERE ?1 IS NULL OR k.knowledge_id=?1",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let kind: String = row.get(1)?;
        let body: String = row.get(2)?;
        let anchor: Option<String> = row.get(4)?;
        let source_type: Option<String> = row.get(5)?;
        let (library, category, page) = match (kind.as_str(), source_type.as_deref()) {
            _ if row.get::<_, bool>(8)? => ("ai", "correction", "14"),
            ("RESEARCH_RESULT", _) | (_, Some("research_result")) => ("research", "result", "05"),
            ("PERSONAL_EXPERIENCE", _) | (_, Some("personal_experience")) => {
                ("materials", "experience", "02")
            }
            (_, Some("personal_note")) => ("materials", "note", "02"),
            _ => ("materials", "knowledge", "02"),
        };
        let mut item = resource(
            pin("knowledge", &id, &id),
            library,
            category,
            page,
            &line(&body, 80),
        );
        item.status = if row.get::<_, bool>(9)? {
            "superseded".into()
        } else {
            row.get(3)?
        };
        item.created_at = row.get(6)?;
        item.updated_at = row.get(7)?;
        item.format = "text".into();
        if let Some(anchor_id) = &anchor {
            attach_anchor(view.conn, &mut item, anchor_id, None)?;
        }
        if category == "result"
            && let Ok(Some(origin)) =
                crate::knowledge::read_verified_research_origin(view.conn, &id, anchor.as_deref())
            && let Some(key) = documents::exact(
                view.conn,
                &origin.document_id,
                origin.version,
                &origin.content_sha256,
            )?
        {
            item.locator.get_or_insert_with(|| json!({}))["research_origin"] = json!({
                "document_id": origin.document_id, "version": origin.version,
                "content_sha256": origin.content_sha256, "conclusion_id": origin.conclusion_id,
            });
            item.relations.push(key);
        }
        text_preview(view, &mut item, &body);
        view.add(item);
    }
    Ok(())
}

fn canvases(view: &mut View<'_>) -> Result<(), Error> {
    let mut stmt = view.conn.prepare(
        "SELECT c.canvas_id,s.source_id,s.sha256,s.original_name,j.completion_digest,
                strftime('%Y-%m-%dT%H:%M:%fZ',c.created_at),
                (SELECT count(*) FROM canvas_projection_nodes n WHERE n.canvas_id=c.canvas_id),
                (SELECT count(*) FROM canvas_projection_edges e WHERE e.canvas_id=c.canvas_id)
           FROM canvas_projections c JOIN jobs j ON j.job_id=c.source_job_id AND j.state='succeeded'
           JOIN sources s ON s.source_id=j.input_ref
           WHERE j.completion_digest IS NOT NULL AND (?1 IS NULL OR c.canvas_id=?1)",
    )?;
    let mut rows = stmt.query([view.id()])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let source: String = row.get(1)?;
        let sha: String = row.get(2)?;
        let title = format!("{} · 画布", filename(&row.get::<_, String>(3)?));
        let revision: String = row.get(4)?;
        let mut item = resource(
            pin("canvas", &id, &revision),
            "research",
            "canvas",
            "21",
            &title,
        );
        item.created_at = row.get(5)?;
        item.updated_at = item.created_at.clone();
        item.summary = format!(
            "{} 个节点 · {} 条连线",
            row.get::<_, i64>(6)?,
            row.get::<_, i64>(7)?
        );
        item.format = "canvas".into();
        item.status = "converted".into();
        attach_source(view.conn, &mut item, &source, &sha)?;
        if view.only.is_some() {
            let mut counts = view.conn.prepare(
                "SELECT node_type,count(*) FROM canvas_projection_nodes WHERE canvas_id=?1 GROUP BY node_type ORDER BY node_type",
            )?;
            let types = counts
                .query_map([&id], |r| {
                    let kind = match r.get::<_, String>(0)?.as_str() {
                        "text" => "文本",
                        "file" => "文件",
                        "link" => "链接",
                        "group" => "分组",
                        _ => "其他",
                    };
                    Ok(format!("{kind} {}", r.get::<_, i64>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            item.detail = Some(format!("{}\n{}", item.summary, types.join(" · ")));
        }
        view.add(item);
    }
    Ok(())
}
