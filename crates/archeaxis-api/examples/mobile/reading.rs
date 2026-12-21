use super::*;
use archeaxis_application::{executor::Cancellation, jobs};
use rusqlite::{OptionalExtension, params};

// A new parse gets a distinct job. The existing Core intentionally rejects
// superseded attempts within one job. Never relabel an old attempt as current.
impl Core {
    pub async fn parse(&self, op: String, item: usize) -> Result<Value> {
        let (job, version) = self
            .db(move |c| {
                let tx = c.transaction()?;
                inbox::packet(&tx, &op)?;
                let admission = inbox::admission(&tx, &op)?.ok_or("not_admitted")?;
                let s = &admission["sources"][item];
                let kind = match string(s, "kind")? {
                    "pdf" => "pdf",
                    "srt" => "subtitles",
                    _ => return Err("original_only".into()),
                };
                let version: i64 = tx.query_row(
                    "SELECT coalesce(max(version),0)+1 FROM mobile_jobs WHERE op=?1 AND item=?2",
                    params![op, item as i64],
                    |r| r.get(0),
                )?;
                let job = format!("mobile-{}", id()?);
                jobs::enqueue_tx(&tx, &job, kind, string(s, "source_id")?)
                    .map_err(|_| "enqueue_failed")?;
                tx.execute(
                    "INSERT INTO mobile_jobs VALUES(?1,?2,?3,?4)",
                    params![op, item as i64, version, job],
                )?;
                tx.commit()?;
                Ok((job, version))
            })
            .await?;
        self.executor
            .execute(
                &job,
                &format!("req-{}", id()?),
                60_000,
                &Cancellation::new(),
            )
            .await
            .map_err(|e| format!("worker_failed V{version}: {e}"))?;
        Ok(json!({"job_id":job,"version":version,"state":"parsed"}))
    }

    pub async fn copy(&self, op: String, item: usize, version: i64) -> Result<Value> {
        self.copy_positions(op, item, version, 0, None).await
    }

    pub async fn copy_window(
        &self,
        op: String,
        item: usize,
        version: i64,
        start: usize,
        result_sha256: String,
    ) -> Result<Value> {
        self.copy_positions(op, item, version, start, Some(result_sha256))
            .await
    }

    async fn copy_positions(
        &self,
        op: String,
        item: usize,
        version: i64,
        start: usize,
        result_sha256: Option<String>,
    ) -> Result<Value> {
        let (admission, scope, job, positions) = self
            .db(move |c| {
                let p = inbox::packet(c, &op)?;
                let admission = inbox::admission(c, &op)?.ok_or("not_admitted")?;
                let s = &admission["sources"][item];
                raw_objects::read_bounded(c, string(s, "source_revision")?, 8 * 1024 * 1024)
                    .map_err(|_| "source_unavailable")?;
                let job: String = c
                    .query_row(
                        "SELECT job FROM mobile_jobs WHERE op=?1 AND item=?2 AND version=?3",
                        params![op, item as i64, version],
                        |r| r.get(0),
                    )
                    .optional()?
                    .ok_or("version_unavailable")?;
                let positions = positions(c, &job, string(s, "kind")? == "pdf")?;
                Ok((admission, p.target, job, positions))
            })
            .await?;
        let s = &admission["sources"][item];
        let source = string(s, "source_id")?;
        let mut pins = Vec::new();
        let count = positions.len();
        if let Some(expected) = &result_sha256 {
            check(
                positions.first().is_some_and(|(locator, _)| {
                    locator["result_sha256"].as_str() == Some(expected.as_str())
                }),
                "version_unavailable",
            )?;
            check(start < count, "locator_invalid")?;
        }
        for (ordinal, (mut locator, quote)) in
            positions.into_iter().enumerate().skip(start).take(64)
        {
            let j = job.clone();
            let stored = self
                .db(move |c| {
                    Ok(c.query_row(
                        "SELECT data FROM mobile_pins WHERE job=?1 AND ordinal=?2",
                        params![j, ordinal as i64],
                        |r| r.get::<_, String>(0),
                    )
                    .optional()?)
                })
                .await?;
            if let Some(raw) = stored {
                let pin: Value = serde_json::from_str(&raw)?;
                self.verify(&pin).await?;
                pins.push(pin);
                continue;
            }
            let checksum = hash(quote.as_bytes());
            let record=self.request("POST",&format!("/api/v1/sources/{source}/anchors"),
                json!({"revision":s["source_revision"],"position":locator.to_string(),"checksum":checksum})).await?;
            locator["checksum"] = json!(checksum);
            let anchor = string(&record, "anchor_id")?.to_owned();
            let pin = json!({"version":version,"place":{"kind":"source","source_id":source,"source_revision":s["source_revision"],"anchor_id":anchor},
                "locator":locator,"quote":quote});
            let (data, t, j) = (pin.to_string(), scope.ticket.clone(), job.clone());
            self.db(move |c| {
                c.execute(
                    "INSERT INTO mobile_pins VALUES(?1,?2,?3,?4,?5)",
                    params![anchor, t, j, ordinal as i64, data],
                )?;
                Ok(())
            })
            .await?;
            pins.push(pin);
        }
        check(!pins.is_empty(), "needs_desktop_processing")?;
        self.db(move |c| inbox::guard(c, &scope)).await?;
        let end = start + pins.len();
        let mut copy =
            json!({"format":"aaos.copy/1","admission":admission,"item":item,"version":version,"pins":pins,"total":count});
        if result_sha256.is_some() {
            // Separate wire format: an older client cannot import the window
            // while assuming it starts at the first exported position.
            copy["format"] = json!("aaos.copy-window/1");
            copy["start_ordinal"] = json!(start);
            copy["next_ordinal"] = json!((end < count).then_some(end));
        }
        Ok(copy)
    }

    pub async fn verify(&self, pin: &Value) -> Result<()> {
        let p = pin.clone();
        let (source,anchor)=self.db(move |c|{
            let place=&p["place"];
            let anchor=string(place,"anchor_id")?;
            let data:String=c.query_row("SELECT data FROM mobile_pins JOIN mobile_target USING(ticket) WHERE anchor=?1",[anchor],|r|r.get(0)).optional()?.ok_or("locator_invalid")?;
            let known:Value=serde_json::from_str(&data)?;
            check(place["source_id"]==known["place"]["source_id"],"source_unavailable")?;
            check(place["source_revision"]==known["place"]["source_revision"] && p["version"]==known["version"]
                && ["job_id","attempt","result_sha256"].iter().all(|k|p["locator"][k]==known["locator"][k]),"version_unavailable")?;
            check(p==known,"locator_invalid")?;
            let sha=string(place,"source_revision")?;
            raw_objects::read_bounded(c,sha,8*1024*1024).map_err(|_|"source_unavailable")?;
            let l=&p["locator"];
            let kind=if l["type"]=="pdf_line"{"document_structure"}else{"loss_report"};
            let output:Option<String>=c.query_row("SELECT content FROM job_outputs WHERE job_id=?1 AND attempt=?2 AND kind=?3",
                params![string(l,"job_id")?,l["attempt"].as_i64(),kind],|r|r.get(0)).optional()?;
            check(output.is_some_and(|s|hash(s.as_bytes())==l["result_sha256"]),"version_unavailable")?;
            Ok((string(place,"source_id")?.to_owned(),anchor.to_owned()))
        }).await?;
        let resolution = self
            .request(
                "GET",
                &format!("/api/v1/sources/{source}/anchors/{anchor}/resolve"),
                Value::Null,
            )
            .await?;
        check(resolution["status"] == "CURRENT", "locator_invalid")?;
        let mut position: Value = serde_json::from_str(string(&resolution, "position")?)?;
        check(position["location_status"] == "located", "locator_invalid")?;
        position
            .as_object_mut()
            .ok_or("locator_invalid")?
            .remove("location_status");
        check(position == pin["locator"], "locator_invalid")
    }
    pub async fn choose(&self, anchor: String, expected: i64) -> Result<Value> {
        let (pin, scope) = self.selection(anchor).await?;
        self.save_selection(pin, scope, expected).await
    }

    pub async fn selection(&self, anchor: String) -> Result<(Value, inbox::Target)> {
        self.db(move |c| {
            let tx = c.transaction()?;
            let (op, data): (String, String) = tx
                .query_row(
                    "SELECT op,data FROM mobile_pins JOIN mobile_jobs USING(job) WHERE anchor=?1",
                    [anchor],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?
                .ok_or("locator_invalid")?;
            let packet = inbox::packet(&tx, &op)?;
            Ok((serde_json::from_str(&data)?, packet.target))
        })
        .await
    }

    pub async fn save_selection(
        &self,
        pin: Value,
        scope: inbox::Target,
        expected: i64,
    ) -> Result<Value> {
        // Do not replace the selected epoch with a subsequent GET's current
        // epoch. The production ReadingPlace transaction compares the selected
        // scope and CAS revision in the same transaction as the write.
        let selected_scope = scope.clone();
        self.db(move |c| inbox::guard(c, &selected_scope)).await?;
        self.verify(&pin).await?;
        self.request(
            "PUT",
            "/api/v1/reading-place",
            json!({"workspace_id":scope.workspace_id,"restore_epoch":scope.restore_epoch,
            "expected_revision":expected,"place":pin["place"]}),
        )
        .await
    }
}

// Use the persisted projection and exact UTF-8 checksum. char_start/end count
// Unicode scalar values in worker text, not JS code units or original bytes.
fn positions(c: &Connection, job: &str, pdf: bool) -> Result<Vec<(Value, String)>> {
    let kind = if pdf {
        "document_structure"
    } else {
        "loss_report"
    };
    let (attempt,raw,text):(i64,String,String)=c.query_row(
        "SELECT d.attempt,d.content,t.content FROM job_outputs d JOIN job_outputs t USING(job_id,attempt)
        JOIN job_attempts a USING(job_id,attempt)
        WHERE d.job_id=?1 AND d.kind=?2 AND t.kind='text' AND a.state='succeeded'
        AND length(CAST(d.content AS BLOB))<=2097152 AND length(CAST(t.content AS BLOB))<=2097152
        ORDER BY d.attempt DESC LIMIT 1",params![job,kind],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?.ok_or("version_unavailable")?;
    let data: Value = serde_json::from_str(&raw)?;
    let entries = if pdf {
        &data
    } else {
        &data["params"]["worker_structure"]
    };
    let chars: Vec<_> = text.chars().collect();
    let result = hash(raw.as_bytes());
    let mut out = vec![];
    for (index, row) in entries
        .as_array()
        .ok_or("locator_invalid")?
        .iter()
        .enumerate()
    {
        if pdf && row["kind"] != "line" {
            continue;
        }
        let n = |k: &str| row[k].as_u64().ok_or("locator_invalid");
        let (start, end) = (n("char_start")?, n("char_end")?);
        let quote: String = chars
            .get(start as usize..end as usize)
            .ok_or("locator_invalid")?
            .iter()
            .collect();
        if quote.trim().is_empty() {
            continue;
        }
        check(quote.len() <= 4096, "line_too_large")?;
        let mut l = if pdf {
            json!({"type":"pdf_line","kind":"line","path":row["path"],"char_start":start,"char_end":end})
        } else {
            let time = n("offset_ms")?;
            json!({"type":"time","cue_index":index,"start_ms":time,"end_ms":time.checked_add(n("duration_ms")?).ok_or("locator_invalid")?})
        };
        l["job_id"] = json!(job);
        l["attempt"] = json!(attempt);
        l["result_sha256"] = json!(result);
        out.push((l, quote));
    }
    Ok(out)
}
