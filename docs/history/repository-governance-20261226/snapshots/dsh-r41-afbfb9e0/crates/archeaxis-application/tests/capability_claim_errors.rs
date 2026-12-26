//! B01 R2: the claim transaction distinguishes a recorded capability disable from a capability
//! settings read failure, and neither leaves an attempt behind. Real SQLite only.

use archeaxis_application::{attempts, bootstrap, jobs};
use archeaxis_domain::source::{self, ImportOutcome};

fn setup() -> (tempfile::TempDir, rusqlite::Connection) {
    let dir = tempfile::tempdir().unwrap();
    let (mut conn, _) = bootstrap(dir.path().join("claim.sqlite").to_str().unwrap()).unwrap();
    let sid =
        match source::import_source(&mut conn, b"claim error fixture", "test.txt", None).unwrap() {
            ImportOutcome::Imported { source_id, .. } => source_id,
            _ => unreachable!(),
        };
    jobs::enqueue(&mut conn, "j", "text", &sid).unwrap();
    (dir, conn)
}

#[test]
fn claim_distinguishes_capability_disabled_from_settings_unavailable() {
    let (_dir, mut conn) = setup();
    archeaxis_store_sqlite::capability_settings::set_enabled(&conn, "text.extract", false).unwrap();
    let disabled = attempts::claim(&mut conn, "j", "r1", 5000).unwrap_err();
    assert!(
        matches!(
            &disabled,
            jobs::JobError::CapabilityDisabled { capability, job }
                if capability == "text.extract" && job == "j"
        ),
        "unexpected error: {disabled:?}"
    );
    assert_eq!(
        conn.query_row("SELECT count(*) FROM job_attempts", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );

    // Simulate a settings read that succeeded once (the old pre-check) and then failed before the
    // claim transaction read it.
    assert!(
        !archeaxis_store_sqlite::capability_settings::is_enabled(&conn, "text.extract").unwrap()
    );
    archeaxis_store_sqlite::capability_settings::set_enabled(&conn, "text.extract", true).unwrap();
    assert!(
        archeaxis_store_sqlite::capability_settings::is_enabled(&conn, "text.extract").unwrap()
    );
    conn.execute(
        "ALTER TABLE capability_settings RENAME TO capability_settings_unavailable",
        [],
    )
    .unwrap();
    let unavailable = attempts::claim(&mut conn, "j", "r2", 5000).unwrap_err();
    assert!(
        matches!(
            &unavailable,
            jobs::JobError::CapabilitySettingsUnavailable { capability, job }
                if capability == "text.extract" && job == "j"
        ),
        "unexpected error: {unavailable:?}"
    );
    assert_eq!(
        conn.query_row("SELECT count(*) FROM job_attempts", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0,
        "a settings read failure must not leave an attempt"
    );
    assert_eq!(
        jobs::job_state(&conn, "j").unwrap().as_deref(),
        Some("queued")
    );
    // The table can be restored; a later claim with the capability enabled then succeeds.
    conn.execute(
        "ALTER TABLE capability_settings_unavailable RENAME TO capability_settings",
        [],
    )
    .unwrap();
    let claimed = attempts::claim(&mut conn, "j", "r3", 5000).unwrap();
    assert_eq!(claimed.request_id, "r3");
}
