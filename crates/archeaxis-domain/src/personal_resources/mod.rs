//! A human view of existing user objects. Rebuild the index in one SQLite snapshot.
//! Store only fixed references and explicitly saved filters in the existing workspace.
use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

mod catalogue;
mod objects;
mod state;
#[cfg(test)]
mod tests;

pub use catalogue::Query;
pub use state::Organize;

const SCHEMA: &str = "archeaxis.personal-resources/v1";

#[derive(Debug)]
pub enum Error {
    Invalid(&'static str),
    Missing,
    Conflict,
    Store(rusqlite::Error),
}

impl From<rusqlite::Error> for Error {
    fn from(value: rusqlite::Error) -> Self {
        Self::Store(value)
    }
}

#[derive(Clone, Debug, Default, Eq, PartialEq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pin {
    pub kind: String,
    pub id: String,
    pub revision: String,
}

impl Pin {
    fn validate(&self) -> Result<(), Error> {
        for part in [&self.kind, &self.id, &self.revision] {
            if part.trim().is_empty() || part.len() > 1024 || part.chars().any(char::is_control) {
                return Err(Error::Invalid("invalid fixed resource reference"));
            }
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Default, Serialize)]
struct Resource {
    pin: Pin,
    library: String,
    category: String,
    title: String,
    summary: String,
    format: String,
    tags: Vec<String>,
    status: String,
    created_at: Option<String>,
    updated_at: Option<String>,
    version: Option<i64>,
    source_id: Option<String>,
    source_revision: Option<String>,
    page: String,
    preview: String,
    ai_status: String,
    ai_scope: Option<String>,
    relations: Vec<Pin>,
    detail: Option<String>,
    locator: Option<Value>,
    #[serde(skip)]
    search_text: String,
}

impl Resource {
    fn source(&self) -> Option<Pin> {
        Some(Pin {
            kind: "source".into(),
            id: self.source_id.clone()?,
            revision: self.source_revision.clone()?,
        })
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Preview {
    workspace_id: String,
    restore_epoch: String,
    pin: Pin,
}

fn guard(conn: &Connection, workspace: &str, epoch: &str) -> Result<(), Error> {
    let error = |_| Error::Invalid("workspace state unavailable");
    if crate::ui_state::existing_workspace_id(conn)
        .map_err(error)?
        .as_deref()
        != Some(workspace)
        || crate::ui_state::epoch(conn).map_err(error)? != epoch
    {
        return Err(Error::Conflict);
    }
    Ok(())
}

fn exact(conn: &Connection, pin: &Pin) -> Result<Resource, Error> {
    pin.validate()?;
    objects::load(conn, Some(pin))?
        .into_iter()
        .find(|value| value.pin == *pin)
        .ok_or(Error::Missing)
}

pub fn query(conn: &mut Connection, request: Query) -> Result<Value, Error> {
    let tx = conn.transaction()?;
    guard(&tx, &request.workspace_id, &request.restore_epoch)?;
    let saved = state::load(&tx, &request.workspace_id)?;
    let result = catalogue::page(&tx, request, &saved)?;
    tx.commit()?;
    Ok(result)
}

pub fn preview(conn: &mut Connection, request: Preview) -> Result<Value, Error> {
    let tx = conn.transaction()?;
    guard(&tx, &request.workspace_id, &request.restore_epoch)?;
    // Never trust list metadata or read a changed head in place of a fixed object.
    let item = exact(&tx, &request.pin)?;
    let saved = state::load(&tx, &request.workspace_id)?;
    let result = catalogue::detail(&tx, item, &request.restore_epoch, &saved)?;
    tx.commit()?;
    Ok(result)
}

pub fn organize(conn: &mut Connection, request: Organize) -> Result<Value, Error> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    guard(&tx, &request.workspace_id, &request.restore_epoch)?;
    let mut saved = state::load(&tx, &request.workspace_id)?;
    if saved.revision != request.expected_revision {
        return Err(Error::Conflict);
    }
    let epoch = request.restore_epoch.clone();
    saved.apply(&tx, request)?;
    let revision = saved.persist(&tx)?;
    tx.commit()?;
    Ok(
        json!({"schema": SCHEMA, "workspace_id":saved.workspace_id, "restore_epoch":epoch, "revision":revision}),
    )
}

// Test-only reference execution of the original unfiltered grant evaluation.
// No runtime switch or capability flag in production builds.
#[cfg(test)]
thread_local! {
    static REFERENCE_ALL_GRANTS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
fn unfiltered_grants_reference() -> bool {
    REFERENCE_ALL_GRANTS.with(std::cell::Cell::get)
}
#[cfg(test)]
fn with_unfiltered_grants<T>(read: impl FnOnce() -> T) -> T {
    struct Reset(bool);
    impl Drop for Reset {
        fn drop(&mut self) {
            REFERENCE_ALL_GRANTS.with(|flag| flag.set(self.0));
        }
    }
    let _reset = Reset(REFERENCE_ALL_GRANTS.with(|flag| flag.replace(true)));
    read()
}
