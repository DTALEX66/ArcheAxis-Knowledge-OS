//! Scope and hashes match the canonical experiment reader. Never initialize a
//! workspace ID, create the optional experiment tables or run an experiment here.
use super::*;

pub(super) fn load(view: &mut View<'_>) -> Result<(), Error> {
    if !view.wants("experiment") {
        return Ok(());
    }
    let exists: bool = view.conn.query_row(
        "SELECT count(*)=2 FROM sqlite_master WHERE type='table' AND
            name IN ('research_experiments','research_experiment_results')",
        [],
        |r| r.get(0),
    )?;
    if !exists {
        return Ok(());
    }
    let Some(owner) = crate::ui_state::existing_workspace_id(view.conn)
        .map_err(|_| Error::Invalid("experiment workspace identity unavailable"))?
    else {
        return Ok(());
    };
    let epoch = crate::ui_state::machine_execution_epoch(view.conn)
        .map_err(|_| Error::Invalid("experiment restore scope unavailable"))?;
    let requested = match view.only {
        Some(p) => match p.revision.split_once(':') {
            Some(("definition", _)) => Some(0),
            Some((version, _)) => match version.parse::<i64>() {
                Ok(v) if v > 0 => Some(v),
                _ => return Ok(()),
            },
            None => return Ok(()),
        },
        None => None,
    };
    let mut stmt = view.conn.prepare(
        "SELECT e.experiment_id,e.definition_json,e.definition_sha256,r.version,
                r.definition_sha256,r.output_json,r.output_sha256,
                strftime('%Y-%m-%dT%H:%M:%fZ',e.created_at),
                strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(r.created_at,e.created_at))
           FROM research_experiments e LEFT JOIN research_experiment_results r
             ON r.experiment_id=e.experiment_id AND r.version=coalesce(?4,
                 (SELECT max(version) FROM research_experiment_results x WHERE x.experiment_id=e.experiment_id))
          WHERE e.workspace_id=?1 AND e.restore_epoch=?2 AND (?3 IS NULL OR e.experiment_id=?3)",
    )?;
    let mut rows = stmt.query(params![owner, epoch, view.id(), requested])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let raw: String = row.get(1)?;
        let hash: String = row.get(2)?;
        if hex::encode(Sha256::digest(raw.as_bytes())) != hash {
            continue;
        }
        let Ok(def) = serde_json::from_str::<crate::experiment::Definition>(&raw) else {
            continue;
        };
        if def.experiment_id != id {
            continue;
        }
        let version: Option<i64> = row.get(3)?;
        let (revision, summary) = if let Some(v) = version {
            let parent: String = row.get(4)?;
            let output: String = row.get(5)?;
            let result_hash: String = row.get(6)?;
            if parent != hash || hex::encode(Sha256::digest(output.as_bytes())) != result_hash {
                continue;
            }
            let Ok(result) = serde_json::from_str::<Value>(&output) else {
                continue;
            };
            let Some(steps) = result["step_count"].as_u64() else {
                continue;
            };
            (
                format!("{v}:{result_hash}"),
                format!(
                    "第 {v} 版结果 · {steps} 步 · {} 个检查点",
                    result["checkpoints"].as_array().map_or(0, Vec::len)
                ),
            )
        } else {
            (format!("definition:{hash}"), "已保存实验定义".into())
        };
        let mut item = resource(
            pin("experiment", &id, &revision),
            "research",
            "experiment",
            "05",
            &def.title,
        );
        item.created_at = row.get(7)?;
        item.updated_at = row.get(8)?;
        item.version = version;
        item.format = "experiment".into();
        item.status = if version.is_some() {
            "recorded"
        } else {
            "saved"
        }
        .into();
        item.summary = summary;
        if view.only.is_some() {
            item.detail = Some(clipped(&format!("{}\n{}", item.summary, def.note), 4096));
        }
        item.search_text = def.note;
        view.add(item);
    }
    Ok(())
}
