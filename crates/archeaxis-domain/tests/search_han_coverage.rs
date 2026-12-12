use archeaxis_domain::search;
use rusqlite::{Connection, params};

fn workspace() -> Connection {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE knowledge(knowledge_id TEXT UNIQUE, body TEXT, status TEXT);
         CREATE TABLE knowledge_supersedes(old_knowledge_id TEXT PRIMARY KEY);",
    )
    .unwrap();
    conn
}

fn add(conn: &Connection, id: &str, body: &str, status: &str) {
    conn.execute(
        "INSERT INTO knowledge VALUES(?1,?2,?3)",
        params![id, body, status],
    )
    .unwrap();
}

fn ids(conn: &Connection, query: &str, limit: i64, current: bool) -> Vec<String> {
    search::search_with_currentness(conn, query, limit, current)
        .unwrap()
        .into_iter()
        .map(|r| r.0)
        .collect()
}

#[test]
fn chinese_substrings_are_indexed_across_initial_rows_changes_and_explicit_rebuild() {
    let db = workspace();
    add(&db, "x8", "复用前记录所引来源及资料的检索日期", "candidate");
    for query in ["复用前记录所引来源", "所引来源", "检索", "期"] {
        assert_eq!(ids(&db, query, 20, true), ["x8"]);
    }
    add(&db, "later", "归档流程", "candidate");
    assert_eq!(ids(&db, "档流", 20, true), ["later"]);
    db.execute(
        "UPDATE knowledge SET body='正文末尾' WHERE knowledge_id='later'",
        [],
    )
    .unwrap();
    assert!(ids(&db, "档流", 20, true).is_empty());
    assert_eq!(ids(&db, "末尾", 20, true), ["later"]);
    search::reindex(&db).unwrap();
    assert_eq!(ids(&db, "末尾", 20, true), ["later"]);
    db.execute("DELETE FROM knowledge WHERE knowledge_id='later'", [])
        .unwrap();
    assert!(ids(&db, "末尾", 20, true).is_empty());
    for input in ["无匹配", "x:\"不存在", "不存在_%", "\"", "AND OR NOT"] {
        assert!(ids(&db, input, 20, false).is_empty());
    }
}

#[test]
fn inactive_high_ranked_hits_cannot_hide_a_lower_ranked_current_match() {
    let db = workspace();
    add(&db, "valid", "marker 云端资料的检索日期", "candidate");
    for i in 0..25 {
        add(&db, &format!("old{i}"), "marker 检索", "deprecated");
    }
    add(&db, "superseded", "marker 检索", "accepted");
    db.execute("INSERT INTO knowledge_supersedes VALUES ('superseded')", [])
        .unwrap();
    for query in ["marker", "检索"] {
        assert_eq!(ids(&db, query, 20, true), ["valid"]);
        assert_eq!(ids(&db, query, 20, false).len(), 20);
    }
    let mut original = db.prepare("SELECT knowledge_id FROM knowledge_fts WHERE knowledge_fts MATCH 'marker' ORDER BY rank LIMIT 20").unwrap();
    let expected = original
        .query_map([], |r| r.get::<_, String>(0))
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap();
    assert_eq!(ids(&db, "marker", 20, false), expected);
}

#[test]
fn mixed_query_ranks_all_matched_terms_before_limiting() {
    let db = workspace();
    for n in 0..25 {
        add(&db, &format!("english{n}"), &format!("AI {n}"), "accepted");
    }
    add(
        &db,
        "both",
        "AI 复用前记录所引来源及资料的检索日期",
        "candidate",
    );
    assert!(!ids(&db, "AI", 20, true).iter().any(|id| id == "both"));
    assert_eq!(ids(&db, "AI 所引来源", 20, true)[0], "both");
    assert_eq!(ids(&db, "所引来源 AI", 20, true)[0], "both");
}

#[test]
fn short_mixed_terms_follow_the_index_tokenizer_and_include_the_han_zero() {
    let db = workspace();
    add(&db, "text", "甲中É乙丙及中Ａ丁，二〇二六年", "candidate");
    for term in ["中É", "中é", "中Ａ", "中ａ", "〇", "二〇", "年"] {
        assert_eq!(ids(&db, term, 20, true), ["text"], "{term}");
    }
}
