import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto } from "../api/generated/core-contract";
import { object, pinnedDocument } from "../presentation/exchangeProof";
import type { ObjectReference } from "../api/generated/research-contract";
import type { CourseDocumentPin, StoredCourseImport } from "../presentation/importedCourseStorage";
import type { StoredVisualPptxCourse } from "../presentation/visualPptxCourse";
import type { InteractiveSceneTarget, SceneResume } from "../presentation/openMaicSceneReader";
import { fixedPageRecoveryLabel, fixedSourceOpenTarget, projectCoreReading, type SavedReading } from "../presentation/readingPlace";
import { projectWorkbenchResume } from "../presentation/workbenchResume";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { useCoreReadingPlace } from "../presentation/useCoreReadingPlace";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import type { LearningStart } from "./CanonicalLearningSpace";

// Both players use the same title prefix. Verify identity before loading the
// selected player so a scene does not need the external archive importers.
async function readPosition(pin: CourseDocumentPin, workspace: string) {
  const raw = pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id:pin.document_id}),pin.document_id);
  if (raw.version !== pin.version || raw.content_sha256 !== pin.content_sha256) throw new Error("课程位置已变化。");
  if ("archeaxis_scene_position" in object(object(raw.editor_json).attrs)) {
    const { readSceneResume } = await import("../presentation/openMaicSceneReader");
    return readSceneResume(raw, workspace);
  }
  const { readSavedCoursePosition } = await import("../presentation/importedCourseStorage");
  return readSavedCoursePosition(pin,workspace,raw);
}
type Position = Awaited<ReturnType<typeof readPosition>>;
type OpenCourse = { scope: string; page: string } & (
  { stored: StoredCourseImport; pin?: CourseDocumentPin } | { visual: StoredVisualPptxCourse; pin: CourseDocumentPin }
  | { scene: CourseDocumentPin; sourcePin?: CourseDocumentPin; resume?: SceneResume }
);
type Catalog = { key: string; courses: DocumentSummaryDto[]; positions: DocumentSummaryDto[]; scenes: DocumentSummaryDto[]; more: boolean;
  position?: Position; reading?: SavedReading; error?: string };

const externalPrefix = "外部课程候选 · ";
const positionPrefix = "课程阅读位置 · ";

// List titles are hints, not proof. Opening a suggestion always goes through
// Core and the existing course/original verifier. Never pick one of several pins.
export function useLearningStart({ enabled, page, activation, hasCourses, onOpenPage, onReadSource, onOpenReference }: {
  enabled: boolean; page: string; activation?: number; hasCourses: boolean; onOpenPage?: (id:string)=>void;
  onReadSource?: (target:SourceJourneyTarget)=>boolean; onOpenReference?: (reference:ObjectReference, sha:string)=>void;
}) {
  const working = useOptionalCoreWorkingState();
  const reading = useCoreReadingPlace();
  const snapshot = reading?.phase === "ready" ? reading.snapshot : undefined;
  const workspace = working?.server?.workspace_id;
  const snapshotScopeMatches=!!snapshot && !!workspace && snapshot.workspace_id===workspace &&
    snapshot.restore_epoch===working?.server?.restore_epoch;
  const allowed = enabled && !!workspace && !working?.server?.recovery_requires_confirmation && working?.status !== "blocked";
  const scope = JSON.stringify([workspace, working?.server?.restore_epoch]);
  const [revision, refresh] = useState(0);
  const [pages, setPages] = useState(1);
  const key = JSON.stringify([scope, page, activation, revision, pages, snapshot?.workspace_id, snapshot?.restore_epoch, snapshot?.revision, reading?.phase]);
  const [data, setData] = useState<Catalog>();
  const [selected, select] = useState<OpenCourse>();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const request = useRef(0);

  useEffect(() => {
    const epoch = ++request.current;
    setOpening(false); setOpenError("");
    if (!allowed) return;
    const result: Catalog = { key, courses: [], positions: [], scenes: [], more: false };
    void (async () => {
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (let n = 0; n < pages; n++) {
        const list: DocumentsListDto = await coreCommand("documents_list", cursor ? { cursor } : {});
        if (epoch !== request.current) return;
        if (!Array.isArray(list.documents) || list.documents.some(row => !row.document_id || typeof row.title !== "string" || seen.has(row.document_id))) throw Error();
        for (const row of list.documents) {
          seen.add(row.document_id);
          if (row.title.startsWith(externalPrefix)) result.courses.push(row);
          if (row.title.startsWith(positionPrefix)) result.positions.push(row);
          if (row.title.startsWith("OpenMAIC candidate · ")) result.scenes.push(row);
        }
        cursor = list.next_cursor;
        if (cursor === null) break;
        if (!cursor || typeof cursor !== "string") throw Error();
      }
      result.more = cursor !== null;
      if (page === "06") {
        if (result.positions.length === 1 && !result.more) {
          result.position = await readPosition(result.positions[0], workspace);
        } else if (!result.positions.length && snapshotScopeMatches && snapshot) result.reading = await projectCoreReading(snapshot);
      }
      if (request.current === epoch) setData(result);
    })().catch(() => {
      if (request.current === epoch) setData({ ...result, error: result.positions.length ?
        "无法确认原课或课时位置，已保留原记录。" : "暂时无法读取课程记录。" });
    });
    return () => { ++request.current; };
  }, [allowed, key, workspace, page, pages, snapshot, snapshotScopeMatches]);

  function reload() { refresh(n => n + 1); void reading?.session.refresh(); }
  const catalog = allowed && data?.key === key ? data : undefined;
  const error = openError || catalog?.error;
  async function open(row:DocumentSummaryDto, isPosition:boolean) {
    if (!allowed || opening || !catalog) return;
    const epoch = ++request.current;
    // A retained player must not cover a failed selection with a prior lesson.
    if (selected?.page === page) select(undefined);
    setOpening(true); setOpenError("");
    try {
      const resume = isPosition ? await readPosition(row, workspace) : undefined;
      if (epoch !== request.current) return;
      if (resume?.kind === "scene") {
        select({ scope, page, scene:resume.scene, resume });
        return;
      }
      if (resume?.kind === "visual") {
        select({ scope, page, visual:resume.visual, pin:resume.pin });
        return;
      }
      let stored = resume?.stored;
      if (!stored) {
        const api = await import("../presentation/importedCourseStorage");
        if (epoch !== request.current) return;
        stored = await api.reopenCourseImport(row.document_id);
      }
      if (!isPosition && (stored.document.document_id !== row.document_id || stored.document.version !== row.version || stored.document.content_sha256 !== row.content_sha256)) throw Error();
      if (epoch === request.current) select({ scope, page, stored, pin:isPosition ? row : undefined });
    } catch {
      if (epoch === request.current) setOpenError("原课或课时位置已变化，请重新核对。");
    } finally { if (epoch === request.current) setOpening(false); }
  }
  function next():LearningStart {
    const saved = catalog?.reading, position = catalog?.position;
    const problem = error || saved?.error || (!position && snapshot && !snapshotScopeMatches ? "保存位置所属工作区待确认。" :
      reading?.phase === "unknown" ? "上次保存的结果待核对，未重复提交。" :
      reading?.phase === "unavailable" ? "暂时无法读取保存的位置。" : undefined);
    if (enabled && working && (!allowed || problem)) {
      // Same fixed-only projection as the workbench. An unavailable locator
      // may allow inspection of the original version, without claiming resume.
      const projected=projectWorkbenchResume({pending:false,saved,hasDocumentOpener:!!onOpenReference});
      const fixed=allowed&&working.status!=="loading"&&working.status!=="recovery"&&!error&&snapshotScopeMatches&&projected.kind==="unavailable"?projected.fixedReading:undefined;
      const onOpenFixed=fixed&&(fixed.kind==="source"?onReadSource:onOpenReference)?()=>{
        // The live reading session may change before React handles a click.
        const live=reading?.session.getSnapshot(), liveScope=reading?.session.getScope();
        const liveWorking=working.session?.getSnapshot();
        if(!snapshot||live?.phase!=="ready"||live.snapshot!==snapshot||liveScope?.workspace_id!==snapshot.workspace_id||
          liveScope.restore_epoch!==snapshot.restore_epoch||
          liveWorking&&(liveWorking.status==="blocked"||liveWorking.status==="loading"||liveWorking.status==="recovery"||!liveWorking.server||liveWorking.server.recovery_requires_confirmation||
            liveWorking.server.workspace_id!==snapshot.workspace_id||liveWorking.server.restore_epoch!==snapshot.restore_epoch))return;
        if(fixed.kind==="source"){
          if(!onReadSource?.(fixedSourceOpenTarget(fixed)))setOpenError("暂时无法打开固定原件，已保留原位置。");
        }else{
          const {document_id,version,content_sha256}=fixed.target;
          onOpenReference?.({kind:"document",document_id,version},content_sha256);
        }
      }:undefined;
      return {heading:"学习位置待确认",hint:problem||"请先核对当前工作区。",startLabel:"重新核对",onStart:reload,saved:true,onOpenFixed,openFixedLabel:fixedPageRecoveryLabel(fixed),
        onStartNew:allowed&&working.status!=="loading"&&working.status!=="recovery"&&onOpenPage?()=>onOpenPage("02"):undefined};
    }
    if (allowed && (!catalog || opening || reading?.phase === "checking" || reading?.phase === "saving"))
      return { startLabel:"正在核对…", onStart:()=>{}, checking:true };
    if (position?.kind === "scene" && catalog) return { heading:position.title.slice(positionPrefix.length),
      hint:"课件版本 " + position.scene.version + " · 第 " + (position.step + 1) + " 步 · 打开时核对",
      startLabel:"继续听课",saved:true,verifiedPosition:true,onStart:()=>void open(catalog.positions[0],true) };
    if (position?.kind === "visual" && catalog) return { heading:position.visual.document.title,
      hint:"课件版本 " + position.visual.document.version + " · 第 " + position.order + " / " + position.visual.slides.length + " 页",
      startLabel:"继续听课", saved:true, verifiedPosition:true, onStart:()=>void open(catalog.positions[0], true) };
    if (position?.kind === "imported" && catalog) return { heading:position.stored.course.title,
      hint:"课程版本 " + position.stored.document.version + " · 第 " + (position.offset + 1) + " 节 · " + position.label,
      startLabel:"继续听课", saved:true, verifiedPosition:true, onStart:()=>void open(catalog.positions[0], true) };
    if (saved?.document && onOpenReference) {
      const {document_id, version, block_id, content_sha256} = saved.document;
      return { heading:saved.documentTitle, hint:saved.label, startLabel:"继续学习", saved:true, verifiedPosition:true,
        onStart:()=>onOpenReference({kind:"document", document_id, version, block_id}, content_sha256) };
    }
    if (saved?.target && onReadSource) {
      const target = saved.target;
      return { heading:saved.source?.original_name, hint:"原件版本 " + target.source_revision.slice(0,8) + " · " + saved.label,
        startLabel:"继续学习", saved:true, verifiedPosition:true, onStart:()=>{ if (!onReadSource(target)) setOpenError("暂时无法打开原文，已保留原位置。"); } };
    }
    if (hasCourses || catalog?.courses.length || catalog?.positions.length || catalog?.scenes.length) return {
      heading:catalog?.positions.length ? "选择要继续的课程" : "从已保存的课程开始",
      startLabel:"查看课程", onStart:()=>onOpenPage?.("07") };
    const onExplore = enabled && onOpenPage ? (page:"07"|"08") => onOpenPage(page) : undefined;
    if (saved?.presence === "empty") return {
      heading:"今天想学什么？",
      startLabel:"导入资料", onStart:()=>onOpenPage?.("16"), onExplore, firstMaterial:true };
    return { heading:"今天想学什么？", startLabel:"查看资料", onStart:()=>onOpenPage?.("02"), onExplore };
  }
  function openFixedScene({document_id,version,content_sha256}:CourseDocumentPin,sourcePin?:CourseDocumentPin){
    if(!allowed||opening||page!=="07")return false;
    setOpenError("");
    select({scope,page,scene:{document_id,version,content_sha256},sourcePin});
    return true;
  }
  return { next:next(), catalog, error, opening, open, reload, more:()=>setPages(n => n + 1),
    canOpenFixed:allowed && working?.status!=="recovery", openFixedScene,
    checking:allowed && !catalog,
    openScene:(row:DocumentSummaryDto)=>{
      if (allowed && !opening && catalog?.scenes.includes(row)) select({scope,page,scene:row});
    },
    openInteractiveScene:(target:InteractiveSceneTarget)=>openFixedScene(target.scene,target.source),
    current:allowed && selected?.scope === scope ? selected : undefined,
    visible:allowed && selected?.scope === scope && selected.page === page,
    close:()=>{ select(undefined); refresh(n => n + 1); } };
}
