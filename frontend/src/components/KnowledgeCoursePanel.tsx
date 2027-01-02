import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCoreReadingPlace } from "../presentation/useCoreReadingPlace";
import { sameReadingValue } from "../presentation/coreReadingPlace";
import { coreCommand } from "../api/core";
import { coreFailureReason } from "../presentation/labels";
import { RawReceiptButton } from "./DiagnosticConsole";
import { KnowledgeCurrentnessNotice } from "./KnowledgeCurrentnessNotice";
import type { AnchorResolutionDto, KnowledgeDto, SourceDto } from "../api/generated/core-contract";
import type { CourseSourceOrigin, SourceJourneyTarget } from "../presentation/sourceJourney";
import { citationLabel } from "../presentation/readingPlace";
import { transformSelection } from "../presentation/fixedTransformExcerpt";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid course response");
  return value as Record<string, unknown>;
}
function nonempty(value: unknown): value is string { return typeof value === "string" && value.length > 0; }
export type Course = { id: string; artifactId: string; title: string; sourceId: string; sourceRevision: string;
  knowledgeId: string; stale: boolean; components: { title: string; statement: string }[]; objectives: string[] };
export function readCourse(value: unknown, knowledgeId?: string, expected?: Course, allowStale = false): Course {
  const course = record(value), manifest = record(course.manifest);
  if (course.status !== "candidate" || course.human_review_required !== true || typeof course.stale !== "boolean" || (!allowStale && course.stale)
    || manifest.schema !== "archeaxis.course-manifest/v1" || manifest.status !== "candidate"
    || !nonempty(manifest.title) || typeof manifest.manifest_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,255}$/.test(manifest.manifest_id)
    || !Array.isArray(course.bindings) || course.bindings.length !== 1
    || !Array.isArray(manifest.artifacts) || manifest.artifacts.length !== 1) throw new Error("invalid or stale course");
  const binding = record(course.bindings[0]), artifact = record(manifest.artifacts[0]);
  // Course Core binds an immutable knowledge ID as its version, not the review receipt hash.
  if (!nonempty(binding.knowledge_id) || (knowledgeId !== undefined && binding.knowledge_id !== knowledgeId) || binding.knowledge_version !== binding.knowledge_id || binding.stale !== course.stale
    || !nonempty(binding.source_id) || !nonempty(binding.source_revision)
    || typeof artifact.artifact_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,255}$/.test(artifact.artifact_id)
    || artifact.artifact_type !== "lesson" || artifact.renderer !== "native-lesson"
    || artifact.status !== "candidate" || artifact.derived_only !== true || artifact.human_review_required !== true) throw new Error("invalid course binding");
  if (!nonempty(binding.component_id) || !Array.isArray(artifact.knowledge_ids) || artifact.knowledge_ids.length !== 1
    || artifact.knowledge_ids[0] !== binding.component_id || !Array.isArray(manifest.knowledge_components)
    || !Array.isArray(manifest.learning_objectives)) throw new Error("invalid lesson curriculum");
  const components = manifest.knowledge_components.map(record).filter(item => item.component_id === binding.component_id);
  const objectives = manifest.learning_objectives.map(record).filter(item => Array.isArray(item.knowledge_component_ids)
    && item.knowledge_component_ids.includes(binding.component_id));
  if (components.length !== 1 || components.some(item => !nonempty(item.title) || !nonempty(item.statement))
    || objectives.length === 0 || objectives.some(item => !nonempty(item.statement))) throw new Error("missing lesson material");
  const result: Course = { id: manifest.manifest_id, artifactId: artifact.artifact_id, title: manifest.title, sourceId: binding.source_id, sourceRevision: binding.source_revision,
    knowledgeId: binding.knowledge_id, stale: course.stale, components: components.map(item => ({ title: item.title as string, statement: item.statement as string })),
    objectives: objectives.map(item => item.statement as string) };
  if (expected && (result.id !== expected.id || result.knowledgeId !== expected.knowledgeId || result.artifactId !== expected.artifactId
    || result.sourceId !== expected.sourceId || result.sourceRevision !== expected.sourceRevision
    || JSON.stringify(result.components) !== JSON.stringify(expected.components)
    || JSON.stringify(result.objectives) !== JSON.stringify(expected.objectives))) throw new Error("course identity changed");
  return result;
}
function itemKey(course: Course): string { return `course:${course.id}:artifact:${course.artifactId}`; }

// Only fold the metadata of a recognized, already saved native projection. Unknown formats stay verbatim.
function nativeLessonBody(course: Course, receipt: Record<string, unknown>) {
  const saved=record(receipt.lesson), front=record(saved.frontmatter);
  const content=String(saved.content);
  if (receipt.renderer_version!=="1.0.0" || front.renderer!=="native-lesson" || front.domain_pack_id!=="general" ||
      !content.startsWith("---\nmanifest_id: "+course.id+"\nartifact_id: "+course.artifactId+"\n") ||
      !content.includes("\n## Source References\n\n- `"+course.sourceId+"`\n")) return null;
  const parts=content.split("\n## Knowledge Components\n\n");
  if (parts.length!==2) return null;
  const body=parts[1].split("\n## Learning Objectives\n\n");
  if (body.length!==2 || !course.objectives.every(text=>body[1].includes(" — "+text+"\n"))) return null;
  const [component]=course.components;
  const mark=": "+component.title+" — ";
  const offset=body[0].indexOf(mark);
  if (offset<0 || !body[0].endsWith(mark+component.statement+"\n")) return null;
  return body[0].slice(offset+mark.length,-1);
}

export function KnowledgeCoursePanel({ compact = false, knowledgeId, courseId, expectedItemKey, expectedCourse, readOnly = false, onCourseCreated, onLearning, onReadSource, onReadFailure, onRecheckArchive, sourceVisitActive = false, courseReturn, consumeCourseReturn, activationRevision }: {
  compact?: boolean; knowledgeId?: string; courseId?: string; expectedItemKey?: string; expectedCourse?: Course; readOnly?: boolean;
  onReadFailure?: (error: unknown) => void;
  onRecheckArchive?: () => void;
  onCourseCreated?: (courseId: string) => void; onLearning?: (itemKey: string) => void;
  onReadSource?: (target: SourceJourneyTarget) => boolean;
  sourceVisitActive?: boolean;
  courseReturn?: CourseSourceOrigin;
  consumeCourseReturn?: (receipt: CourseSourceOrigin) => void;
  activationRevision?: number;
}) {
  const [course, setCourse] = useState<Course | null>(null);
  const [lesson, setLesson] = useState<Record<string, unknown> | null>(null);
  const [focusLesson,setFocusLesson]=useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState<{ cause: unknown; specific?: boolean } | null>(null);
  const epoch = useRef(0);
  const sourceVisitSerial = useRef(0);
  const sourceTrigger=useRef<HTMLButtonElement>(null);
  const [sourceChecking,setSourceChecking] = useState(false);
  useLayoutEffect(() => {
    setSourceChecking(false);
    return () => { sourceVisitSerial.current++; };
  }, [sourceVisitActive, courseId, knowledgeId, expectedItemKey]);
  const current = (request: number) => request === epoch.current;
  const reading=useCoreReadingPlace();
  const scope=reading?.snapshot;
  const scopeKey=reading ? JSON.stringify([scope?.workspace_id,scope?.restore_epoch]) : "";
  async function snapshot(value: Course, request: number, create: boolean) {
    const identity=reading ? scope : record(await coreCommand("reading_place_read",{}));
    if(!current(request))return null;
    if(!identity || !nonempty(identity.workspace_id) || !nonempty(identity.restore_epoch))throw Error("workspace unavailable");
    const body={workspace_id:identity.workspace_id,restore_epoch:identity.restore_epoch,artifact_id:value.artifactId,
      knowledge_id:value.knowledgeId,source_id:value.sourceId,source_revision:value.sourceRevision};
    const payload={course_id:value.id,body};
    function checked(raw:unknown,write:boolean) {
      const r=record(raw);
      if(r.schema!=="archeaxis.course-lesson-snapshot/v1" || r.course_id!==value.id || r.stale!==value.stale ||
        Object.entries(body).some(([key,v])=>r[key]!==v) || r.renderer!=="native-lesson" || !nonempty(r.renderer_version) ||
        r.derived_only!==true || r.human_review_required!==true || typeof r.worker_invoked!=="boolean" ||
        (!write && r.worker_invoked))throw Error("snapshot binding mismatch");
      if(!write && r.status==="summary_only" && r.lesson===null && r.snapshot_sha256===null)return null;
      const lesson=record(r.lesson), front=record(lesson.frontmatter);
      if(r.status!=="saved" || !nonempty(r.snapshot_sha256) || !/^[0-9a-f]{64}$/.test(r.snapshot_sha256) ||
        front.manifest_id!==value.id || front.artifact_id!==value.artifactId || !nonempty(lesson.content))throw Error("snapshot invalid");
      return r;
    }
    const ack=create ? checked(await coreCommand("course_lesson_snapshot_save",payload),true) : null;
    if(!current(request))return null;
    const read=checked(await coreCommand("course_lesson_snapshot_read",payload),false);
    if(ack && (!read || ack.snapshot_sha256!==read.snapshot_sha256 || !sameReadingValue(ack.lesson,read.lesson)))
      throw Error("snapshot readback mismatch");
    return read;
  }
  function refreshStored() {
    if (busy) return;
    // A currentness annotation alone cannot renew access to a saved lesson or its answers.
    if (onRecheckArchive) { onRecheckArchive(); return; }
    const id = courseId ?? course?.id;
    if (!id) return;
    const request = ++epoch.current;
    setCourse(null);setLesson(null);setMessage("");setFailure(null);
    void loadStored(id, request);
  }
  async function loadStored(id: string, request: number) {
    setBusy(true);
    try {
      const saved = readCourse(await coreCommand("course_get", { course_id: id }), knowledgeId, expectedCourse, true);
      if (!current(request)) return;
      if (saved.id !== id || (expectedItemKey !== undefined && itemKey(saved) !== expectedItemKey)) throw new Error("stored course identity changed");
      const archived=await snapshot(saved,request,false);
      if(current(request)){
        setCourse(saved);setLesson(archived);
        setMessage(archived ? "已打开保存的课程。" : "仅摘要 · 这版课程没有保存课时正文。");
      }
    } catch (error) {if (current(request)) {
      setCourse(null);setLesson(null);
      setMessage("课程未能读取，请核对已保存版本。");
      setFailure({cause:error});
      onReadFailure?.(error);
    }}
    finally {if (current(request)) setBusy(false);}
  }
  useEffect(() => {
    const request = ++epoch.current;
    setCourse(null);setLesson(null);setMessage("");setFailure(null);setBusy(false);
    if (courseId) void loadStored(courseId, request);
    return () => {epoch.current += 1;};
  }, [knowledgeId, courseId, expectedItemKey, expectedCourse, readOnly, scopeKey]);
  useEffect(()=>{
    if(!courseReturn || !course || !lesson || busy || !sourceVisitActive ||
      course.id!==courseReturn.courseId || course.artifactId!==courseReturn.artifactId || course.knowledgeId!==courseReturn.knowledgeId)return;
    const frame=requestAnimationFrame(()=>{
      const trigger=sourceTrigger.current;
      if(!trigger?.isConnected || trigger.disabled || trigger.closest("[hidden],[inert],[aria-hidden='true']"))return;
      trigger.focus({preventScroll:true});
      if(document.activeElement===trigger){
        trigger.scrollIntoView?.({block:"center",inline:"nearest",behavior:"instant"});
        consumeCourseReturn?.(courseReturn);
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[courseReturn,course,lesson,busy,sourceVisitActive,activationRevision,consumeCourseReturn]);
  async function generate() {
    if (readOnly || busy || !knowledgeId) return;
    const request = ++epoch.current;
    setBusy(true);setCourse(null);setLesson(null);setMessage("");setFailure(null);
    try {
      const created = record(await coreCommand("course_from_knowledge", { body: { knowledge_id: knowledgeId } }));
      if (!current(request)) return;
      if (created.human_review_required !== true) throw new Error("missing human review boundary");
      const candidate = readCourse(created.course, knowledgeId), suggested = record(created.suggested_learning_item);
      if (suggested.item_key !== itemKey(candidate) || suggested.course_id !== candidate.id || suggested.artifact_id !== candidate.artifactId
        || suggested.knowledge_id !== knowledgeId || suggested.knowledge_version !== knowledgeId
        || suggested.source_id !== candidate.sourceId || suggested.source_revision !== candidate.sourceRevision) throw new Error("invalid suggested learning binding");
      const saved = readCourse(await coreCommand("course_get", { course_id: candidate.id }), knowledgeId, candidate);
      if (!current(request)) return;
      const rendered = await snapshot(saved, request, true);
      if (current(request) && rendered) {setCourse(saved);setLesson(rendered);setMessage("已打开新课时。");onCourseCreated?.(saved.id);}
    } catch (error) {
      if (!current(request)) return;
      const status = (error as {status?:unknown} | null)?.status;
      // A conflict can also mean the source is no longer eligible.
      const hint = status === 409 ? "课程来源或版本未能核对。请重新搜索并选择有来源位置的有效知识。"
        : status === 503 ? "课程服务暂时不可用。请先查看课程目录，确认保存情况后再重试。"
        : null;
      setMessage(hint ?? "课程未能读取，请先核对所选知识及保存结果。");
      setFailure({cause:error, specific:!!hint});
    }
    finally {if (current(request)) setBusy(false);}
  }
  async function visitSource() {
    if (!sourceVisitActive || !onReadSource || !course || !lesson || busy || sourceChecking) return;
    const request=epoch.current, visit=++sourceVisitSerial.current;
    const visiting=()=>current(request)&&visit===sourceVisitSerial.current;
    setSourceChecking(true);setMessage("");setFailure(null);
    try {
      const saved=readCourse(await coreCommand("course_get",{course_id:course.id}),course.knowledgeId,course,true);
      if(!visiting())return;
      const knowledge=await coreCommand<KnowledgeDto>("knowledge_get",{id:saved.knowledgeId});
      if(!visiting())return;
      if((lesson.anchor_id && knowledge.anchor_id!==lesson.anchor_id) || knowledge.knowledge_id!==saved.knowledgeId || knowledge.status!=="accepted" ||
        knowledge.source_id!==saved.sourceId || !knowledge.anchor_id || !/^[A-Za-z0-9_-]{1,128}$/.test(knowledge.anchor_id))
        throw new Error("fixed course knowledge");
      const source=await coreCommand<SourceDto>("source_get",{source_id:saved.sourceId});
      if(!visiting())return;
      if(source.source_id!==saved.sourceId || source.source_revision!==saved.sourceRevision ||
        !/^[a-f0-9]{64}$/.test(source.source_revision) || !/^[a-f0-9]{64}$/.test(source.sha256))
        throw new Error("fixed course source");
      const proof=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:source.source_id,anchor_id:knowledge.anchor_id});
      if(!visiting())return;
      if(proof.source_id!==source.source_id || proof.anchor_id!==knowledge.anchor_id ||
        proof.scope!=="locator_provenance_only" || proof.status!=="CURRENT" ||
        proof.source_revision!==source.source_revision || proof.current_source_revision!==source.source_revision ||
        typeof proof.position!=="string")
        throw new Error("fixed course anchor");
      const locator=JSON.parse(proof.position);
      const extracted=locator?.schema==="archeaxis.transform-text-selection/v1";
      if(extracted)transformSelection(proof.position);
      else if(locator?.location_status!=="located" || !citationLabel(source,proof.position))throw new Error("fixed course anchor");
      const pin={anchor_id:proof.anchor_id,position:proof.position};
      if(!onReadSource({source_id:source.source_id,source_revision:source.source_revision,sha256:source.sha256,
        courseOrigin:{courseId:saved.id,artifactId:saved.artifactId,knowledgeId:saved.knowledgeId},
        ...(extracted ? {extracted:pin} : {resume:pin})})) {
        setMessage("未离开当前课时。可以重试定位原文。");
      }
    } catch(error) {
      if(visiting()){setMessage("固定课时来源位置未能核对，未离开当前课时。");setFailure({cause:error});}
    } finally { if(visit===sourceVisitSerial.current)setSourceChecking(false); }
  }
  async function study() {
    if (readOnly || !course || !lesson || busy) return;
    const request = epoch.current;
    setBusy(true);setMessage("");setFailure(null);
    try {
      const saved = readCourse(await coreCommand("course_get", { course_id: course.id }), course.knowledgeId, course, true);
      if (!current(request)) return;
      if (saved.stale) {
        setCourse(saved);setLesson(null);setMessage("来源绑定已失效：原课程只读，不建立新学习问题，未记录复习成绩。");return;
      }
      const key = itemKey(saved);
      await coreCommand("learning_reference", { item_key: key, body: { knowledge_id: saved.knowledgeId } });
      if (!current(request)) return;
      const assessment = record(await coreCommand("assessment_create", { item_key: key, body: { knowledge_id: saved.knowledgeId } }));
      if (!current(request)) return;
      if (assessment.item_key !== key || assessment.knowledge_id !== saved.knowledgeId || assessment.knowledge_version !== saved.knowledgeId
        || !nonempty(assessment.assessment_id) || !nonempty(assessment.question)) throw new Error("invalid assessment");
      setMessage("已建立绑定此课程课时的学习问题，请在学习队列打开。");onLearning?.(key);
    } catch (error) {if (current(request)) {setCourse(null);setLesson(null);setMessage("学习问题未确认，请先核对学习队列，未记录复习成绩。");setFailure({cause:error});}}
    finally {if (current(request)) setBusy(false);}
  }
  const text=lesson?String(record(lesson.lesson).content):null;
  const body=course&&lesson?nativeLessonBody(course,lesson):null;
  const readingLesson=compact&&!readOnly&&!!course;
  const goals=course&&<><h6>学习目标</h6><ul>{course.objectives.map((objective, index) => <li key={index}>{objective}</li>)}</ul></>;
  const refresh=courseId?<button type="button" disabled={busy} onClick={refreshStored}
    data-context-command={compact?"refresh":undefined}>重新读取保存的课程</button>:null;
  return <section aria-label="课程与课时" className={compact?"learning-lesson":undefined}
    data-lesson-reader={readingLesson?focusLesson?"focused":"outline":undefined}
    data-context-surface={compact?"learning":undefined}
    data-context-identity={compact?JSON.stringify([scopeKey,courseId,knowledgeId,course?.id,course?.artifactId,course?.knowledgeId,
      course?.sourceId,course?.sourceRevision,lesson?.snapshot_sha256,course?.stale]):undefined}>
    {!compact&&<><h4>课程与课时</h4><p>课程取自已接受的知识，生成不计入掌握记录。</p></>}
    {!readOnly && knowledgeId && !courseId ? <button disabled={busy} aria-busy={busy} onClick={() => void generate()}>{busy ? "正在生成并核对课时…" : "从当前知识生成课程与课时"}</button> : null}
    {(!compact || !course) && refresh}
    {readingLesson&&!focusLesson&&<aside className="lesson-goals" aria-label="本课目标">{goals}</aside>}
    {course ? <article className="library-document" aria-label="课程候选课时">{compact?<h2>{course.title}</h2>:<h5>{course.title}</h5>}<p>{course.stale ? "历史课程 · 来源绑定失效 · 只读" : compact ? "固定版本 · 课程待复核" : "课程候选 · 需人工复核 · 来源版本已由本地服务核对"}</p>
      {body!==null?<section aria-label="已保存课时正文"><h6>课时正文</h6><div className="course-statement" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{body}</div></section>:
        <><h6>知识要点</h6>{course.components.map((component, index) => <div key={index}><strong>{component.title}</strong><p className="course-statement">{component.statement}</p></div>)}</>}
      {compact&&<div className="learning-lesson-actions">
        {readingLesson&&<button type="button" aria-pressed={focusLesson} data-context-command="view"
          onClick={()=>setFocusLesson(current=>!current)}>{focusLesson?"显示学习目标":"专注课时正文"}</button>}
        {onReadSource&&sourceVisitActive&&lesson&&<button type="button" data-context-command="source" ref={sourceTrigger} disabled={busy||sourceChecking} onClick={()=>void visitSource()}>{sourceChecking?"正在核对课时来源…":"定位课时原文"}</button>}
        {!readOnly&&!course.stale&&lesson&&<button className="learning-primary" type="button" disabled={busy} onClick={()=>void study()}>由课程课时建立学习问题</button>}
      </div>}
      {!readingLesson&&goals}
      <details><summary>查看绑定版本</summary><p>绑定知识版本：{course.knowledgeId} · 来源修订：{course.sourceRevision}</p>
        {compact&&<><KnowledgeCurrentnessNotice knowledgeId={course.knowledgeId} onRecheck={refreshStored}/>{refresh}
          {lesson&&<RawReceiptButton label="课程课时渲染回执" payload={lesson}/>}</>}
      </details>
      {!compact&&<KnowledgeCurrentnessNotice knowledgeId={course.knowledgeId} onRecheck={refreshStored}/>}

      {text!==null && (body!==null?
        <details><summary>查看课时原始记录</summary><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{text}</div></details>:
        <section aria-label="已保存课时正文"><h6>课时正文</h6><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{text}</div></section>)}
      {!compact && lesson ? <RawReceiptButton label="课程课时渲染回执" payload={lesson} /> : null}
      {!compact && onReadSource && sourceVisitActive && lesson ? <button type="button" ref={sourceTrigger} disabled={busy || sourceChecking}
        onClick={() => void visitSource()}>{sourceChecking ? "正在核对课时来源…" : "定位课时原文"}</button> : null}
      {!compact && !readOnly && !course.stale && lesson ? <button disabled={busy} onClick={() => void study()}>由课程课时建立学习问题</button> : null}</article> : null}
    {message && !(compact && course && !failure && (message==="已打开保存的课程。" || message==="已打开新课时。")) ? <p role={failure ? "alert" : "status"}>{message}{failure && !failure.specific ? coreFailureReason(failure.cause) : null}</p> : null}
    {failure ? <RawReceiptButton label="课程与课时操作失败" payload={failure.cause}/> : null}
  </section>;
}
