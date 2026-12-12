use rusqlite::{Connection, Result, Row, params};

// Keep this range aligned with han(). U+F900 must stay a compatibility ideograph.
const HAS_HAN: &str = "'*[〇㐀-鿿\u{f900}-﫿𠀀-𲎯]*'";
use crate::knowledge::ACTIVE_KNOWLEDGE_SQL;

fn han(c: char) -> bool {
    matches!(c, '〇' | '㐀'..='鿿' | '\u{f900}'..='﫿' | '𠀀'..='𲎯')
}

pub(super) fn has_han(text: &str) -> bool {
    text.chars().any(han)
}

struct Index {
    source: &'static str,
    text: &'static str,
    lexical: &'static str,
    han: &'static str,
    updated: &'static str,
}

const KNOWLEDGE: Index = Index {
    source: "knowledge",
    text: "body",
    lexical: "knowledge_fts",
    han: "knowledge_han_v1",
    updated: "body",
};
const TRANSFORMS: Index = Index {
    source: "transforms",
    text: "text",
    lexical: "transform_fts",
    han: "transform_han_v1",
    // transform_id is the INTEGER PRIMARY KEY and also the indexed rowid.
    updated: "text, transform_id",
};

fn setup(conn: &Connection, index: &Index, rebuild: bool) -> Result<()> {
    let Index {
        source,
        text,
        han,
        updated,
        ..
    } = index;
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name=?1 AND type='trigger')",
        [format!("{han}_insert")],
        |row| row.get(0),
    )?;
    if (rebuild && !exists) || (!rebuild && exists) {
        return Ok(());
    }
    conn.execute_batch("SAVEPOINT search_han_setup")?;
    let result = conn.execute_batch(&format!("
        CREATE VIRTUAL TABLE IF NOT EXISTS {han} USING fts5({text},content='',contentless_delete=1,tokenize='trigram');
        CREATE VIRTUAL TABLE IF NOT EXISTS {han}_terms USING fts5vocab({han},instance);
        CREATE TRIGGER IF NOT EXISTS {han}_insert AFTER INSERT ON {source}
        WHEN new.{text} GLOB {HAS_HAN} BEGIN
            INSERT INTO {han}(rowid,{text}) VALUES(new.rowid,new.{text}||'  '); END;
        CREATE TRIGGER IF NOT EXISTS {han}_delete AFTER DELETE ON {source} BEGIN
            DELETE FROM {han} WHERE rowid=old.rowid; END;
        CREATE TRIGGER IF NOT EXISTS {han}_update AFTER UPDATE OF {updated} ON {source} BEGIN
            DELETE FROM {han} WHERE rowid=old.rowid;
            INSERT INTO {han}(rowid,{text}) SELECT new.rowid,new.{text}||'  ' WHERE new.{text} GLOB {HAS_HAN}; END;
        DELETE FROM {han};
        INSERT INTO {han}(rowid,{text}) SELECT rowid,{text}||'  ' FROM {source} WHERE {text} GLOB {HAS_HAN};
        RELEASE search_han_setup"));
    if result.is_err() {
        conn.execute_batch("ROLLBACK TO search_han_setup; RELEASE search_han_setup")?;
    }
    result
}

pub(super) fn rebuild_if_present(conn: &Connection) -> Result<()> {
    setup(conn, &KNOWLEDGE, true)
}

pub(super) fn rebuild_transforms_if_present(conn: &Connection) -> Result<()> {
    setup(conn, &TRANSFORMS, true)
}

type KnowledgeHit = (String, String, String);
type TransformHit = (i64, String, String, String);

fn collect<T>(
    conn: &Connection,
    sql: &str,
    query: &str,
    limit: i64,
    read: impl FnMut(&Row<'_>) -> Result<T>,
) -> Result<Vec<T>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![query, limit], read)?;
    rows.collect()
}

// Ask the index tokenizer to fold a mixed non-ASCII short term exactly as it folded the
// source. The three-character padded token makes even a single letter observable.
fn short_prefix(conn: &Connection, term: &str) -> Result<String> {
    if term.chars().all(|c| c.is_ascii() || han(c)) {
        return Ok(term.to_ascii_lowercase());
    }
    conn.execute_batch("CREATE VIRTUAL TABLE IF NOT EXISTS temp.han_query_input USING fts5(body,tokenize='trigram');
        CREATE VIRTUAL TABLE IF NOT EXISTS temp.han_query_terms USING fts5vocab(han_query_input,instance);")?;
    conn.execute(
        "INSERT OR REPLACE INTO temp.han_query_input(rowid,body) VALUES (1,?1||'  ')",
        [term],
    )?;
    let folded = conn.query_row(
        "SELECT term FROM temp.han_query_terms WHERE doc=1 AND offset=0",
        [],
        |r| r.get::<_, String>(0),
    )?;
    conn.execute("DELETE FROM temp.han_query_input WHERE rowid=1", [])?;
    Ok(folded.trim_end_matches(' ').to_owned())
}

fn after_prefix(prefix: &str) -> String {
    let mut upper = prefix.to_owned();
    while let Some(last) = upper.pop() {
        if let Some(next) = (last as u32 + 1..=0x10ffff).find_map(char::from_u32) {
            upper.push(next);
            return upper;
        }
    }
    unreachable!("a short term containing Han has a finite upper bound")
}

pub(super) fn knowledge_search(
    conn: &Connection,
    raw: &str,
    limit: i64,
    active_only: bool,
) -> Result<Vec<KnowledgeHit>> {
    super::ensure_fts(conn)?;
    let Some(lexical) = super::fts_query(raw) else {
        return Ok(vec![]);
    };
    let active = if active_only {
        ACTIVE_KNOWLEDGE_SQL
    } else {
        "1"
    };
    let read = |row: &Row<'_>| Ok((row.get(0)?, row.get(1)?, row.get(2)?));
    if !has_han(raw) {
        if !active_only {
            return collect(
                conn,
                "SELECT knowledge_id,status,substr(body,1,60) FROM knowledge_fts
                WHERE knowledge_fts MATCH ?1 ORDER BY rank LIMIT ?2",
                &lexical,
                limit,
                read,
            );
        }
        return collect(
            conn,
            &format!(
                "SELECT k.knowledge_id,k.status,substr(k.body,1,60)
            FROM knowledge_fts JOIN knowledge k ON k.rowid=knowledge_fts.rowid
            WHERE knowledge_fts MATCH ?1 AND {active} ORDER BY knowledge_fts.rank LIMIT ?2"
            ),
            &lexical,
            limit,
            read,
        );
    }
    ranked_han(
        conn,
        &KNOWLEDGE,
        raw,
        limit,
        "k.knowledge_id,k.status,substr(k.body,1,60)",
        active,
        read,
    )
}

pub(super) fn transform_search(
    conn: &Connection,
    raw: &str,
    limit: i64,
) -> Result<Vec<TransformHit>> {
    ranked_han(
        conn,
        &TRANSFORMS,
        raw,
        limit,
        "k.transform_id,k.source_id,k.engine,substr(k.text,1,60)",
        "1",
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
    )
}

fn ranked_han<T>(
    conn: &Connection,
    index: &Index,
    raw: &str,
    limit: i64,
    columns: &str,
    filter: &str,
    read: impl FnMut(&Row<'_>) -> Result<T>,
) -> Result<Vec<T>> {
    setup(conn, index, false)?;
    let mut terms = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for term in raw.split_whitespace().filter(|t| seen.insert(*t)) {
        let is_han = term.chars().any(han);
        let mode = if !is_han {
            "lex"
        } else if term.chars().count() >= 3 {
            "long"
        } else {
            "short"
        };
        let prefix = if mode == "short" {
            short_prefix(conn, term)?
        } else {
            String::new()
        };
        let upper = if mode == "short" {
            after_prefix(&prefix)
        } else {
            String::new()
        };
        terms.push(serde_json::json!([
            format!("\"{}\"", term.replace('"', "\"\"")),
            mode,
            prefix,
            upper
        ]));
    }
    // A hit on two terms outranks one, even when only one of the matches is a whole
    // unicode61 token. Deduplicate the two matchers for each term before applying LIMIT.
    let Index {
        source,
        lexical,
        han,
        ..
    } = index;
    let sql = format!(
        "WITH terms AS MATERIALIZED (
        SELECT key AS n,value->>0 AS phrase,value->>1 AS mode,value->>2 AS prefix,value->>3 AS upper
        FROM json_each(?1)
    ), hits AS MATERIALIZED (
        SELECT t.n,f.rowid AS id,1 AS whole,f.rank AS score FROM terms t CROSS JOIN {lexical} f
        WHERE {lexical} MATCH t.phrase
        UNION ALL
        SELECT t.n,f.rowid,0,f.rank FROM terms t CROSS JOIN {han} f
        WHERE t.mode='long' AND {han} MATCH t.phrase
        UNION ALL
        SELECT DISTINCT t.n,v.doc,0,0 FROM terms t CROSS JOIN {han}_terms v
        WHERE t.mode='short' AND v.term>=t.prefix AND v.term<t.upper
    ), per_term AS (
        SELECT id,n,max(whole) AS exact,
               coalesce(min(score) FILTER (WHERE whole=1),min(score)) AS score
        FROM hits GROUP BY id,n
    )
    SELECT {columns} FROM per_term p
    JOIN {source} k ON k.rowid=p.id WHERE {filter} GROUP BY k.rowid
    ORDER BY count(*) DESC,sum(exact) DESC,sum(score),k.rowid LIMIT ?2"
    );
    collect(
        conn,
        &sql,
        &serde_json::Value::Array(terms).to_string(),
        limit,
        read,
    )
}
