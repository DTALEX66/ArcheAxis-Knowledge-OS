use rusqlite::{Connection, Result, params};

// Keep this range aligned with han(). U+F900 must stay a compatibility ideograph.
const HAS_HAN: &str = "'*[〇㐀-鿿\u{f900}-﫿𠀀-𲎯]*'";
use crate::knowledge::ACTIVE_KNOWLEDGE_SQL;

fn han(c: char) -> bool {
    matches!(c, '〇' | '㐀'..='鿿' | '\u{f900}'..='﫿' | '𠀀'..='𲎯')
}

fn initialized(conn: &Connection) -> Result<bool> {
    conn.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='knowledge_han_v1_insert' AND type='trigger')", [], |row| row.get(0))
}

fn setup(conn: &Connection, rebuild: bool) -> Result<()> {
    let exists = initialized(conn)?;
    if (rebuild && !exists) || (!rebuild && exists) {
        return Ok(());
    }
    conn.execute_batch("SAVEPOINT knowledge_han_setup")?;
    let result = conn.execute_batch(&format!("
        CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_han_v1 USING fts5(body,content='',contentless_delete=1,tokenize='trigram');
        CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_han_v1_terms USING fts5vocab(knowledge_han_v1,instance);
        CREATE TRIGGER IF NOT EXISTS knowledge_han_v1_insert AFTER INSERT ON knowledge
        WHEN new.body GLOB {HAS_HAN} BEGIN
            INSERT INTO knowledge_han_v1(rowid,body) VALUES(new.rowid,new.body||'  '); END;
        CREATE TRIGGER IF NOT EXISTS knowledge_han_v1_delete AFTER DELETE ON knowledge BEGIN
            DELETE FROM knowledge_han_v1 WHERE rowid=old.rowid; END;
        CREATE TRIGGER IF NOT EXISTS knowledge_han_v1_update AFTER UPDATE OF body ON knowledge BEGIN
            DELETE FROM knowledge_han_v1 WHERE rowid=old.rowid;
            INSERT INTO knowledge_han_v1(rowid,body) SELECT new.rowid,new.body||'  ' WHERE new.body GLOB {HAS_HAN}; END;
        DELETE FROM knowledge_han_v1;
        INSERT INTO knowledge_han_v1(rowid,body) SELECT rowid,body||'  ' FROM knowledge WHERE body GLOB {HAS_HAN};
        RELEASE knowledge_han_setup"));
    if result.is_err() {
        conn.execute_batch("ROLLBACK TO knowledge_han_setup; RELEASE knowledge_han_setup")?;
    }
    result
}

pub(super) fn rebuild_if_present(conn: &Connection) -> Result<()> {
    setup(conn, true)
}

type Hit = (String, String, String);

fn collect(conn: &Connection, sql: &str, query: &str, limit: i64) -> Result<Vec<Hit>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![query, limit], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?))
    })?;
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
) -> Result<Vec<Hit>> {
    super::ensure_fts(conn)?;
    let Some(lexical) = super::fts_query(raw) else {
        return Ok(vec![]);
    };
    let active = if active_only {
        ACTIVE_KNOWLEDGE_SQL
    } else {
        "1"
    };
    if !raw.chars().any(han) {
        if !active_only {
            return collect(
                conn,
                "SELECT knowledge_id,status,substr(body,1,60) FROM knowledge_fts
                WHERE knowledge_fts MATCH ?1 ORDER BY rank LIMIT ?2",
                &lexical,
                limit,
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
        );
    }
    setup(conn, false)?;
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
    let sql = format!(
        "WITH terms AS MATERIALIZED (
        SELECT key AS n,value->>0 AS phrase,value->>1 AS mode,value->>2 AS prefix,value->>3 AS upper
        FROM json_each(?1)
    ), hits AS MATERIALIZED (
        SELECT t.n,f.rowid AS id,1 AS whole,f.rank AS score FROM terms t CROSS JOIN knowledge_fts f
        WHERE knowledge_fts MATCH t.phrase
        UNION ALL
        SELECT t.n,f.rowid,0,f.rank FROM terms t CROSS JOIN knowledge_han_v1 f
        WHERE t.mode='long' AND knowledge_han_v1 MATCH t.phrase
        UNION ALL
        SELECT DISTINCT t.n,v.doc,0,0 FROM terms t CROSS JOIN knowledge_han_v1_terms v
        WHERE t.mode='short' AND v.term>=t.prefix AND v.term<t.upper
    ), per_term AS (
        SELECT id,n,max(whole) AS exact,
               coalesce(min(score) FILTER (WHERE whole=1),min(score)) AS score
        FROM hits GROUP BY id,n
    )
    SELECT k.knowledge_id,k.status,substr(k.body,1,60) FROM per_term p
    JOIN knowledge k ON k.rowid=p.id WHERE {active} GROUP BY k.rowid
    ORDER BY count(*) DESC,sum(exact) DESC,sum(score),k.rowid LIMIT ?2"
    );
    collect(
        conn,
        &sql,
        &serde_json::Value::Array(terms).to_string(),
        limit,
    )
}
