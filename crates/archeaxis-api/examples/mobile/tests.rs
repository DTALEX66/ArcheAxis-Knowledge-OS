use super::*;
use archeaxis_domain::backup;
use base64::{Engine, engine::general_purpose::STANDARD};

fn packet(target: &Value) -> Value {
    let text = "潮汐🌊e\u{301}\r\n同一行";
    let bytes = format!(
        "1\r\n00:00:01,000 --> 00:00:02,000\r\n{text}\r\n\r\n2\r\n00:00:05,500 --> 00:00:08,000\r\n{text}\r\n"
    );
    json!({"format":"aaoshandoff/1","operation_id":id().unwrap(),"target":target["target"],
        "items":[{"name":"潮汐.srt","kind":"srt","size":bytes.len(),"sha256":hash(bytes.as_bytes()),"content_base64":STANDARD.encode(bytes)}],"progress":null})
}
async fn send(core: &Core, p: &Value) -> Result<Value> {
    core.receive(serde_json::to_vec(p)?).await
}
async fn cmd(core: &Core, args: &[&str]) -> Result<Value> {
    core.run(&args.iter().map(|s| s.to_string()).collect::<Vec<_>>())
        .await
}
async fn close(core: Core) -> Result<()> {
    let store = core.store().clone();
    drop(core);
    store.close().await?;
    Ok(())
}

#[tokio::test]
async fn quarantine_and_retries() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let t = cmd(&core, &["target"]).await?;
    let mut p = packet(&t);
    let op = string(&p, "operation_id")?.to_owned();
    for (k, v) in [
        ("size", json!(0)),
        ("sha256", json!("wrong")),
        ("name", json!("../bad.srt")),
        ("name", json!("D:\\abs.srt")),
        ("exec", json!("open")),
    ] {
        let mut bad = p.clone();
        bad["items"][0][k] = v;
        assert!(send(&core, &bad).await.is_err());
    }
    assert!(inbox::decode(&vec![0; inbox::MAX_WIRE + 1]).is_err());
    assert_eq!(cmd(&core, &["list"]).await?, json!([]));
    let ack = send(&core, &p).await?;
    close(core).await?;
    let core = Core::open(dir.path()).await?;
    assert_eq!(ack, send(&core, &p).await?);
    assert_eq!(ack, core.receive(serde_json::to_vec_pretty(&p)?).await?);
    assert_eq!(ack, cmd(&core, &["receipt", &op]).await?);
    p["items"][0]["name"] = json!("changed.srt");
    assert_eq!(
        send(&core, &p).await.unwrap_err().to_string(),
        "operation_conflict"
    );
    assert_eq!(cmd(&core, &["list"]).await?.as_array().unwrap().len(), 1);
    assert_eq!(core.current().await?["status"], "empty");
    let admission = cmd(&core, &["admit", &op]).await?;
    assert_eq!(admission, cmd(&core, &["admit", &op]).await?);
    assert_eq!(core.current().await?["status"], "no_place");
    cmd(&core, &["revoke"]).await?;
    assert_eq!(
        send(&core, &packet(&t)).await.unwrap_err().to_string(),
        "ticket_revoked"
    );
    assert!(cmd(&core, &["receipt", &op]).await.is_err());
    assert_ne!(t, cmd(&core, &["target"]).await?);
    close(core).await
}

#[tokio::test]
async fn actual_srt_two_versions_candidates_and_restore() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let target = cmd(&core, &["target"]).await?;
    let p = packet(&target);
    let op = string(&p, "operation_id")?;
    send(&core, &p).await?;
    cmd(&core, &["admit", op]).await?;
    cmd(&core, &["parse", op, "0"]).await?;
    let v1 = core.copy(op.into(), 0, 1).await?;
    let first = &v1["pins"][0];
    let second = &v1["pins"][1];
    assert_eq!(second["locator"]["cue_index"], 1);
    assert_eq!(second["locator"]["start_ms"], 5500);
    assert_eq!(second["locator"]["end_ms"], 8000);
    assert_eq!(second["quote"], first["quote"]);
    assert!(string(second, "quote")?.contains("潮汐🌊e\u{301}\n同一行"));
    let snapshot = dir
        .path()
        .join("snapshot.sqlite")
        .to_str()
        .unwrap()
        .to_owned();
    let dst = snapshot.clone();
    core.db(move |c| Ok(backup::backup(c, &dst)?)).await?;
    cmd(&core, &["parse", op, "0"]).await?;
    let v2 = core.copy(op.into(), 0, 2).await?;
    assert_ne!(
        second["locator"]["job_id"],
        v2["pins"][1]["locator"]["job_id"]
    );
    assert_eq!(v1, core.copy(op.into(), 0, 1).await?);
    let desktop = core
        .choose(string(&first["place"], "anchor_id")?.to_owned(), 0)
        .await?;
    let progress = json!({"format":"aaoshandoff/1","operation_id":id()?,"target":target["target"],"items":[],
        "progress":{"pin":second,"note":"再读一遍"}});
    for (key, field, code) in [
        ("place", "source_id", "source_unavailable"),
        ("place", "source_revision", "version_unavailable"),
        ("locator", "result_sha256", "version_unavailable"),
        ("locator", "start_ms", "locator_invalid"),
        ("place", "anchor_id", "locator_invalid"),
    ] {
        let mut wrong = progress.clone();
        wrong["progress"]["pin"][key][field] = json!("missing");
        assert_eq!(send(&core, &wrong).await.unwrap_err().to_string(), code);
    }
    let ack = send(&core, &progress).await?;
    assert_eq!(ack["desktop"], desktop);
    assert_eq!(desktop, core.current().await?);
    let anchor = string(&second["place"], "anchor_id")?.to_owned();
    assert_eq!(
        core.choose(anchor.clone(), 0)
            .await
            .unwrap_err()
            .to_string(),
        "reading_place_conflict"
    );
    let chosen = core.choose(anchor.clone(), 1).await?;
    assert_eq!(chosen["locator"], second["locator"]);
    let stale_selection = core.selection(anchor).await?;
    close(core).await?;
    let core = Core::open(dir.path()).await?;
    assert_eq!(chosen, core.current().await?);
    assert_eq!(ack, send(&core, &progress).await?);
    core.db(move |c| {
        backup::restore_authorized(&snapshot, c)?;
        Ok(())
    })
    .await?;
    let after = cmd(&core, &["target"]).await?;
    assert_ne!(
        target["target"]["restore_epoch"],
        after["target"]["restore_epoch"]
    );
    assert_eq!(
        send(&core, &p).await.unwrap_err().to_string(),
        "restore_epoch_expired"
    );
    assert_eq!(
        send(&core, &progress).await.unwrap_err().to_string(),
        "restore_epoch_expired"
    );
    assert_eq!(
        core.save_selection(stale_selection.0, stale_selection.1, 0)
            .await
            .unwrap_err()
            .to_string(),
        "restore_epoch_expired"
    );
    assert_eq!(core.current().await?["revision"], 0);
    close(core).await
}

#[tokio::test]
async fn parallel_retry_returns_one_durable_receipt() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let target = cmd(&core, &["target"]).await?;
    let p = packet(&target);
    let op = string(&p, "operation_id")?;
    let (a, b) = tokio::join!(send(&core, &p), send(&core, &p));
    let a = a?;
    assert_eq!(a, b?);
    assert_eq!(a, cmd(&core, &["receipt", op]).await?);
    assert_eq!(cmd(&core, &["list"]).await?.as_array().unwrap().len(), 1);
    cmd(&core, &["revoke"]).await?;
    assert_eq!(
        send(&core, &p).await.unwrap_err().to_string(),
        "ticket_revoked"
    );
    assert_eq!(
        cmd(&core, &["receipt", op]).await.unwrap_err().to_string(),
        "ticket_revoked"
    );
    close(core).await
}

#[tokio::test]
async fn missing_object_result_and_anchor_are_distinct() -> Result<()> {
    // All disruptions are confined to a fresh temporary workspace.
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let p = packet(&cmd(&core, &["target"]).await?);
    let op = string(&p, "operation_id")?;
    send(&core, &p).await?;
    cmd(&core, &["admit", op]).await?;
    cmd(&core, &["parse", op, "0"]).await?;
    let v1 = core.copy(op.into(), 0, 1).await?;
    cmd(&core, &["parse", op, "0"]).await?;
    let v2 = core.copy(op.into(), 0, 2).await?;
    let first = &v1["pins"][0];
    let second = &v2["pins"][1];
    let job = string(&first["locator"], "job_id")?.to_string();
    let anchor = string(&second["place"], "anchor_id")?.to_string();
    let root = core
        .db(move |c| {
            assert_eq!(
                c.execute(
                    "DELETE FROM job_outputs WHERE job_id=?1 AND kind='loss_report'",
                    [job]
                )?,
                1
            );
            assert_eq!(
                c.execute("DELETE FROM anchors WHERE anchor_id=?1", [anchor])?,
                1
            );
            Ok(archeaxis_store_sqlite::raw_objects::root(c)?)
        })
        .await?;
    assert_eq!(
        core.verify(first).await.unwrap_err().to_string(),
        "version_unavailable"
    );
    assert_eq!(
        core.verify(second).await.unwrap_err().to_string(),
        "locator_invalid"
    );
    let good = &v2["pins"][0];
    core.verify(good).await?;
    let path = root.join(string(&good["place"], "source_revision")?);
    assert!(path.canonicalize()?.starts_with(dir.path().canonicalize()?));
    std::fs::rename(path, dir.path().join("held-original"))?;
    assert_eq!(
        core.verify(good).await.unwrap_err().to_string(),
        "source_unavailable"
    );
    close(core).await
}

#[tokio::test]
async fn no_receipt_on_failed_cas_publish() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let p = packet(&cmd(&core, &["target"]).await?);
    let root = core
        .db(|c| Ok(archeaxis_store_sqlite::raw_objects::root(c)?))
        .await?;
    std::fs::create_dir_all(root.join(string(&p["items"][0], "sha256")?))?;
    assert!(send(&core, &p).await.is_err());
    assert_eq!(cmd(&core, &["list"]).await?, json!([]));
    assert_eq!(core.current().await?["status"], "empty");
    close(core).await
}

#[tokio::test]
async fn fixed_copy_window_beyond_first_sixty_four_positions() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let mut p = packet(&cmd(&core, &["target"]).await?);
    let mut bytes = String::new();
    for i in 0..66 {
        use std::fmt::Write as _;
        write!(
            &mut bytes,
            "{}\r\n00:{:02}:{:02},000 --> 00:{:02}:{:02},500\r\n潮汐🌊e\u{301}\r\n\r\n",
            i + 1,
            i / 60,
            i % 60,
            i / 60,
            i % 60,
        )?;
    }
    p["items"][0]["sha256"] = json!(hash(bytes.as_bytes()));
    p["items"][0]["size"] = json!(bytes.len());
    p["items"][0]["content_base64"] = json!(STANDARD.encode(bytes));
    let op = string(&p, "operation_id")?;
    send(&core, &p).await?;
    cmd(&core, &["admit", op]).await?;
    cmd(&core, &["parse", op, "0"]).await?;
    let first = core.copy(op.into(), 0, 1).await?;
    assert_eq!(first["format"], "aaos.copy/1");
    assert_eq!(first["total"], 66);
    assert_eq!(first["pins"].as_array().unwrap().len(), 64);
    let digest = string(&first["pins"][0]["locator"], "result_sha256")?;
    let page = cmd(&core, &["copy-window", op, "0", "1", "64", digest]).await?;
    assert_eq!(page["format"], "aaos.copy-window/1");
    assert_eq!(page["start_ordinal"], 64);
    assert!(page["next_ordinal"].is_null());
    assert_eq!(page["pins"].as_array().unwrap().len(), 2);
    assert_eq!(page["pins"][0]["locator"]["cue_index"], 64);
    assert_eq!(page["pins"][0]["locator"]["start_ms"], 64000);
    assert_eq!(page["pins"][0]["quote"], first["pins"][0]["quote"]);
    assert_eq!(
        cmd(&core, &["copy-window", op, "0", "1", "66", digest])
            .await
            .unwrap_err()
            .to_string(),
        "locator_invalid"
    );
    assert_eq!(
        cmd(
            &core,
            &["copy-window", op, "0", "1", "64", "another-result"]
        )
        .await
        .unwrap_err()
        .to_string(),
        "version_unavailable"
    );
    cmd(&core, &["parse", op, "0"]).await?;
    assert_eq!(
        page,
        cmd(&core, &["copy-window", op, "0", "1", "64", digest]).await?
    );
    close(core).await
}

#[tokio::test]
async fn reconcile_acknowledged_material_after_two_restore_points() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let core = Core::open(dir.path()).await?;
    let target = cmd(&core, &["target"]).await?;
    let p = packet(&target);
    let op = string(&p, "operation_id")?;
    let workspace = string(&target["target"], "workspace_id")?;
    let before = dir
        .path()
        .join("before.sqlite")
        .to_string_lossy()
        .into_owned();
    let after = dir
        .path()
        .join("after.sqlite")
        .to_string_lossy()
        .into_owned();
    let path = before.clone();
    core.db(move |c| Ok(backup::backup(c, &path)?)).await?;
    let ack = send(&core, &p).await?;
    let digest = string(&ack, "request_sha256")?;
    let path = after.clone();
    core.db(move |c| Ok(backup::backup(c, &path)?)).await?;

    // S0 predates receipt. No current destination is manufactured by reading.
    core.db(move |c| Ok(backup::restore_authorized(&before, c)?))
        .await?;
    assert_eq!(
        cmd(&core, &["reconcile", op, workspace, digest])
            .await
            .unwrap_err()
            .to_string(),
        "no_active_ticket"
    );
    let target0 = cmd(&core, &["target"]).await?;
    let absent = cmd(&core, &["reconcile", op, workspace, digest]).await?;
    assert_eq!(
        absent,
        json!({"format":"aaos.reconciliation/1","target":target0["target"],"operation_id":op,
            "request_sha256":digest,"state":"absent","receipt":null})
    );
    assert_eq!(cmd(&core, &["list"]).await?, json!([]));

    // S1 retains the operation. Current readback keeps the immutable prior ACK.
    core.db(move |c| Ok(backup::restore_authorized(&after, c)?))
        .await?;
    let target1 = cmd(&core, &["target"]).await?;
    let present = cmd(&core, &["reconcile", op, workspace, digest]).await?;
    assert_eq!(
        present,
        json!({"format":"aaos.reconciliation/1","target":target1["target"],"operation_id":op,
            "request_sha256":digest,"state":"present","receipt":ack})
    );
    assert_eq!(
        cmd(&core, &["reconcile", op, "different-workspace", digest])
            .await
            .unwrap_err()
            .to_string(),
        "workspace_mismatch"
    );
    let wrong_digest = "0".repeat(64);
    assert_eq!(
        cmd(&core, &["reconcile", op, workspace, &wrong_digest])
            .await
            .unwrap_err()
            .to_string(),
        "operation_conflict"
    );
    assert!(cmd(&core, &["receipt", op]).await.is_err());
    assert_eq!(cmd(&core, &["list"]).await?.as_array().unwrap().len(), 1);
    assert_eq!(core.current().await?["revision"], 0);
    cmd(&core, &["revoke"]).await?;
    assert_eq!(
        cmd(&core, &["reconcile", op, workspace, digest])
            .await
            .unwrap_err()
            .to_string(),
        "no_active_ticket"
    );
    close(core).await
}
