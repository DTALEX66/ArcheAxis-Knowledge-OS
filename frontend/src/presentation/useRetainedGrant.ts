import { useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { assertCoreDto, type ContextGrantDto, type DocumentDto } from "../api/generated/core-contract";
import { ContextSnapshotMismatch, verifyContextSnapshot } from "./contextSnapshot";

export type GrantWrite = { id: string; state: "saving" | "uncertain" | "settled" };
type Hold = { label: string; error?: unknown };
const checking = { label: "正在核对授权…" };
const unknown = { label: "授权待核对，暂不可用" };

// A retained view can outlive the grant it once verified. Never replace the user's selection here.
export function useRetainedGrant(active: boolean, pin: DocumentDto | null, write?: GrantWrite): Hold | null {
  const previous = useRef({ active, pin, write });
  const [observation, setObservation] = useState<{ pin: DocumentDto; hold: Hold | null } | null>(null);
  const relevant = write?.id === pin?.document_id ? write : undefined;
  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { active, pin, write: relevant };
    if (!active || !pin || (relevant && relevant.state !== "settled")) return;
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
        if (doc.version > pin.version && doc.content_sha256 && grant.state === "revoked") {
          setObservation({ pin, hold: { label: `已撤回（当前 v${doc.version}）` } });
          return;
        }
        if (grant.state !== "granted") throw new Error("当前授权状态不符");
        verifyContextSnapshot(pin, doc);
        setObservation({ pin, hold: null });
      } catch (error) {
        if (epoch === sequence) setObservation({ pin, hold: { label: error instanceof ContextSnapshotMismatch ? error.message : unknown.label, error } });
      }
    };
    if (!prior.active || (prior.pin === pin && prior.write !== relevant)) void verify();
    window.addEventListener("focus", verify);
    return () => { sequence++; window.removeEventListener("focus", verify); };
  }, [active, pin, relevant]);
  if (!pin) return null;
  if (relevant?.state === "uncertain") return unknown;
  if (relevant?.state === "saving") return checking;
  return observation?.pin === pin ? observation.hold : null;
}
