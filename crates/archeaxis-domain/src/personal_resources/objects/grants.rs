//! Read-only status of current explicit authorizations. This is never a permit.
//! Do not prepare a packet, write usage, create a task or assume a consumer identity.
use super::*;
use crate::{
    ai_asset, asset_context_grant as assets, context_grant as context,
    provider_material_grant as provider,
};
use std::collections::BTreeMap;

pub(super) const TYPES: [&str; 3] = [
    "archeaxis_context_grant",
    assets::NAMESPACE,
    "archeaxis_provider_material_grant",
];

#[derive(Default)]
struct Access {
    status: &'static str,
    scopes: Vec<&'static str>,
}

impl Access {
    fn merge(&mut self, status: &'static str, scope: &'static str) {
        fn rank(s: &str) -> u8 {
            match s {
                "active" => 5,
                "unknown" => 4,
                "revoked" => 3,
                "expired" => 2,
                "not_granted" => 1,
                _ => 0,
            }
        }
        if rank(status) > rank(self.status) {
            self.status = status;
            self.scopes.clear();
        }
        if status == self.status && !self.scopes.contains(&scope) {
            self.scopes.push(scope);
            self.scopes.sort_unstable();
        }
    }
}

// Exact reads only need target grants for the visible fixed pin, or current
// permissions for a visible authorization record's document identity. Keep all
// rows' existing hash, document verification, and fence/error checks. Only the
// side-effect-free consumer evaluation of typed, unrelated targets is omitted.
fn matches_projection(view: &View<'_>, grant_id: &str, target: &Pin) -> bool {
    view.out.iter().any(|item| {
        if item.category == "authorization" {
            item.pin.id == grant_id
        } else {
            &item.pin == target
        }
    })
}

fn check<const EXACT: bool>(
    view: &View<'_>,
    grant: &ai_asset::Snapshot,
    namespace: &str,
    editor: &Value,
) -> Result<Option<(Pin, &'static str, &'static str)>, Error> {
    let raw = &editor["attrs"][namespace];
    let id = &grant.document_id;
    let stopped = if raw["state"] == "revoked"
        || archeaxis_store_sqlite::authorization_fence::grant_is_fenced(view.conn, id)?
    {
        Some("revoked")
    } else if raw["state"] == "candidate" {
        Some("not_granted")
    } else if raw["expires_at"].as_u64().is_some_and(|t| view.now >= t) {
        Some("expired")
    } else {
        None
    };
    let status = |ok| stopped.unwrap_or(if ok { "active" } else { "unknown" });
    Ok(Some(match namespace {
        "archeaxis_context_grant" => {
            let Ok(g) = serde_json::from_value::<context::ContextGrant>(raw.clone()) else {
                return Ok(None);
            };
            let Some(k) = g.knowledge_id else {
                return Ok(None);
            };
            let exact_target = if EXACT {
                let target = pin("knowledge", &k, &k);
                if !matches_projection(view, id, &target) {
                    return Ok(None);
                }
                Some(target)
            } else {
                None
            };
            let snapshot = context::Consumption {
                document_id: id.clone(),
                version: grant.version,
                content_sha256: grant.content_sha256.clone(),
                purpose: g.purpose,
            };
            // consume() checks only current state. It performs no transaction or write.
            let ok = stopped.is_none()
                && !g.operations.is_empty()
                && g.operations.iter().all(|op| {
                    context::consume(view.conn, &snapshot, op.clone(), &k, view.now).is_ok()
                });
            let scope = match g.operations.as_slice() {
                [context::Operation::Answer] => "local_answer",
                [context::Operation::Retest] => "local_retest",
                [_, _] => "local_answer_retest",
                _ => "local_machine",
            };
            // The full specialization creates the pin only after the
            // original consumer checks and scope selection, as before.
            (exact_target.unwrap_or_else(|| pin("knowledge", &k, &k)), status(ok), scope)
        }
        assets::NAMESPACE => {
            let Ok(g) = serde_json::from_value::<assets::AssetContextGrant>(raw.clone()) else {
                return Ok(None);
            };
            let target = document_pin(
                &g.asset.document_id,
                g.asset.version,
                &g.asset.content_sha256,
            );
            if EXACT && !matches_projection(view, id, &target) {
                return Ok(None);
            }
            if g.consumer != assets::Consumer::LocalMachine {
                // Manual context delivery is separate and does not license a local model.
                return Ok(Some((
                    target,
                    stopped.unwrap_or("not_granted"),
                    "manual_packet",
                )));
            }
            let ok = stopped.is_none()
                && g.state == assets::State::Granted
                && assets::validate_editor(view.conn, id, editor).is_ok()
                && ai_asset::packet_items(view.conn, &g.asset, view.now).is_ok();
            (target, status(ok), "local_asset")
        }
        "archeaxis_provider_material_grant" => {
            let Ok(g) = serde_json::from_value::<provider::Grant>(raw.clone()) else {
                return Ok(None);
            };
            let snapshot = provider::Snapshot {
                document_id: id.clone(),
                version: grant.version,
                content_sha256: grant.content_sha256.clone(),
            };
            let target = document_pin(
                &g.material.document_id,
                g.material.version,
                &g.material.content_sha256,
            );
            if EXACT && !matches_projection(view, id, &target) {
                return Ok(None);
            }
            let ok = stopped.is_none()
                && provider::consume(view.conn, &snapshot, &g.material, view.now).is_ok();
            (target, status(ok), "deeptutor_practice")
        }
        _ => return Ok(None),
    }))
}

pub(super) fn project(view: &mut View<'_>) -> Result<(), Error> {
    // Choose once for the view; the full specialization has no per-grant
    // relevance check. The test reference selects that same full evaluator.
    #[cfg(test)]
    if super::super::unfiltered_grants_reference() {
        return project_inner::<false>(view);
    }
    if view.only.is_some() {
        project_inner::<true>(view)
    } else {
        project_inner::<false>(view)
    }
}

fn project_inner<const EXACT: bool>(view: &mut View<'_>) -> Result<(), Error> {
    if !view
        .out
        .iter()
        .any(|item| matches!(item.pin.kind.as_str(), "knowledge" | "document"))
    {
        return Ok(());
    }
    let mut targets = BTreeMap::<Pin, Access>::new();
    let mut permissions = BTreeMap::<String, Access>::new();
    let mut stmt = view.conn.prepare(
        "SELECT d.document_id,v.version,v.content_sha256,v.editor_json
         FROM documents d JOIN document_versions v ON d.document_id=v.document_id AND v.version=d.current_version
         WHERE CASE WHEN json_valid(v.editor_json) THEN
            json_type(v.editor_json,'$.attrs.archeaxis_context_grant')='object' OR
            json_type(v.editor_json,'$.attrs.archeaxis_asset_context_grant')='object' OR
            json_type(v.editor_json,'$.attrs.archeaxis_provider_material_grant')='object' ELSE 0 END",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let snapshot = ai_asset::Snapshot {
            document_id: row.get(0)?,
            version: row.get(1)?,
            content_sha256: row.get(2)?,
        };
        let raw: String = row.get(3)?;
        if hex::encode(Sha256::digest(raw.as_bytes())) != snapshot.content_sha256 {
            continue;
        }
        if documents::exact(
            view.conn,
            &snapshot.document_id,
            snapshot.version,
            &snapshot.content_sha256,
        )?
        .is_none()
        {
            continue;
        }
        let Ok(editor) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        // A valid context revocation may clear its target and all operations.
        // Keep the terminal state on the grant itself, without fabricating a
        // target, a scope, or a relationship to any former knowledge record.
        let context = &editor["attrs"]["archeaxis_context_grant"];
        if context["state"] == "revoked" && context["knowledge_id"].is_null() {
            permissions
                .entry(snapshot.document_id.clone())
                .or_default()
                .status = "revoked";
        }
        for ns in TYPES {
            if editor["attrs"].get(ns).is_some()
                && let Some((target, status, scope)) = check::<EXACT>(view, &snapshot, ns, &editor)?
            {
                permissions
                    .entry(snapshot.document_id.clone())
                    .or_default()
                    .merge(status, scope);
                if scope != "manual_packet" {
                    targets.entry(target).or_default().merge(status, scope);
                }
            }
        }
    }
    for item in &mut view.out {
        let current = if item.category == "authorization" {
            permissions.get(&item.pin.id)
        } else {
            targets.get(&item.pin)
        };
        if let Some(access) = current {
            // Revocation is terminal for a grant identity. The current operations
            // and expiry belong only to the version that actually declares them.
            if item.category == "authorization" && item.status == "historical" {
                item.ai_status = if access.status == "revoked" {
                    "revoked"
                } else {
                    "not_granted"
                }
                .into();
                item.ai_scope = None;
                continue;
            }
            item.ai_status = access.status.into();
            item.ai_scope = (!access.scopes.is_empty()).then(|| access.scopes.join(","));
            if item.category == "authorization"
                && item.status == "granted"
                && matches!(access.status, "revoked" | "expired" | "unknown")
            {
                item.status = access.status.into();
            }
        }
    }
    Ok(())
}
