use super::state::{Mark, Saved};
use super::{Connection, Error, Pin, Resource, SCHEMA, Value, exact, json, objects};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub(super) struct Filter {
    q: String,
    library: String,
    category: String,
    // Query the authoritative object kind independently of its presentation category.
    #[serde(skip_serializing_if = "String::is_empty")]
    kind: String,
    format: String,
    tag: String,
    status: String,
    ai_status: String,
    from: String,
    to: String,
    source_id: String,
    source_revision: String,
}

impl Filter {
    pub(super) fn validate(&self, conn: &Connection) -> Result<(), Error> {
        for text in [
            &self.q,
            &self.category,
            &self.kind,
            &self.format,
            &self.status,
            &self.ai_status,
            &self.tag,
            &self.source_id,
            &self.source_revision,
        ] {
            if text.len() > 1024 || text.chars().any(char::is_control) {
                return Err(Error::Invalid("invalid filter text"));
            }
        }
        if !matches!(
            self.library.as_str(),
            "" | "materials" | "learning" | "research" | "ai"
        ) || self.source_id.is_empty() != self.source_revision.is_empty()
        {
            return Err(Error::Invalid("invalid source or library"));
        }
        for date in [&self.from, &self.to] {
            if !date.is_empty()
                && (date.len() != 10
                    || !conn.query_row("SELECT date(?1, '+0 days') IS ?1", [date], |r| {
                        r.get::<_, bool>(0)
                    })?)
            {
                return Err(Error::Invalid("invalid date"));
            }
        }
        if !self.to.is_empty() && self.from > self.to {
            return Err(Error::Invalid("inverted date interval"));
        }
        Ok(())
    }

    fn matches(&self, r: &Resource, q: &str) -> bool {
        let equals = |filter: &str, actual: &str| filter.is_empty() || actual == filter;
        if !equals(&self.library, &r.library)
            || !equals(&self.category, &r.category)
            || !equals(&self.kind, &r.pin.kind)
            || !equals(&self.format, &r.format)
            || !equals(&self.status, &r.status)
            || !equals(&self.ai_status, &r.ai_status)
            || (!self.tag.is_empty() && !r.tags.contains(&self.tag))
            || (!self.source_id.is_empty()
                && (r.source_id.as_deref() != Some(self.source_id.as_str())
                    || r.source_revision.as_deref() != Some(self.source_revision.as_str())))
        {
            return false;
        }
        if !self.from.is_empty() || !self.to.is_empty() {
            let Some(day) = r.updated_at.as_deref().and_then(|d| d.get(..10)) else {
                return false;
            };
            if day < self.from.as_str() || (!self.to.is_empty() && day > self.to.as_str()) {
                return false;
            }
        }
        q.is_empty()
            || [&r.title, &r.summary, &r.format, &r.search_text]
                .into_iter()
                .chain(&r.tags)
                .any(|s| s.to_lowercase().contains(q))
    }
}

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(super) enum Sort {
    #[default]
    UpdatedDesc,
    UpdatedAsc,
    CreatedDesc,
    ViewedDesc,
    TitleAsc,
    TitleDesc,
}

#[derive(Debug, Default, Copy, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum View {
    #[default]
    All,
    Favorites,
    Collection,
    Viewed,
}

fn default_limit() -> usize {
    40
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    pub(super) workspace_id: String,
    pub(super) restore_epoch: String,
    #[serde(default)]
    view: View,
    collection: Option<String>,
    #[serde(default)]
    filter: Filter,
    #[serde(default)]
    sort: Sort,
    #[serde(default)]
    group_by_source: bool,
    #[serde(default = "default_limit")]
    limit: usize,
    cursor: Option<String>,
}

// The index has no independent writes, stale entries or copy of a source file.
// The complete authorized snapshot is rebuilt before filtering or measuring counts.
type Index = BTreeMap<Pin, Resource>;

fn index(conn: &Connection) -> Result<Index, Error> {
    let mut rows = Index::new();
    for row in objects::load(conn, None)? {
        row.pin.validate()?;
        rows.entry(row.pin.clone()).or_insert(row);
    }
    Ok(rows)
}

#[derive(Serialize)]
struct Permissions {
    read: bool,
    organize: bool,
}

#[derive(Serialize)]
struct Entry<'a> {
    #[serde(flatten)]
    resource: &'a Resource,
    current: bool,
    permissions: Permissions,
    favorite: bool,
    collections: Vec<&'a str>,
    viewed_at: Option<&'a str>,
}

fn entry<'a>(r: &'a Resource, current: bool, mark: Option<&'a Mark>) -> Entry<'a> {
    Entry {
        resource: r,
        current,
        permissions: Permissions {
            read: true,
            organize: true,
        },
        favorite: mark.is_some_and(|v| v.favorite),
        collections: mark
            .into_iter()
            .flat_map(|m| m.collections.iter().map(String::as_str))
            .collect(),
        viewed_at: mark.and_then(|v| v.viewed_at.as_deref()),
    }
}

#[derive(Default, Serialize)]
struct Facets<'a> {
    categories: BTreeSet<&'a str>,
    formats: BTreeSet<&'a str>,
    tags: BTreeSet<&'a str>,
    statuses: BTreeSet<&'a str>,
    ai_statuses: BTreeSet<&'a str>,
}

impl<'a> Facets<'a> {
    fn observe(&mut self, r: &'a Resource) {
        self.categories.insert(&r.category);
        if !r.format.is_empty() {
            self.formats.insert(&r.format);
        }
        self.tags.extend(r.tags.iter().map(String::as_str));
        self.statuses.insert(&r.status);
        self.ai_statuses.insert(&r.ai_status);
    }
}

fn order(items: &mut [Entry<'_>], sort: Sort, group: bool) {
    // Unknown timestamps always sort after observed ones.
    if matches!(sort, Sort::TitleAsc | Sort::TitleDesc) {
        if sort == Sort::TitleAsc {
            items.sort_by_cached_key(|item| item.resource.title.to_lowercase());
        } else {
            // Keep the fixed kind/id/revision order within identical titles.
            items.sort_by_cached_key(|item| std::cmp::Reverse(item.resource.title.to_lowercase()));
        }
    } else {
        items.sort_unstable_by(|a, b| {
            let time = |first: Option<&str>, second: Option<&str>| match (first, second) {
                (Some(x), Some(y)) if sort == Sort::UpdatedAsc => x.cmp(y),
                (Some(x), Some(y)) => y.cmp(x),
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                _ => Ordering::Equal,
            };
            match sort {
                Sort::CreatedDesc => time(
                    a.resource.created_at.as_deref(),
                    b.resource.created_at.as_deref(),
                ),
                Sort::ViewedDesc => time(a.viewed_at, b.viewed_at),
                _ => time(
                    a.resource.updated_at.as_deref(),
                    b.resource.updated_at.as_deref(),
                ),
            }
            .then_with(|| a.resource.pin.cmp(&b.resource.pin))
        });
    }
    if group {
        // A group's position is its first member under the chosen business ordering.
        let mut rank = BTreeMap::new();
        let source = |item: &Entry<'_>| {
            item.resource
                .source()
                .unwrap_or_else(|| item.resource.pin.clone())
        };
        for (i, item) in items.iter().enumerate() {
            rank.entry(source(item)).or_insert(i);
        }
        items.sort_by_cached_key(|item| (rank[&source(item)], item.resource.pin.kind != "source"));
    }
}

// A cursor is valid only for this exact ordered set and boundary. It never confers
// access. The next request independently resolves visibility before looking at it.
fn fingerprint(q: &Query, items: &[Entry<'_>]) -> Result<[u8; 32], Error> {
    let mut hash = Sha256::new();
    let invalid = |_| Error::Invalid("catalogue cursor serialization failed");
    serde_json::to_writer(
        &mut hash,
        &(
            SCHEMA,
            &q.workspace_id,
            &q.restore_epoch,
            q.view,
            &q.collection,
            &q.filter,
            q.sort,
            q.group_by_source,
            q.limit,
        ),
    )
    .map_err(invalid)?;
    for item in items {
        // A fixed favorite can become historical, lose a visible link or have its
        // AI grant revoked without changing its pin, timestamps or position.
        // Bind the same public projection the list shows. It excludes search_text
        // and detail bodies. A viewed mark affects ordering only for ViewedDesc.
        let viewed = (q.sort == Sort::ViewedDesc)
            .then_some(item.viewed_at)
            .flatten();
        serde_json::to_writer(&mut hash, &(item.resource, item.current, viewed))
            .map_err(invalid)?;
    }
    Ok(hash.finalize().into())
}

fn boundary(digest: &[u8; 32], index: usize, after: &Pin) -> Result<String, Error> {
    let mut hash = Sha256::new();
    hash.update(digest);
    serde_json::to_writer(&mut hash, &(index, after))
        .map_err(|_| Error::Invalid("invalid boundary"))?;
    Ok(format!("{index}.{}", hex::encode(hash.finalize())))
}

fn in_view(q: &Query, mark: &Mark) -> bool {
    match q.view {
        View::Favorites => mark.favorite,
        View::Collection => q
            .collection
            .as_ref()
            .is_some_and(|s| mark.collections.contains(s)),
        View::Viewed => mark.viewed_at.is_some(),
        View::All => true,
    }
}

pub(super) fn page(conn: &Connection, q: Query, saved: &Saved) -> Result<Value, Error> {
    page_set(conn, q, saved, 1, None)?
        .pop()
        .ok_or(Error::Invalid("catalogue page missing"))
}

// Isolated performance probe only. The public query still returns exactly
// one ordinary page and the existing limit stays 100.
#[cfg(test)]
pub(super) fn replay_probe(
    conn: &Connection,
    q: Query,
    saved: &Saved,
    page_count: usize,
    byte_budget: usize,
) -> Result<Vec<Value>, Error> {
    if q.cursor.is_some()
        || q.limit != 100
        || !(1..=8).contains(&page_count)
        || !(1..=2 * 1024 * 1024).contains(&byte_budget)
    {
        return Err(Error::Invalid("invalid replay probe window"));
    }
    page_set(conn, q, saved, page_count, Some(byte_budget))
}

fn page_set(
    conn: &Connection,
    q: Query,
    saved: &Saved,
    page_count: usize,
    byte_budget: Option<usize>,
) -> Result<Vec<Value>, Error> {
    if !(1..=100).contains(&q.limit) || (q.view == View::Collection) != q.collection.is_some() {
        return Err(Error::Invalid("invalid catalogue window"));
    }
    if q.collection
        .as_ref()
        .is_some_and(|c| !saved.collections.contains(c))
    {
        return Err(Error::Missing);
    }
    q.filter.validate(conn)?;
    let mut rows = index(conn)?;
    let marks: BTreeMap<_, _> = saved.marks.iter().map(|m| (&m.pin, m)).collect();
    let mut historical = BTreeSet::new();
    if q.view != View::All {
        rows.retain(|pin, _| marks.get(pin).is_some_and(|mark| in_view(&q, mark)));
        for mark in saved.marks.iter().filter(|m| in_view(&q, m)) {
            if !rows.contains_key(&mark.pin) {
                match exact(conn, &mark.pin) {
                    Ok(mut item) => {
                        item.detail = None;
                        historical.insert(mark.pin.clone());
                        rows.insert(mark.pin.clone(), item);
                    }
                    Err(Error::Missing) => continue,
                    Err(other) => return Err(other),
                }
            }
        }
    }
    let text = q.filter.q.trim().to_lowercase();
    let mut facets = Facets::default();
    let mut items = Vec::new();
    for (pin, r) in &rows {
        facets.observe(r);
        if q.filter.matches(r, &text) {
            items.push(entry(r, !historical.contains(pin), marks.get(pin).copied()));
        }
    }
    order(&mut items, q.sort, q.group_by_source);
    let total = items.len();
    let digest = fingerprint(&q, &items)?;
    let mut start = if let Some(cursor) = q.cursor.as_deref() {
        let offset = cursor
            .split_once('.')
            .and_then(|(n, _)| n.parse::<usize>().ok())
            .filter(|n| *n > 0 && *n < total)
            .ok_or(Error::Conflict)?;
        if cursor != boundary(&digest, offset, &items[offset - 1].resource.pin)? {
            return Err(Error::Conflict);
        }
        offset
    } else {
        0
    };
    let mut pages = Vec::with_capacity(page_count);
    let mut bytes = 2usize; // JSON array delimiters
    for _ in 0..page_count {
        let end = (start + q.limit).min(total);
        let next = if end < total {
            Some(boundary(&digest, end, &items[end - 1].resource.pin)?)
        } else {
            None
        };
        let last = next.is_none();
        let page = json!({"schema":SCHEMA,"workspace_id":q.workspace_id,"restore_epoch":q.restore_epoch,
        "revision":saved.revision,"total":total,"items":&items[start..end],"next_cursor":next,
        "collections":saved.collections,"views":saved.views.values().collect::<Vec<_>>(),"facets":facets});
        if let Some(budget) = byte_budget {
            let size = serde_json::to_vec(&page)
                .map_err(|_| Error::Invalid("replay probe serialization failed"))?
                .len();
            bytes = bytes.saturating_add(size).saturating_add(1);
            if bytes > budget {
                return Err(Error::Invalid("replay probe exceeds response budget"));
            }
        }
        pages.push(page);
        if last {
            break;
        }
        start = end;
    }
    Ok(pages)
}

pub(super) fn detail(
    conn: &Connection,
    item: Resource,
    epoch: &str,
    saved: &Saved,
) -> Result<Value, Error> {
    let mut rows = index(conn)?;
    let current = rows.contains_key(&item.pin);
    let mark = saved.marks.iter().find(|m| m.pin == item.pin);
    let source = item.source();
    // Historical explicit links are useful only while that exact version remains readable.
    for link in &item.relations {
        if !rows.contains_key(link) {
            match exact(conn, link) {
                Ok(other) => {
                    rows.insert(link.clone(), other);
                }
                Err(Error::Missing) => {}
                Err(other) => return Err(other),
            }
        }
    }
    let linked: BTreeSet<_> = item.relations.iter().collect();
    let mut related = Vec::new();
    for (pin, r) in &rows {
        if pin == &item.pin {
            continue;
        }
        let relation = if source.as_ref() == Some(pin) {
            "original"
        } else if linked.contains(pin) {
            "reference"
        } else if r.relations.contains(&item.pin) {
            "derived"
        } else if source.is_some() && r.source() == source {
            "same_source"
        } else {
            continue;
        };
        related.push(
            json!({"pin":pin,"title":r.title,"category":r.category,"library":r.library,
            "version":r.version,"page":r.page,"relation":relation}),
        );
    }
    let mut item = item;
    item.relations.retain(|pin| rows.contains_key(pin));
    Ok(
        json!({"schema":SCHEMA,"workspace_id":saved.workspace_id,"restore_epoch":epoch,
        "revision":saved.revision,"item":entry(&item,current,mark),"related":related}),
    )
}
