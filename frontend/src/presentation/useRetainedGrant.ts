import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useOptionalCoreWorkingState } from "./useCoreWorkingState";
import { sameReadingValue } from "./coreReadingPlace";
import { coreCommand } from "../api/core";
import { assertCoreDto, type ContextGrantDto, type DocumentDto } from "../api/generated/core-contract";
import { ContextSnapshotMismatch, verifyContextSnapshot } from "./contextSnapshot";

export type GrantWrite = { id: string; state: "saving" | "uncertain" | "settled" };
type Hold = { label: string; error?: unknown; revoked?: true; fenced?: true };
const checking = { label: "正在核对授权…" };
const unknown = { label: "授权待核对，暂不可用" };

// Same-origin views exchange invalidations only. A notification can never authorize use.
type PeerWrite = GrantWrite & { ticket: string };
const localListeners = new Set<(change: PeerWrite) => void>();
let bus: BroadcastChannel | undefined;
function grantChannel() {
  try {
    if (typeof window.BroadcastChannel === "function")
      return bus ??= new window.BroadcastChannel("aaos-context-invalidation-v1");
  } catch { /* Unavailable in some embedded views. Core still checks every use. */ }
}
export function notifyGrantWrite(change: PeerWrite) {
  // BroadcastChannel excludes its sending instance. Dock views share that instance.
  for (const changed of localListeners) changed(change);
  try { grantChannel()?.postMessage(change); } catch { /* The actual save result takes priority. */ }
}

export function subscribeGrantWrites(changed: (change: PeerWrite) => void) {
  const channel = grantChannel();
  const receive = ({data}: MessageEvent<PeerWrite>) => {
    if (!data || typeof data.id !== "string" || !data.id || typeof data.ticket !== "string" || !data.ticket) return;
    if (data.state === "settled" || data.state === "saving" || data.state === "uncertain") changed(data);
  };
  localListeners.add(changed);
  channel?.addEventListener("message", receive);
  return () => {
    localListeners.delete(changed);
    channel?.removeEventListener("message", receive);
  };
}

function usePeerWrite(id?: string) {
  // A knowledge read can outlive a peer's save. Record pending tickets before
  // selection too, so switching away and back cannot clear an unknown outcome.
  const pending = useRef(new Map<string, Map<string, GrantWrite["state"]>>());
  const [notice, setNotice] = useState<GrantWrite>();
  useLayoutEffect(() => subscribeGrantWrites(data => {
    const tickets = pending.current.get(data.id) ?? new Map<string, GrantWrite["state"]>();
    if (data.state === "settled") tickets.delete(data.ticket);
    else tickets.set(data.ticket, data.state);
    if (tickets.size) pending.current.set(data.id, tickets);
    else pending.current.delete(data.id);
    if (id === data.id) setNotice({id, state: tickets.size === 0 ? "settled" :
      [...tickets.values()].includes("uncertain") ? "uncertain" : "saving"});
  }), [id]);
  return useMemo(() => {
    if (!id) return;
    const tickets = pending.current.get(id);
    if (tickets?.size) return {id, state: [...tickets.values()].includes("uncertain") ? "uncertain" : "saving"} as GrantWrite;
    return notice?.id === id && notice.state === "settled" ? notice : undefined;
  }, [id, notice]);
}

type GrantScope = { workspace_id: string; restore_epoch: string; recovery_requires_confirmation: boolean };
export function grantScopeHold(doc: DocumentDto, server: GrantScope | null | undefined): Hold | null {
  const access = doc.context_grant_access;
  if (access?.fenced) return {label:"恢复前的授权已停用，请新建上下文并重新授权。", fenced:true};
  if (!access || access.fenced !== false || !access.workspace_id || !/^(initial|[0-9a-f]{32})$/.test(access.restore_epoch) || server === null ||
      (server && (server.recovery_requires_confirmation || !server.workspace_id ||
        access.workspace_id !== server.workspace_id || access.restore_epoch !== server.restore_epoch))) return unknown;
  return null;
}

// A retained view can outlive the grant it once verified. Never replace the user's selection here.
export function useRetainedGrant(active: boolean, pin: DocumentDto | null, write?: GrantWrite, verifyOnBind = false): Hold | null {
  const workspace = useOptionalCoreWorkingState();
  const server = workspace?.server;
  const scopeHold = pin ? grantScopeHold(pin, server) : null;
  const peer = usePeerWrite(pin?.document_id);
  const previous = useRef({ active, pin: null as DocumentDto | null, write, peer });
  const [observation, setObservation] = useState<{ pin: DocumentDto; hold: Hold | null } | null>(null);
  const relevant = write?.id === pin?.document_id ? write : undefined;
  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { active: active && !scopeHold, pin, write: relevant, peer };
    if (!active || !pin || scopeHold || (relevant && relevant.state !== "settled") || (peer && peer.state !== "settled")) return;
    let sequence = 0;
    const verify = async () => {
      const epoch = ++sequence;
      setObservation({ pin, hold: checking });
      try {
        const doc = await coreCommand<DocumentDto>("document_get", { document_id: pin.document_id });
        if (epoch !== sequence) return;
        if (doc.document_id !== pin.document_id) throw new Error("授权读回身份不符");
        const editor = doc.editor_json as { attrs?: { archeaxis_context_grant?: unknown } };
        const grant = assertCoreDto<ContextGrantDto>("ContextGrantDto", editor?.attrs?.archeaxis_context_grant);
        const denied = grantScopeHold(doc, server);
        if (denied) {
          setObservation({ pin, hold: denied });
          return;
        }
        if (doc.version > pin.version && doc.content_sha256 && grant.state === "revoked") {
          const expected = structuredClone(pin.editor_json) as { attrs: { archeaxis_context_grant: ContextGrantDto } };
          expected.attrs.archeaxis_context_grant.state = "revoked";
          if (!sameReadingValue(expected, doc.editor_json)) throw new ContextSnapshotMismatch();
          setObservation({ pin, hold: { revoked: true, label: `已撤回（当前 v${doc.version}）` } });
          return;
        }
        if (grant.state !== "granted") throw new Error("当前授权状态不符");
        verifyContextSnapshot(pin, doc);
        if (!sameReadingValue(pin.editor_json, doc.editor_json) ||
            !sameReadingValue(pin.context_grant_access, doc.context_grant_access)) throw new ContextSnapshotMismatch();
        setObservation({ pin, hold: null });
      } catch (error) {
        if (epoch === sequence) setObservation({ pin, hold: { label: error instanceof ContextSnapshotMismatch ? error.message : unknown.label, error } });
      }
    };
    if ((verifyOnBind && prior.pin !== pin) || !prior.active || prior.peer !== peer || (prior.pin === pin && prior.write !== relevant)) void verify();
    window.addEventListener("focus", verify);
    const shown = () => { if (document.visibilityState === "visible") void verify(); };
    document.addEventListener("visibilitychange", shown);
    return () => {
      sequence++;
      window.removeEventListener("focus", verify);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [active, pin, relevant, peer, verifyOnBind, scopeHold?.label, server?.workspace_id, server?.restore_epoch]);
  if (!pin) return null;
  if (scopeHold) return scopeHold;
  if (relevant?.state === "uncertain" || peer?.state === "uncertain") return unknown;
  // A hidden view can still have an async launch waiting for configuration or a journal write.
  if (!active || relevant?.state === "saving" || peer?.state === "saving") return checking;
  return observation?.pin === pin ? observation.hold : verifyOnBind ? checking : null;
}
