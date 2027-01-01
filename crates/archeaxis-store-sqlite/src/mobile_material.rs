//! Opt-in local file inbox. The snapshot backup copies and compares both tables.
//! Like the local experiment ledger, this extension is installed on first use.
//! A portable JSONL export must not pass on transfer identities or pending files.
use rusqlite::{Connection, OptionalExtension, Transaction};

const TABLES: [(&str, &str); 2] = [
    (
        "p0_material_channel_v1",
        "CREATE TABLE p0_material_channel_v1 (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1),
        generation TEXT NOT NULL CHECK(length(generation)=32),
        epoch TEXT NOT NULL,
        ticket TEXT CHECK(ticket IS NULL OR length(ticket)=32),
        retired TEXT CHECK(retired IS NULL OR length(retired)=32),
        CHECK((ticket IS NULL) <> (retired IS NULL))
    )",
    ),
    (
        "p0_material_inbox_v1",
        "CREATE TABLE p0_material_inbox_v1 (
        seq INTEGER PRIMARY KEY,
        op TEXT NOT NULL UNIQUE CHECK(length(op)=32),
        generation TEXT NOT NULL CHECK(length(generation)=32),
        receipt TEXT NOT NULL UNIQUE CHECK(length(receipt)=32),
        received_at TEXT NOT NULL,
        digest TEXT NOT NULL CHECK(length(digest)=64),
        wire_sha TEXT NOT NULL CHECK(length(wire_sha)=64),
        wire BLOB NOT NULL CHECK(typeof(wire)='blob' AND length(wire) BETWEEN 1 AND 12582912),
        admitted TEXT
    )",
    ),
];

/// Missing is valid. A partial installation, a foreign shape, and triggers or
/// views pretending to be a journal are not usable or repairable by a read.
pub fn installed(conn: &Connection) -> rusqlite::Result<bool> {
    let mut count = 0;
    for (name, ddl) in TABLES {
        let found: Option<String> = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE name=?1 COLLATE NOCASE",
                [name],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(sql) = found {
            if sql != ddl || conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE tbl_name=?1 AND type='trigger')",
                [name], |r| r.get::<_, bool>(0),
            )? {
                return Err(rusqlite::Error::InvalidQuery);
            }
            count += 1;
        }
    }
    match count {
        0 => Ok(false),
        2 => Ok(true),
        _ => Err(rusqlite::Error::InvalidQuery),
    }
}

/// Called only when a human explicitly requests a file exchange target.
pub fn enable(tx: &Transaction<'_>) -> rusqlite::Result<()> {
    if !installed(tx)? {
        for (_, ddl) in TABLES {
            tx.execute_batch(ddl)?;
        }
    }
    Ok(())
}
