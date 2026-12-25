import { hasConfirmedCapabilitySetting, type CapabilityHandshake } from "../api/capabilitySettings";
import type { ResourceEntry } from "../api/generated/resource-catalog";
import type { MachineTaskRowDto } from "../api/generated/core-contract";

/** Presentation only. The existing Core response remains the authority. */
export type CapabilityReadObservation =
  | { state: "not_read" | "reading" | "failed" }
  | { state: "read"; rows: readonly CapabilityHandshake[] };

export type WorkspaceSettingObservation = "confirmed-enabled" | "confirmed-disabled" | "unknown";
export function workspaceSettingObservation(row?: CapabilityHandshake): WorkspaceSettingObservation {
  if (!hasConfirmedCapabilitySetting(row)) return "unknown";
  return row.enabled ? "confirmed-enabled" : "confirmed-disabled";
}
export type ResourceReadSlot = {
  resourceKey: string; route: string | null; catalogVersionState: string;
  state: "not-read" | "reading" | "read-failed" | "unregistered" | "not-observed" | "ambiguous" | "observed";
  setting: WorkspaceSettingObservation; health: string | undefined;
};
export function projectResourceReadSlot(entry: Pick<ResourceEntry, "stable_key" | "declared_runtime_route" | "qualification">, read: CapabilityReadObservation): ResourceReadSlot {
  const route = typeof entry.declared_runtime_route === "string" && entry.declared_runtime_route.length ? entry.declared_runtime_route : null;
  const base = {resourceKey: entry.stable_key, route, catalogVersionState: entry.qualification.evidence.version.state,
    setting: "unknown" as const, health: undefined};
  if (!route) return {...base, state: "unregistered"};
  if (read.state !== "read") return {...base, state: read.state === "failed" ? "read-failed" : read.state === "reading" ? "reading" : "not-read"};
  const matches = read.rows.filter(row => row.capability === route);
  if (!matches.length) return {...base, state:"not-observed"};
  if (matches.length !== 1) return {...base, state:"ambiguous"};
  const row=matches[0];
  return {...base,state:"observed",setting:workspaceSettingObservation(row),health:typeof row.health==="string"?row.health:undefined};
}

const receiptIdentityFields = ["task_id","conditions","knowledge_version","method_version","tool_version","model_version","scope","outcome","failure","retest_of"] as const;
export type ReceiptIdentity = Pick<MachineTaskRowDto, typeof receiptIdentityFields[number]>;
function objectRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
/** Do not infer current access from a historical receipt, including success. */
export function verifiedReceiptIdentity(value: unknown): value is ReceiptIdentity & Record<string, unknown> {
  if (!objectRecord(value)) return false;
  if (!["task_id","conditions","model_version","scope"].every(key=>typeof value[key]==="string")) return false;
  if (!(value.task_id as string).length || !(value.scope as string).length) return false;
  if (!["succeeded","failed","unmeasured"].includes(String(value.outcome)) || typeof value.outcome!=="string") return false;
  return ["knowledge_version","method_version","tool_version","failure","retest_of"].every(key=>value[key]===null || typeof value[key]==="string");
}
type ReceiptVersions=Pick<ReceiptIdentity,"knowledge_version"|"model_version"|"method_version"|"tool_version"|"retest_of">;
export type ReceiptReadSlot =
  | {state:"unconfirmed"; currentAuthorization:"not-read"}
  | {state:"historical"; currentAuthorization:"not-read"; taskId:string; outcome:ReceiptIdentity["outcome"]; versions:ReceiptVersions};
export function projectReceiptReadSlot(row:ReceiptIdentity, proof:unknown): ReceiptReadSlot {
  if (!verifiedReceiptIdentity(row) || !verifiedReceiptIdentity(proof) || receiptIdentityFields.some(key=>row[key]!==proof[key]))
    return {state:"unconfirmed", currentAuthorization:"not-read"};
  return {state:"historical",currentAuthorization:"not-read",taskId:row.task_id,outcome:row.outcome,versions:{
    knowledge_version:row.knowledge_version,model_version:row.model_version,method_version:row.method_version,
    tool_version:row.tool_version,retest_of:row.retest_of
  }};
}
