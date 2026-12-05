//! R08: text produced by the conversion routes is retrievable, attributed to its
//! original file and to the engine that produced it - without turning extracted
//! text into knowledge.

use archeaxis_domain::search;
use archeaxis_domain::source::{self, ImportOutcome};
use archeaxis_store_sqlite::init_workspace;

fn workspace() -> (tempfile::TempDir, rusqlite::Connection) {
    let dir = tempfile::tempdir().unwrap();
    let conn = init_workspace(dir.path().join("s.sqlite").to_str().unwrap()).unwrap();
    (dir, conn)
}

#[test]
fn extracted_text_is_retrievable_with_source_and_engine_attribution() {
    let (_dir, mut conn) = workspace();
    let source_id =
        match source::import_source(&mut conn, b"%PDF-1.4 payload", "report.pdf", None).unwrap() {
            ImportOutcome::Imported { source_id, .. } => source_id,
            ImportOutcome::Duplicate { source_id, .. } => source_id,
        };
    source::record_transform(
        &mut conn,
        &source_id,
        "pymupdf-native-pdf",
        "the extracted radius is 6371 km",
        Some("no transform applied"),
    )
    .unwrap();

    let hits = search::search_transforms(&conn, "6371", 10).unwrap();
    assert_eq!(hits.len(), 1, "extracted text must be findable: {hits:?}");
    let (transform_id, hit_source, engine, head) = &hits[0];
    assert!(*transform_id > 0);
    assert_eq!(
        hit_source, &source_id,
        "the hit must name its original file"
    );
    assert_eq!(
        engine, "pymupdf-native-pdf",
        "the hit must name the engine that produced it"
    );
    assert!(head.contains("6371"), "{head}");

    // A term that is not in any extracted text returns nothing, and searching the
    // knowledge index must not start reporting extracted text as knowledge.
    assert!(
        search::search_transforms(&conn, "absentterm", 10)
            .unwrap()
            .is_empty()
    );
    assert!(search::search(&conn, "6371", 10).unwrap().is_empty());
}

#[test]
fn chinese_extracted_text_backfills_and_tracks_writes_with_original_identity() {
    let (_dir, mut conn) = workspace();
    let source_id =
        match source::import_source(&mut conn, b"%PDF-1.4 scanned pages", "scans.pdf", None)
            .unwrap()
        {
            ImportOutcome::Imported { source_id, .. } => source_id,
            _ => unreachable!(),
        };

    // Simulate a workspace that already has the older lexical index.
    search::ensure_transform_fts(&conn).unwrap();
    let engine = "tesseract";
    let text = "OCR 重复扫描页独立识别";
    let early = source::record_transform(&mut conn, &source_id, engine, text, None).unwrap();
    let ids = |conn: &rusqlite::Connection, query: &str, limit| {
        search::search_transforms(conn, query, limit)
            .unwrap()
            .into_iter()
            .map(|row| row.0)
            .collect::<Vec<_>>()
    };
    assert_eq!(ids(&conn, "OCR", 10), [early]);
    for query in ["扫描页", "描页", "扫", "重复扫描页独立识别"] {
        assert_eq!(
            search::search_transforms(&conn, query, 10).unwrap(),
            [(early, source_id.clone(), engine.to_owned(), text.to_owned())],
            "{query}"
        );
    }

    let later =
        source::record_transform(&mut conn, &source_id, engine, "扫描页 canonical", None).unwrap();
    assert_eq!(ids(&conn, "扫描页", 10), [later, early]);
    assert_eq!(ids(&conn, "扫描页 OCR", 1), [early]);
    assert_eq!(ids(&conn, "OCR 扫描页", 1), [early]);
    assert!(ids(&conn, r#"不存在:"段落"#, 10).is_empty());

    let moved = later + 100;
    conn.execute(
        "UPDATE transforms SET transform_id=?1,text='current 第二页空白' WHERE transform_id=?2",
        [moved, later],
    )
    .unwrap();
    assert_eq!(ids(&conn, "扫描页", 10), [early]);
    assert_eq!(ids(&conn, "页空白", 10), [moved]);
    assert!(ids(&conn, "canonical", 10).is_empty());
    assert_eq!(ids(&conn, "current", 10), [moved]);
    search::reindex_transforms(&conn).unwrap();
    assert_eq!(ids(&conn, "页空白", 10), [moved]);
    conn.execute("DELETE FROM transforms WHERE transform_id=?1", [moved])
        .unwrap();
    assert!(ids(&conn, "页空白", 10).is_empty());
    assert!(ids(&conn, "current", 10).is_empty());
    assert!(search::search(&conn, "扫描页", 10).unwrap().is_empty());
}
