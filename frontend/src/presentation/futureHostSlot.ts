import { FUTURE_SLOTS, type FutureSlot } from "../api/generated/future-slot-projection";
import type { WorkspaceSettingObservation } from "./existingExtensionReadSlot";

/** Static object-tool reservation. The generated plan is the sole authority
 * for slot ID, primary page and scope description. This binding only names
 * its existing host region and the kinds of context that region can supply.
 * No plugin registry, renderer, dynamic component, command or grant exists here. */
export type FutureSlotKey = FutureSlot["slot"];
export type FutureHostAnchor =
  | "research.publicLookup" | "research.notes" | "research.evidence" | "research.tools"
  | "library.originalInspector" | "ai.assetInspector" | "settings.models" | "settings.privacy"
  | "settings.resourceInspector" | "ai.taskInspector" | "handoff.fixedReference" | "exchange.directionInspector";
export type FutureHostObjectKind =
  | "research-topic" | "document" | "source" | "knowledge" | "ai-asset"
  | "workspace-settings" | "resource-entry" | "task-receipt" | "handoff-reference" | "exchange-source";
type BindingRule = { readonly anchor: FutureHostAnchor; readonly accepts: readonly FutureHostObjectKind[] };
const bindings = {
  "research.sourceProvider": {anchor:"research.publicLookup",accepts:["research-topic","source","document"]},
  "research.methodRecord": {anchor:"research.notes",accepts:["research-topic","document"]},
  "research.citationBridge": {anchor:"research.evidence",accepts:["research-topic","source","document"]},
  "research.agentTask": {anchor:"research.tools",accepts:["research-topic","document","knowledge"]},
  "research.benchmarkSuite": {anchor:"research.tools",accepts:["research-topic","document"]},
  "research.reviewProtocol": {anchor:"research.evidence",accepts:["research-topic","document"]},
  "graph.relationInspector": {anchor:"research.tools",accepts:["research-topic","document","knowledge"]},
  "graph.incrementalIndex": {anchor:"research.tools",accepts:["research-topic","document"]},
  "research.simulationAdapter": {anchor:"research.notes",accepts:["research-topic","document"]},
  "library.snapshotReader": {anchor:"library.originalInspector",accepts:["source","document"]},
  "ai.memoryAdapter": {anchor:"ai.assetInspector",accepts:["ai-asset","knowledge","document"]},
  "ai.scopeConflictInspector": {anchor:"ai.assetInspector",accepts:["ai-asset"]},
  "settings.trainingExperiment": {anchor:"settings.models",accepts:["workspace-settings"]},
  "settings.providerBudget": {anchor:"settings.models",accepts:["workspace-settings"]},
  "settings.egressPolicy": {anchor:"settings.privacy",accepts:["workspace-settings"]},
  "exchange.syncAdapter": {anchor:"handoff.fixedReference",accepts:["handoff-reference"]},
  "job.receiptView": {anchor:"ai.taskInspector",accepts:["task-receipt"]},
  "settings.extensionRegistry": {anchor:"settings.resourceInspector",accepts:["resource-entry"]},
  "content.staticRenderer": {anchor:"handoff.fixedReference",accepts:["handoff-reference"]},
  "settings.apiAdapter": {anchor:"settings.resourceInspector",accepts:["resource-entry"]},
  "settings.cliAdapter": {anchor:"settings.resourceInspector",accepts:["resource-entry"]},
  "settings.sdkAdapter": {anchor:"settings.resourceInspector",accepts:["resource-entry"]},
  "settings.mcpAdapter": {anchor:"settings.resourceInspector",accepts:["resource-entry"]},
  "exchange.orchestrationHandoff": {anchor:"handoff.fixedReference",accepts:["handoff-reference"]},
  "exchange.lossReport": {anchor:"exchange.directionInspector",accepts:["exchange-source","document"]},
  "settings.installLifecycle": {anchor:"settings.resourceInspector",accepts:["resource-entry"]},
} as const satisfies Record<FutureSlotKey, BindingRule>;

export type FutureHostContract = Readonly<{plan:FutureSlot;binding:BindingRule}>;
export function futureHostContract(slot: string): FutureHostContract | undefined {
  const plan=FUTURE_SLOTS.find(item=>item.slot===slot);
  return plan?{plan,binding:bindings[plan.slot]}:undefined;
}
/** Canonical primary host only; cross-reference entry points stay links to
 * existing workflows, never duplicate extension instances. P17/P18 return []. */
export function futureHostSlotsAt(page:string,anchor:FutureHostAnchor): readonly FutureHostContract[] {
  return FUTURE_SLOTS.filter(plan=>plan.landing_page===page&&bindings[plan.slot].anchor===anchor)
    .map(plan=>({plan,binding:bindings[plan.slot]}));
}

export type HostVersionObservation =
  | {readonly state:"not-read"|"stale"|"unavailable"}
  | {readonly state:"fixed";readonly revision:string;readonly sha256?:string};
export type FutureHostReadFacts =
  | Readonly<{kind:"directory";declaredRevision:string;declaredSha256?:string}>
  | Readonly<{kind:"resource-catalog";catalogVersionState:string;route:string|null}>
  | Readonly<{kind:"historical-receipt";versions:Readonly<{knowledge_version:string|null;model_version:string;method_version:string|null;tool_version:string|null;retest_of:string|null}>}>
  | Readonly<{kind:"local-reference";authority:"LOCAL_HUMAN_READ_ONLY"}>;
export type FutureHostObject =
  Readonly<{kind:FutureHostObjectKind;id:string;version:HostVersionObservation;readFacts?:FutureHostReadFacts}>;
export type HostScope = Readonly<{workspaceId:string;restoreEpoch:string}>;
/** An observation transported by the original owning work surface, not the
 * Core authorization contract. A current workspace enable switch or historical
 * successful receipt is explicitly insufficient to grant any action. */
export type FutureHostPermission =
  | {readonly state:"not-read"|"unknown"|"denied"|"revoked"|"expired"}
  | {readonly state:"observed-scope";readonly grantId:string;readonly scope:HostScope;
      readonly objectKind:FutureHostObjectKind;readonly objectId:string;readonly revision:string;
      readonly sha256?:string;readonly allowedSlots:readonly FutureSlotKey[];readonly expiresAtMs:number|null};
export type FutureHostContext = Readonly<{
  page:string;anchor:FutureHostAnchor;scope:HostScope|null;object:FutureHostObject|null;
  /** Scope witnessed by the owning read, independently of today's workspace. */
  objectScope:HostScope|null;
  permission:FutureHostPermission;
  /** Reuses the existing read-side projection; never a permission. */
  workspaceSetting?:WorkspaceSettingObservation;
  /** Use the actual observation clock; no background lookup or hidden request. */
  observedAtMs:number;
}>;
type ContextState =
  "wrong-host"|"no-object"|"wrong-object"|"scope-unknown"|"scope-unbound"|"scope-stale"|"version-unknown"|"version-stale"|"version-unavailable"|"fixed-object";
type PermissionObservation = "not-read"|"unknown"|"denied"|"revoked"|"expired"|"different-scope"|"matching-observation";
export type FutureHostReservation = Readonly<{
  contract:FutureHostContract;contextState:ContextState;permissionObservation:PermissionObservation;
  workspaceSetting:WorkspaceSettingObservation;
  lifecycle:"planned-not-integrated";installed:false;enabled:false;authorized:false;
  uiActionAllowed:false;renderSlot:false;fallback:"existing-business-surface";
}>;
const nonEmpty=(value: unknown):value is string=>typeof value==="string"&&value.trim().length>0;
function contextState(contract:FutureHostContract,c:FutureHostContext): ContextState {
  if(c.page!==contract.plan.landing_page||c.anchor!==contract.binding.anchor)return "wrong-host";
  if(!c.scope||!nonEmpty(c.scope.workspaceId)||!nonEmpty(c.scope.restoreEpoch))return "scope-unknown";
  if(!c.object||!nonEmpty(c.object.id))return "no-object";
  if(!contract.binding.accepts.includes(c.object.kind))return "wrong-object";
  if(!c.objectScope)return "scope-unbound";
  if(c.objectScope.workspaceId!==c.scope.workspaceId||c.objectScope.restoreEpoch!==c.scope.restoreEpoch)return "scope-stale";
  const v=c.object.version;
  if(v.state==="stale")return "version-stale";
  if(v.state==="unavailable")return "version-unavailable";
  // Document/source/asset and portable references already have immutable
  // bytes in their real contracts. A numeric version alone is not enough.
  const requiresDigest=["research-topic","document","source","ai-asset","handoff-reference","exchange-source"].includes(c.object.kind);
  if(v.state!=="fixed"||!nonEmpty(v.revision)||(requiresDigest&&!v.sha256)||(v.sha256!==undefined&&!/^[a-f0-9]{64}$/i.test(v.sha256)))return "version-unknown";
  return "fixed-object";
}
function permissionObservation(contract:FutureHostContract,c:FutureHostContext,state:ContextState): PermissionObservation {
  const p=c.permission;
  if(p.state!=="observed-scope")return p.state;
  const scope=c.scope,object=c.object;
  if(state!=="fixed-object"||!scope||!object||object.version.state!=="fixed"||!nonEmpty(p.grantId)||
    p.scope.workspaceId!==scope.workspaceId||p.scope.restoreEpoch!==scope.restoreEpoch||
    p.objectKind!==object.kind||p.objectId!==object.id||p.revision!==object.version.revision||
    p.sha256!==object.version.sha256||!p.allowedSlots.includes(contract.plan.slot))return "different-scope";
  if(!Number.isFinite(c.observedAtMs)||(p.expiresAtMs!==null&&(!Number.isFinite(p.expiresAtMs)||p.expiresAtMs<=c.observedAtMs)))return "expired";
  return "matching-observation";
}
/** A future interface is currently a reservation only, independent of the
 * apparent quality of a local grant/read receipt. Never mount empty DOM,
 * execute an operation, choose a provider, or infer a Core lifecycle state. */
export function reserveFutureHostSlot(slot:string,c:FutureHostContext): FutureHostReservation | undefined {
  const contract=futureHostContract(slot);if(!contract)return undefined;
  const state=contextState(contract,c);
  return {contract,contextState:state,permissionObservation:permissionObservation(contract,c,state),
    workspaceSetting:c.scope&&c.objectScope&&c.scope.workspaceId===c.objectScope.workspaceId&&c.scope.restoreEpoch===c.objectScope.restoreEpoch?c.workspaceSetting??"unknown":"unknown",lifecycle:"planned-not-integrated",
    installed:false,enabled:false,authorized:false,uiActionAllowed:false,renderSlot:false,fallback:"existing-business-surface"};
}
