//! Reference-only personal organization. A restore keeps the saved set, while the
//! workspace authorization fence invalidates every in-flight query and command.
use super::catalogue::{Filter, Sort};
use super::{Error, Pin, SCHEMA, exact};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

const KEY: &str = "personal_resource_references_v1";
const MAX_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Action {
    FavoriteAdd,
    FavoriteRemove,
    CollectionAdd,
    CollectionRemove,
    ViewSave,
    ViewRemove,
    Viewed,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Organize {
    pub(super) workspace_id: String,
    pub(super) restore_epoch: String,
    pub(super) expected_revision: u64,
    action: Action,
    pin: Option<Pin>,
    name: Option<String>,
    filter: Option<Filter>,
    sort: Option<Sort>,
    group_by_source: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct SavedView {
    name: String,
    filter: Filter,
    sort: Sort,
    group_by_source: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Mark {
    pub pin: Pin,
    pub favorite: bool,
    pub collections: BTreeSet<String>,
    pub viewed_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Saved {
    schema: String,
    pub workspace_id: String,
    pub revision: u64,
    pub marks: Vec<Mark>,
    pub collections: BTreeSet<String>,
    pub views: BTreeMap<String, SavedView>,
}

fn label(value: &str) -> Result<&str, Error> {
    if value.is_empty()
        || value.trim() != value
        || value.chars().count() > 80
        || value.chars().any(char::is_control)
    {
        return Err(Error::Invalid("invalid collection or view name"));
    }
    Ok(value)
}

pub(super) fn load(conn: &Connection, workspace: &str) -> Result<Saved, Error> {
    let raw: Option<Option<String>> = conn
        .query_row(
            "SELECT CASE WHEN length(CAST(value AS BLOB))<=?2 THEN value END
         FROM workspace_meta WHERE key=?1",
            params![KEY, MAX_BYTES as i64],
            |row| row.get(0),
        )
        .optional()?;
    let Some(raw) = raw else {
        return Ok(Saved {
            schema: SCHEMA.into(),
            workspace_id: workspace.into(),
            revision: 0,
            marks: Vec::new(),
            collections: BTreeSet::new(),
            views: BTreeMap::new(),
        });
    };
    let invalid = Error::Invalid("personal organization unavailable");
    let saved: Saved = serde_json::from_str(&raw.ok_or(invalid)?)
        .map_err(|_| Error::Invalid("invalid personal organization data"))?;
    if saved.schema != SCHEMA || saved.workspace_id != workspace {
        return Err(Error::Conflict);
    }
    let mut distinct = BTreeSet::new();
    for mark in &saved.marks {
        mark.pin.validate()?;
        if !distinct.insert(&mark.pin) || !mark.collections.is_subset(&saved.collections) {
            return Err(Error::Invalid("inconsistent resource references"));
        }
    }
    for name in &saved.collections {
        label(name)?;
    }
    for (key, view) in &saved.views {
        if label(key)? != view.name {
            return Err(Error::Invalid("inconsistent saved view"));
        }
        view.filter.validate(conn)?;
    }
    Ok(saved)
}

impl Saved {
    pub fn apply(&mut self, conn: &Connection, request: Organize) -> Result<(), Error> {
        use Action::*;
        let Organize {
            action,
            name,
            pin,
            filter,
            sort,
            group_by_source,
            ..
        } = request;
        let uses_name = matches!(
            action,
            CollectionAdd | CollectionRemove | ViewSave | ViewRemove
        );
        if name.is_some() != uses_name
            || pin.is_some() == matches!(action, ViewSave | ViewRemove)
            || (!matches!(action, ViewSave)
                && (filter.is_some() || sort.is_some() || group_by_source.is_some()))
        {
            return Err(Error::Invalid("unexpected organization fields"));
        }
        let name = if let Some(name) = name {
            label(&name)?;
            name
        } else {
            String::new()
        };
        match action {
            ViewSave => {
                let filter = filter.ok_or(Error::Invalid("expected a filter"))?;
                filter.validate(conn)?;
                self.views.insert(
                    name.clone(),
                    SavedView {
                        name,
                        filter,
                        sort: sort.unwrap_or_default(),
                        group_by_source: group_by_source.unwrap_or(false),
                    },
                );
                return Ok(());
            }
            ViewRemove => {
                self.views.remove(&name).ok_or(Error::Missing)?;
                return Ok(());
            }
            _ => {}
        }
        let pin = pin.ok_or(Error::Invalid("expected a fixed resource"))?;
        exact(conn, &pin)?;
        let found = self.marks.iter().position(|m| m.pin == pin);
        let index = if let Some(index) = found {
            index
        } else {
            if matches!(action, FavoriteRemove | CollectionRemove) {
                return Err(Error::Missing);
            }
            self.marks.push(Mark {
                pin,
                favorite: false,
                collections: BTreeSet::new(),
                viewed_at: None,
            });
            self.marks.len() - 1
        };
        let mark = &mut self.marks[index];
        match action {
            FavoriteAdd => mark.favorite = true,
            FavoriteRemove => mark.favorite = false,
            CollectionAdd => {
                self.collections.insert(name.clone());
                mark.collections.insert(name);
            }
            CollectionRemove => {
                if !mark.collections.remove(&name) {
                    return Err(Error::Missing);
                }
            }
            Viewed => {
                mark.viewed_at = Some(conn.query_row(
                    "SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",
                    [],
                    |r| r.get(0),
                )?);
            }
            ViewSave | ViewRemove => unreachable!(),
        }
        if !mark.favorite && mark.collections.is_empty() && mark.viewed_at.is_none() {
            self.marks.swap_remove(index);
        }
        Ok(())
    }

    pub fn persist(&mut self, conn: &Connection) -> Result<u64, Error> {
        self.revision = self.revision.checked_add(1).ok_or(Error::Conflict)?;
        let raw =
            serde_json::to_string(self).map_err(|_| Error::Invalid("reference encoding failed"))?;
        if raw.len() > MAX_BYTES {
            return Err(Error::Invalid("personal organization storage full"));
        }
        conn.execute(
            "INSERT INTO workspace_meta(key,value) VALUES(?1,?2)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![KEY, raw],
        )?;
        Ok(self.revision)
    }
}
