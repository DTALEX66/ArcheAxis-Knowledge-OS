import { createContext, useContext } from "react";
import { parseResearchOrigin, type ResearchOrigin } from "./sourceJourney";
import type { ResourceItem, ResourcePin, ResourceScope } from "../api/personalResources";
import type { DocumentSummaryDto, MachineRubricSnapshotDto } from "../api/generated/core-contract";

// One accepted departure in this workspace. Never put a referring object in
// browser history, a persisted scene, the layout registry or a document draft.
export type RubricResourceLanding = {kind:"rubric";page:"14";pin:MachineRubricSnapshotDto;updatedAt:string|null;basis?:{workspace_id:string;restore_epoch:string}};
export type RecordSummaryRequest = {
  kind:"record-summary"; pin:ResourcePin; basis?:ResourceScope;
} & ({page:"05";category:"experiment"} | {page:"06";category:"activity"} | {page:"13";category:"authorization"});

// These records have a dedicated, bounded reader. The general document
// viewer cannot enforce question visibility or distinguish a grant from text.
export const dedicatedRecord = (item:ResourceItem) =>
  ["authorization","rubric","question","outline","plan"].includes(item.category);

export type ResourceLanding =
  | RecordSummaryRequest
  | RubricResourceLanding
  | { kind:"research-result"; page:"05"; id:string; source:string|null; anchor?:string; origin:ResearchOrigin }
  | { kind:"document"; page:string; row:DocumentSummaryDto; category:string }
  | { kind:"course"; page:"07"; courseId:string; artifactId:string }
  | { kind:"review"; page:"06"; itemKey:string; assessment?:string; knowledge?:string }
  | { kind:"teaching"; page:string; recordId:string; hash:string }
  | { kind:"knowledge"; page:"02"; id:string; source:string|null; anchor?:string }
  | { kind:"section"; page:string };
export type AssetVisit = { destination:string; trigger:HTMLElement|null; landing?:ResourceLanding };
export const PersonalAssetVisit = createContext<{
  visit?: AssetVisit;
  record: (visit: AssetVisit) => void;
} | null>(null);

export function useResourceLanding(page?:string) {
  const visit=useContext(PersonalAssetVisit)?.visit;
  return page && visit?.destination===page ? visit.landing : undefined;
}
const hash=(value:string)=>/^[a-f0-9]{64}$/.test(value);
const id=(value:unknown):value is string=>typeof value==="string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,255}$/.test(value);
const validKey=(value:unknown):value is string=>typeof value==="string" && !!value.trim() && value.length<=1024 && !/[\x00-\x1f\x7f]/.test(value);

// Core rechecks the pin before this user action. Only supply locators to an
// existing owner that can verify the same immutable identity on its own read.
export function resourceLanding(item:ResourceItem):ResourceLanding | undefined {
  const {pin,page,category,version,status}=item;
  if (!item.current || status==="historical" || !validKey(pin.id) || !validKey(pin.revision) ||
      !["02","03","04","05","06","07","08","09","10","11","12","13","14","21"].includes(page)) return;
  // Machine rubrics have an existing immutable owner in P14. Never send a
  // malformed/misclassified or inaccessible rubric to a generic page.
  if(category==="rubric"){
    if(page!=="14"||item.library!=="ai"||item.permissions?.read!==true||pin.kind!=="document"||
       !id(pin.id)||version===null||!Number.isSafeInteger(version)||version<1||
       item.source_id!==null||item.source_revision!==null||["withdrawn","revoked","expired"].includes(status))return;
    const digest=pin.revision.slice(String(version).length+1);
    if(!hash(digest)||pin.revision!==String(version)+":"+digest)return;
    return {kind:"rubric",page:"14",pin:{document_id:pin.id,version,content_sha256:digest},
      updatedAt:typeof item.updated_at==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(item.updated_at)?item.updated_at:null};
  }
  const loc=item.locator && typeof item.locator==="object" && !Array.isArray(item.locator) ? item.locator as Record<string,unknown> : {};
  if(category==="result" && page==="05") {
    if(item.library!=="research" || !item.permissions?.read || pin.kind!=="knowledge" || pin.id!==pin.revision ||
      !id(pin.id) || ["revoked","withdrawn","expired"].includes(status))return;
    if(loc.research_origin!==undefined){
      const origin=parseResearchOrigin(loc.research_origin);
      if(!origin || (loc.anchor_id!==undefined && !validKey(loc.anchor_id)))return;
      return {kind:"research-result",page:"05",id:pin.id,origin,source:item.source_id,
        anchor:validKey(loc.anchor_id)?loc.anchor_id:undefined};
    }
  }
  if (category==="experiment" || pin.kind==="experiment") {
    if(category!=="experiment" || pin.kind!=="experiment" || page!=="05" || item.library!=="research" ||
      !/^[a-zA-Z0-9_.-]{1,128}$/.test(pin.id) || !item.permissions?.read) return;
    const prefix = version===null ? "definition:" : String(version)+":";
    if(version===null ? status!=="saved" : status!=="recorded" || !Number.isSafeInteger(version) || version<1)return;
    if(pin.revision.startsWith(prefix) && hash(pin.revision.slice(prefix.length)))
      return {kind:"record-summary",page,category,pin};
    return;
  }
  if (category==="activity" || pin.kind==="activity") {
    if(category==="activity" && pin.kind==="activity" && page==="06" && item.library==="learning" &&
      item.permissions?.read && version===null && hash(pin.revision) && status!=="withdrawn")
      return {kind:"record-summary",page,category,pin};
    return;
  }
  if (pin.kind==="document") {
    if (version===null || !Number.isSafeInteger(version) || version<1) return;
    const digest=pin.revision.slice(String(version).length+1);
    if (!hash(digest) || pin.revision!==String(version)+":"+digest) return;
    // Native-lesson artifacts also use "courseware". This branch accepts
    // only Core's saved PPTX documents and recorded classroom candidates.
    if (category==="authorization") {
      if(page!=="13" || item.library!=="ai" || !item.permissions?.read || !id(pin.id) ||
        !["candidate","granted","revoked","expired","unknown"].includes(status))return;
      return {kind:"record-summary",page,category,pin};
    }
    if (["classroom","courseware","outline","question","plan"].includes(category)) {
      const owner=category==="question" || category==="plan" ? "06" : "07";
      const state=category==="classroom" || category==="outline" ? "candidate" : "saved";
      if(page!==owner || item.library!=="learning" || !item.permissions?.read || !id(pin.id) || status!==state)return;
    }
    if (page==="03" || (page==="04" && category==="graph") || (page==="05" && category==="research") ||
        (page==="21" && category==="canvas") ||
        (page==="13" && ["rule","knowledge_package","context_package","memory","skill","experience"].includes(category) &&
          !["expired","withdrawn","revoked"].includes(status)) ||
        (page==="07" && ["course","classroom","courseware","outline"].includes(category)) ||
        (page==="06" && ["progress","plan","question"].includes(category))) {
      return {kind:"document",page,category,row:{document_id:pin.id,version,content_sha256:digest,
        title:item.title,source_id:item.source_id,source_revision:item.source_revision}};
    }
  }
  if (page==="07" && (pin.kind==="course" || pin.kind==="artifact") && hash(pin.revision) &&
      status!=="stale" && loc.renderer==="native-lesson") {
    const courseId=pin.kind==="course"?pin.id:loc.course_id;
    const artifactId=pin.kind==="course"?loc.artifact_id:pin.id;
    const linked=item.relations.some(p=>hash(p.revision) && (pin.kind==="course"
      ? p.kind==="artifact" && p.id===artifactId : p.kind==="course" && p.id===courseId));
    if(linked && id(courseId) && id(artifactId)) return {kind:"course",page,courseId,artifactId};
  }
  if (page==="06" && pin.kind==="assessment" && validKey(loc.item_key) && hash(pin.revision)) {
    const anchors=item.relations.filter(p=>p.kind==="knowledge" && p.id===p.revision);
    if (anchors.length===1) return {kind:"review",page,itemKey:loc.item_key,assessment:pin.id,knowledge:anchors[0].id};
  }
  if (page==="06" && pin.kind==="card" && hash(pin.revision)) {
    const tests=item.relations.filter(p=>p.kind==="assessment");
    if (!tests.length) return {kind:"review",page,itemKey:pin.id};
    const knowledge=item.relations.filter(p=>p.kind==="knowledge");
    if (tests.length===1 && validKey(tests[0].id) && knowledge.length===1 &&
        validKey(knowledge[0].id) && knowledge[0].id===knowledge[0].revision)
      return {kind:"review",page,itemKey:pin.id,assessment:tests[0].id,knowledge:knowledge[0].id};
  }
  if (pin.kind==="teaching" && ["08","09","10","11","12"].includes(page) && hash(pin.revision))
    return {kind:"teaching",page,recordId:pin.id,hash:pin.revision};
  if (pin.kind==="knowledge" && page==="02" && pin.id===pin.revision)
    return {kind:"knowledge",page,id:pin.id,source:item.source_id,anchor:validKey(loc.anchor_id)?loc.anchor_id:undefined};
  return {kind:"section",page};
}
