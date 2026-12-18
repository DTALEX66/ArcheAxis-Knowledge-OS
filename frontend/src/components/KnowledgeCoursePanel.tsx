import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { coreFailureReason } from "../presentation/labels";
import { RawReceiptButton } from "./DiagnosticConsole";
import { KnowledgeCurrentnessNotice } from "./KnowledgeCurrentnessNotice";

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

export function KnowledgeCoursePanel({ knowledgeId, courseId, expectedItemKey, expectedCourse, readOnly = false, onCourseCreated, onLearning }: {
  knowledgeId?: string; courseId?: string; expectedItemKey?: string; expectedCourse?: Course; readOnly?: boolean;
  onCourseCreated?: (courseId: string) => void; onLearning?: (itemKey: string) => void;
}) {
  const [course, setCourse] = useState<Course | null>(null);
  const [lesson, setLesson] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null);
  const epoch = useRef(0);
  const current = (request: number) => request === epoch.current;
  async function renderCourse(value: Course, request: number) {
    const rendered = record(await coreCommand("course_render", { course_id: value.id, body: { artifact_id: value.artifactId } }));
    if (!current(request)) return null;
    readCourse(rendered.course, value.knowledgeId, value);
    if (rendered.derived_only !== true || rendered.canonical_bindings_verified !== true || rendered.human_review_required !== true) throw new Error("invalid lesson authority");
    const derived = record(rendered.render), projection = record(derived.lesson), frontmatter = record(projection.frontmatter);
    if (derived.derived_only !== true || derived.human_review_required !== true || !nonempty(projection.content)
      || frontmatter.manifest_id !== value.id || frontmatter.artifact_id !== value.artifactId) throw new Error("invalid lesson projection");
    return rendered;
  }
  async function loadStored(id: string, request: number) {
    setBusy(true);
    try {
      const saved = readCourse(await coreCommand("course_get", { course_id: id }), knowledgeId, expectedCourse, true);
      if (!current(request)) return;
      if ((readOnly && saved.stale) || saved.id !== id || (expectedItemKey !== undefined && itemKey(saved) !== expectedItemKey)) throw new Error("stored course identity changed");
      if (saved.stale) {
        setCourse(saved); setMessage("来源绑定已失效，原课程只读，不能创建新题。");
        return;
      }
      const rendered = await renderCourse(saved, request);
      if (current(request) && rendered) {setCourse(saved);setLesson(rendered);setMessage("已打开保存的课程。");}
    } catch (error) {if (current(request)) {setMessage("课程未能读取，请核对已保存版本。");setFailure({cause:error});}}
    finally {if (current(request)) setBusy(false);}
  }
  useEffect(() => {
    const request = ++epoch.current;
    setCourse(null);setLesson(null);setMessage("");setFailure(null);setBusy(false);
    if (courseId) void loadStored(courseId, request);
    return () => {epoch.current += 1;};
  }, [knowledgeId, courseId, expectedItemKey, expectedCourse, readOnly]);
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
      const rendered = await renderCourse(saved, request);
      if (current(request) && rendered) {setCourse(saved);setLesson(rendered);setMessage("已打开新课时。");onCourseCreated?.(saved.id);}
    } catch (error) {if (current(request)) {setMessage("课程未能读取，请先核对所选知识及保存结果。");setFailure({cause:error});}}
    finally {if (current(request)) setBusy(false);}
  }
  async function study() {
    if (readOnly || !course || course.stale || !lesson || busy) return;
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
  return <section aria-label="课程与课时">
    <h4>课程与课时</h4><p>课程取自已接受的知识，生成不计入掌握记录。</p>
    {!readOnly && knowledgeId && !courseId ? <button disabled={busy} onClick={() => void generate()}>从当前知识生成课程与课时</button> : null}
    {courseId ? <button disabled={busy} onClick={() => {const request=++epoch.current;setCourse(null);setLesson(null);setMessage("");setFailure(null);void loadStored(courseId,request);}}>重新读取保存的课程</button> : null}
    {course && (lesson !== null || course.stale) ? <article className="library-document" aria-label="课程候选课时"><h5>{course.title}</h5><p>{course.stale ? "历史课程 · 来源绑定失效 · 只读" : "课程候选 · 需人工复核 · 来源版本已由本地服务核对"}</p>
      <h6>知识要点</h6>{course.components.map((component, index) => <div key={index}><strong>{component.title}</strong><p className="course-statement">{component.statement}</p></div>)}
      <h6>学习目标</h6><ul>{course.objectives.map((objective, index) => <li key={index}>{objective}</li>)}</ul>
      <details><summary>查看绑定版本</summary><p>绑定知识版本：{course.knowledgeId} · 来源修订：{course.sourceRevision}</p></details>
      <KnowledgeCurrentnessNotice knowledgeId={course.knowledgeId}/>
      {lesson ? <RawReceiptButton label="课程课时渲染回执" payload={lesson} /> : null}
      {!readOnly && !course.stale && lesson ? <button disabled={busy} onClick={() => void study()}>由课程课时建立学习问题</button> : null}</article> : null}
    {message ? <p role={failure ? "alert" : "status"}>{message}{failure ? coreFailureReason(failure.cause) : null}</p> : null}
    {failure ? <RawReceiptButton label="课程与课时操作失败" payload={failure.cause}/> : null}
  </section>;
}
