import {useCallback, useEffect, useRef, useState, type RefObject} from "react";
import {organizeResource, previewResource, sameScope, type ResourcePin} from "../api/personalResources";
import type {CoreReadingPlaceSession, ReadingScope} from "./coreReadingPlace";
import type {SourceJourneyTarget} from "./sourceJourney";

// An accepted reader navigation is transient. Restored tabs, imports and background
// reads never acquire a ticket. It cannot be reconstructed from a source id or URL.
type Visit = {session:CoreReadingPlaceSession; scope:ReadingScope; pin:ResourcePin; done:boolean};
const visits = new WeakMap<SourceJourneyTarget,Visit>();
const documents = new WeakMap<object,Visit>();
const writes = new WeakMap<CoreReadingPlaceSession,Promise<void>>();
export const viewedEvent = "archeaxis-original-viewed";

export function explicitReaderTarget(target:SourceJourneyTarget, session:CoreReadingPlaceSession|null) {
  const scope=session?.getScope();
  if (!session || !scope || !target.source_id || target.sha256!==target.source_revision ||
      !/^[a-f0-9]{64}$/.test(target.sha256)) return target;
  const request={...target};
  visits.set(request,{session,scope,done:false,pin:{kind:"source",id:target.source_id,revision:target.source_revision}});
  return request;
}

type DocRef = {document_id:string;version:number};
type SavedDoc = DocRef & {content_sha256:string};
export function explicitDocumentTarget<T extends DocRef>(target:T, digest:string, session:CoreReadingPlaceSession|null) {
  const scope=session?.getScope();
  if(!session || !scope || !target.document_id || !Number.isSafeInteger(target.version) ||
     target.version<1 || !/^[a-f0-9]{64}$/.test(digest))return target;
  const request={...target};
  documents.set(request,{session,scope,done:false,
    pin:{kind:"document",id:target.document_id,revision:target.version+":"+digest}});
  return request;
}

// The reference outlet takes a defensive copy on acceptance. Pass on the
// same one-shot intent, never infer a visit from an embedded reference.
export function copyReaderReference<T extends object>(reference:T):T {
  const copy=structuredClone(reference);
  const visit=documents.get(reference);
  if(visit)documents.set(copy,visit);
  return copy;
}

// Serialize the read of the organizer revision and its CAS within this session.
// A lost receipt is not retried. The separate reading-place revision is never used.
function record(visit:Visit) {
  const {session,scope,pin}=visit;
  const task=(writes.get(session)??Promise.resolve()).then(async()=>{
    if(session.getScope()!==scope)return;
    const {item,revision}=await previewResource(scope,pin);
    if(session.getScope()!==scope || !item.current || item.library!=="materials" ||
       (pin.kind==="source" ? item.source_id!==pin.id || item.source_revision!==pin.revision :
        item.page!=="03" || item.version===null || !pin.revision.startsWith(item.version+":")) ||
       !item.permissions.read || !item.permissions.organize ||
       ["withdrawn","revoked","expired"].includes(item.status))return;
    const receipt=await organizeResource(scope,revision,{action:"viewed",pin});
    if(session.getScope()===scope && sameScope(scope,receipt))
      window.dispatchEvent(new CustomEvent(viewedEvent,{detail:scope}));
  });
  writes.set(session,task.catch(()=>{}));
  return task;
}

// Only consume an accepted pin after its own verified saved body, never
// a loading heading, retained editor, restored draft or neighboring preview.
export function useDisplayedDocument(surface:RefObject<HTMLElement|null>, request:object|undefined,
  shown:SavedDoc|null|undefined, session:CoreReadingPlaceSession|null|undefined, activationRevision?:number) {
  const visit=request && documents.get(request);
  const [missed,setMissed]=useState<Visit>();
  useEffect(()=>{
    const node=surface.current;
    if(!visit || visit.done || !node || !shown || !session || visit.session!==session ||
       visit.scope!==session.getScope() || visit.pin.id!==shown.document_id ||
       visit.pin.revision!==shown.version+":"+shown.content_sha256)return;
    let frame=0;
    const observe=()=>{
      if(visit.done || session.getScope()!==visit.scope || document.visibilityState==="hidden" ||
         !node.isConnected || node.closest('[hidden],[aria-hidden="true"],[inert]'))return;
      const body=node.querySelector('.document-editor-input .ProseMirror, .document-snapshot-text[aria-label="共享文档当前内容"], pre[data-fixed-reading]');
      if(!body?.getClientRects().length || body.closest('[hidden],[aria-hidden="true"],[inert]'))return;
      visit.done=true;
      stop();
      void record(visit).catch(()=>setMissed(visit));
    };
    const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(observe);};
    const changes=new MutationObserver(schedule);
    changes.observe(node,{childList:true,subtree:true});
    document.addEventListener("visibilitychange",schedule);
    schedule();
    function stop(){
      cancelAnimationFrame(frame);changes.disconnect();
      document.removeEventListener("visibilitychange",schedule);
    }
    return stop;
  },[surface,visit,shown,session,activationRevision]);
  return !!visit && missed===visit;
}

type Draw = {bytes:Uint8Array;page:number};
export function useOriginalView(target:SourceJourneyTarget|undefined, active:boolean,
  session:CoreReadingPlaceSession|undefined, bytes:Uint8Array|null, pdf:boolean, activationRevision?:number) {
  const surface=useRef<HTMLElement>(null);
  const visit=target && visits.get(target);
  const [verified,setVerified]=useState<{visit:Visit;bytes:Uint8Array}>();
  const [paint,setPaint]=useState<Draw>();
  const [missed,setMissed]=useState<Visit>();
  const onRendered=useCallback((bytes:Uint8Array,page:number)=>setPaint({bytes,page}),[]);
  useEffect(()=>{
    // A parked workspace can outlive a large PDF.
    setPaint(last=>last?.bytes===bytes ? last : undefined);
    setVerified(last=>last?.bytes===bytes ? last : undefined);
  },[bytes]);
  function confirmed(request:SourceJourneyTarget, data:Uint8Array) {
    const ticket=visits.get(request);
    if(ticket && !ticket.done)setVerified({visit:ticket,bytes:data});
  }

  useEffect(()=>{
    const node=surface.current;
    if(!node || !active || !visit || !session || visit.session!==session || visit.done ||
       verified?.visit!==visit || verified.bytes!==bytes || !bytes || !target ||
       visit.pin.id!==target.source_id || visit.pin.revision!==target.source_revision ||
       visit.scope!==session.getScope())return;
    // PdfReader fires only for a committed, current draw, including the fixed page count check.
    if(pdf && (paint?.bytes!==bytes || (target.pdfPage!==undefined && paint.page!==target.pdfPage)))return;
    let frame=0;
    const observe=()=>{
      if(visit.done || document.visibilityState==="hidden" || session.getScope()!==visit.scope ||
         !node.isConnected || node.closest('[hidden],[aria-hidden="true"],[inert]'))return;
      const rendered=pdf ? node.querySelector(".pdf-reader canvas:not([hidden])")
        : node.querySelector(".cue-reader [role=list]") ??
          node.querySelector("pre[data-context-native], pre[data-subtitles], pre[data-linked-original], .reader-located-cell, .canvas-document-preview h4, img.original-derived-image, video, audio");
      if(!rendered || !rendered.getClientRects().length ||
         (rendered instanceof HTMLImageElement && (!rendered.complete || !rendered.naturalWidth)) ||
         (rendered instanceof HTMLMediaElement && (rendered.readyState<1 || rendered.error)))return;
      visit.done=true;
      stop();
      void record(visit).catch(()=>setMissed(visit));
    };
    const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(observe);};
    schedule();
    // Late image decode, player metadata and verified canvas content are separate from byte verification.
    const changes=new MutationObserver(schedule);
    if(node.querySelector(".canvas-document-preview"))changes.observe(node,{childList:true,subtree:true});
    node.addEventListener("load",schedule,true);
    node.addEventListener("loadedmetadata",schedule,true);
    document.addEventListener("visibilitychange",schedule);
    function stop(){
      cancelAnimationFrame(frame);changes.disconnect();
      node?.removeEventListener("load",schedule,true);
      node?.removeEventListener("loadedmetadata",schedule,true);
      document.removeEventListener("visibilitychange",schedule);
    }
    return stop;
  },[active,visit,target,session,verified,bytes,pdf,paint,activationRevision]);

  return {visit,surface,confirmed,onRendered,missed:!!visit && missed===visit};
}
