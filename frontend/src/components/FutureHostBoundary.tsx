import { useCallback, useEffect, useReducer, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import type { WorkingView } from "../presentation/coreWorkingState";
import { useOptionalCoreWorkingStateSession } from "../presentation/useCoreWorkingState";
import type { DocumentDto, DocumentSummaryDto, SourceDto } from "../api/generated/core-contract";
import type { ResourceReadSlot, ReceiptReadSlot, WorkspaceSettingObservation } from "../presentation/existingExtensionReadSlot";
import { futureHostSlotsAt, reserveFutureHostSlot, type FutureHostAnchor, type FutureSlotKey, type FutureHostContext, type FutureHostObject, type HostScope, type FutureHostObjectKind } from "../presentation/futureHostSlot";
import { futureTitles } from "../spaces/futurePlanningPresentation";
import "./FutureHostBoundary.css";

const nonempty=(x:unknown):x is string=>typeof x==="string"&&x.trim().length>0;
const digest=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const sameScope=(a:HostScope|null,b:HostScope|null):a is HostScope=>!!a&&!!b&&a.workspaceId===b.workspaceId&&a.restoreEpoch===b.restoreEpoch;
export function observedWorkspace(view:WorkingView|null|undefined):HostScope|null {
  const s=view?.server;
  return s&&!s.recovery_requires_confirmation&&["ready","unsaved","saving"].includes(view.status)&&nonempty(s.workspace_id)&&nonempty(s.restore_epoch)
    ? {workspaceId:s.workspace_id,restoreEpoch:s.restore_epoch}:null;
}
export function responseWorkspace(value:{workspace_id?:unknown;restore_epoch?:unknown}|null|undefined):HostScope|null {
  return value&&nonempty(value.workspace_id)&&nonempty(value.restore_epoch)?{workspaceId:value.workspace_id,restoreEpoch:value.restore_epoch}:null;
}
type ReadStart=Readonly<{scope:HostScope|null;generation:number}>;
const subscribeEmpty=()=>()=>{};
/** Read-owner evidence, not a global directory or plugin registry. Call capture
 * BEFORE the owner's existing request, and remember ONLY its accepted readback.
 * A restore/invalidation or a different current scope rejects late evidence.
 * Weak keys are actual response objects; no content copies, no storage/IPC. */
export function useFutureHostReadBasis(){
  const session=useOptionalCoreWorkingStateSession();
  // The immutable workspace/epoch key avoids re-rendering every retained
  // business page upon unrelated local draft/reader-position publications.
  const scopeKey=useCallback(()=>{
    const scope=observedWorkspace(session?.getSnapshot());
    return scope?JSON.stringify([scope.workspaceId,scope.restoreEpoch]):"";
  },[session]);
  useSyncExternalStore(session?.subscribe??subscribeEmpty,scopeKey,scopeKey);
  const evidence=useRef(new WeakMap<object,HostScope>()),generation=useRef(0),paused=useRef(false);
  const [,refresh]=useReducer((n:number)=>n+1,0);
  useEffect(()=>{
    const invalidate=()=>{generation.current++;evidence.current=new WeakMap();refresh();};
    const start=()=>{paused.current=true;invalidate();};
    const finish=()=>{paused.current=false;invalidate();};
    window.addEventListener("workspace-invalidated",invalidate);
    window.addEventListener("workspace-restore-start",start);
    window.addEventListener("workspace-restore-finish",finish);
    return()=>{generation.current++;evidence.current=new WeakMap();window.removeEventListener("workspace-invalidated",invalidate);window.removeEventListener("workspace-restore-start",start);window.removeEventListener("workspace-restore-finish",finish);};
  },[]);
  const current=()=>paused.current?null:observedWorkspace(session?.getSnapshot());
  return {
    scope:current(),
    capture:():ReadStart=>({scope:current(),generation:generation.current}),
    remember:<T extends object>(value:T,start:ReadStart):T=>{
      if(start.generation===generation.current&&sameScope(start.scope,current()))evidence.current.set(value,start.scope);
      else evidence.current.delete(value);
      return value;
    },
    scopeOf:(value:object|null|undefined):HostScope|null=>value?evidence.current.get(value)??null:null,
  };
}
/** Object readbacks only. Never treat mutable draft fields as a saved version. */
export function fixedDocumentObject(kind:Extract<FutureHostObjectKind,"research-topic"|"document"|"ai-asset"|"handoff-reference">,
  value:Pick<DocumentDto,"document_id"|"version"|"content_sha256">|null|undefined):FutureHostObject|null{
  if(!value||!nonempty(value.document_id))return null;
  return {kind,id:value.document_id,version:Number.isSafeInteger(value.version)&&value.version>0&&digest(value.content_sha256)?
    {state:"fixed",revision:String(value.version),sha256:value.content_sha256}:{state:"not-read"}};
}
export function fixedSourceObject(kind:"source"|"exchange-source",value:SourceDto|null|undefined):FutureHostObject|null{
  if(!value||!nonempty(value.source_id))return null;
  return {kind,id:value.source_id,version:digest(value.source_revision)&&value.source_revision===value.sha256?
    {state:"fixed",revision:value.source_revision,sha256:value.sha256}:{state:"not-read"}};
}
/** A directory selection names a target, but not a newly verified fixed body. */
export function libraryDirectoryObject(value:SourceDto|DocumentSummaryDto|Pick<SourceDto,"source_id"|"source_revision"|"sha256">|null|undefined):FutureHostObject|null{
  if(!value)return null;
  if("document_id" in value)return nonempty(value.document_id)?{kind:"document",id:value.document_id,version:{state:"not-read"},
    readFacts:{kind:"directory",declaredRevision:String(value.version),declaredSha256:value.content_sha256}}:null;
  return nonempty(value.source_id)?{kind:"source",id:value.source_id,version:{state:"not-read"},
    readFacts:{kind:"directory",declaredRevision:value.source_revision,declaredSha256:value.sha256}}:null;
}
export function resourceHostObject(read:ResourceReadSlot|null):FutureHostObject|null{
  return read?{kind:"resource-entry",id:read.resourceKey,version:{state:"not-read"},readFacts:{kind:"resource-catalog",catalogVersionState:read.catalogVersionState,route:read.route}}:null;
}
export function receiptHostObject(read:ReceiptReadSlot|null):FutureHostObject|null{
  // Input/knowledge/model version fields are not a revision of the receipt.
  return read?.state==="historical"?{kind:"task-receipt",id:read.taskId,version:{state:"not-read"},readFacts:{kind:"historical-receipt",versions:read.versions}}:null;
}
export function settingsHostObject(value:HostScope|null,revision?:number):FutureHostObject|null{
  return value?{kind:"workspace-settings",id:value.workspaceId,version:typeof revision==="number"&&Number.isSafeInteger(revision)&&revision>=0?
    {state:"fixed",revision:String(revision)}:{state:"not-read"}}:null;
}

export type FutureHostBoundaryProps=Readonly<{
  page:string;anchor:FutureHostAnchor;active:boolean;scope:HostScope|null;object:FutureHostObject|null;objectScope:HostScope|null;
  /** Narrow a shared technical anchor to this object's specific task. */
  slot?:FutureSlotKey;
  workspaceSetting?:WorkspaceSettingObservation;
}>;
/** The canonical rendering seam. Currently all reserved slots are planned,
 * not integrated. No extension loading, registration, grant or requests.
 * A future reviewed implementation must use this same contextual boundary;
 * it has no authority to turn a permission observation into a grant. */
export function resolveFutureHostBoundary(props:FutureHostBoundaryProps,observedAtMs:number){
  if(!props.active)return [];
  const context:FutureHostContext={page:props.page,anchor:props.anchor,scope:props.scope,object:props.object,objectScope:props.objectScope,
    workspaceSetting:props.workspaceSetting,permission:{state:"not-read"},observedAtMs};
  return futureHostSlotsAt(context.page,context.anchor)
    .filter(({plan})=>props.slot===undefined||props.slot===plan.slot)
    .map(({plan})=>reserveFutureHostSlot(plan.slot,context)!);
}
/** Dialogs receive Escape during capture, before the focused disclosure bubbles. */
export function closeFutureHostPlans(event:KeyboardEvent|ReactKeyboardEvent<HTMLDetailsElement>){
  const key="nativeEvent" in event?event.nativeEvent:event;
  if(key.key!=="Escape"||key.isComposing||key.keyCode===229||event.defaultPrevented)return;
  const details=event.target instanceof Element?event.target.closest<HTMLDetailsElement>("details.future-host-plans[open]"):null;
  if(!details)return;
  event.preventDefault();event.stopPropagation();details.open=false;
  details.querySelector("summary")?.focus();
}
function revealDirectoryPlans(event:MouseEvent<HTMLElement>){
  const details=event.currentTarget.closest("details");
  if(!details||details.open||event.defaultPrevented)return;
  // Wait for the native summary toggle. Focus and selection stay on the trigger.
  requestAnimationFrame(()=>{
    const list=details.closest(".stitch-library-results");
    if(!details.isConnected||!details.open||!list)return;
    const rect=details.getBoundingClientRect(),bounds=list.getBoundingClientRect();
    if(rect.bottom>Math.min(bounds.bottom,window.innerHeight)||rect.top<Math.max(bounds.top,0))
      details.scrollIntoView({block:"nearest",inline:"nearest"});
  });
}
/** Display only public planning names at an already read, matching object.
 * The original reservation remains non-executable; unverified directory/receipt
 * versions are not upgraded or treated as fixed. P15 and the P19 privacy panel
 * already present the corresponding read-only plans in their own UI. */
export function FutureHostBoundary(props:FutureHostBoundaryProps){
  const reservations=resolveFutureHostBoundary(props,Date.now());
  if(props.page==="P15"||props.anchor==="settings.privacy")return null;
  const plans=reservations.filter(r=>r.contextState==="fixed-object"||
    (r.contextState==="version-unknown"&&props.object?.version.state==="not-read"&&
      ((props.page==="P02"&&props.object.readFacts?.kind==="directory")||
       (props.page==="P22"&&props.object.readFacts?.kind==="historical-receipt"))));
  if(!plans.length)return null;
  return <details className="future-host-plans" key={JSON.stringify([props.scope,props.object?.kind,props.object?.id,props.object?.version,props.anchor,props.slot])}
    onKeyDown={closeFutureHostPlans}>
    <summary onClick={props.page==="P02"?revealDirectoryPlans:undefined}>预留能力（未接入） · {plans.length} 项</summary>
    <ul>{plans.map(({contract})=><li key={contract.plan.id} data-future-host-plan={contract.plan.id}>{futureTitles[contract.plan.id]}</li>)}</ul>
    <p>此处仅说明计划位置。当前未接入、未授权、不可执行；接入条件请查看能力目录的未来规划。</p>
  </details>;
}
