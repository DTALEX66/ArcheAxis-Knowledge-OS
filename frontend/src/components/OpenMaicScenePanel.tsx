import { GlassSegments } from "../design-system/GlassSurface";
import { AaosButton } from "../design-system/AaosPrimitives";
import { XiaoqiVoiceButton } from "./XiaoqiVoiceButton";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { BookOpen, BookOpenCheck, ChevronLeft, ChevronRight, History, MessageCircleQuestion, RefreshCw, Save, X } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { render as renderMath } from "katex";
import { coreCommand } from "../api/core";
import { coreFailureReason, userErrorMessage } from "../presentation/labels";
import { RawReceiptButton } from "./DiagnosticConsole";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto } from "../api/generated/core-contract";
import { listSceneCandidates, sceneBatchSize, readReviewedSliderPreview, readSceneCandidate, saveProjectPreparation, ScenePosition, whiteboardAt, WHITEBOARD_HEIGHT, WHITEBOARD_WIDTH,
  type ListedScene, type SavedScene, type SavedStaticSlide, type SceneResume } from "../presentation/openMaicSceneReader";
import { slideText } from "../presentation/importedCourse";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { diagramPlaybackLength, type DiagramStep, type SavedDiagram } from "../presentation/openMaicDiagram";
import { Question, TextSlide } from "./ImportedCoursePanel";
import { DeepTutorLearningPanel } from "./DeepTutorLearningPanel";
import { FixedSlideImage, FixedVideoPlayer, type VideoOutcome } from "./FixedSlideMedia";
import { OpenMaicMoreBelow } from "./OpenMaicMoreBelow";
import { SliderActivity } from "./SliderActivity";
import { initialSliderProgress, type SliderProgress } from "../presentation/sliderActivity";
import { savedLearningGoal } from "./StudyRecordReader";
import { documentPin, readSelectedMaterial, type DocumentPin } from "../presentation/openMaicGeneration";
import { pinnedDocument, sameValue } from "../presentation/exchangeProof";
import { practiceSnapshot } from "../presentation/pblPracticeHandoff";
import type { PblPracticeSnapshot } from "../api/generated/teaching-contract";
import { OpenMaicLocalGeneration } from "./OpenMaicLocalGeneration";
import { OpenMaicOfflineLecture, type OfflineState } from "./OpenMaicOfflineLecture";
import "./OpenMaicClassroom.css";
import "./TideLesson.css";

const OpenMaicWhiteboardChart = lazy(() => import("./OpenMaicWhiteboardChart").then(module => ({ default: module.OpenMaicWhiteboardChart })));

type VideoPlayback = { elementId: string; cycle: number; outcome?: VideoOutcome; disabled: boolean; finish: (outcome: VideoOutcome) => void };

function FixedMediaSlide({ slide, focusElement, playback }: { slide: SavedStaticSlide; focusElement?: string; playback?: VideoPlayback }) {
  const { canvas, elements } = slide;
  const background = canvas.background as Record<string, unknown> | undefined;
  const backgroundColor = typeof background?.color === "string" ? background.color : String(canvas.theme.backgroundColor);
  const height = canvas.viewportSize * canvas.viewportRatio;
  const renderSlide = (player?: ReactNode) => <div className="imported-course-slide" aria-label="静态幻灯片"
    style={{ aspectRatio: `${1 / canvas.viewportRatio}`, backgroundColor }}>
    {elements.map(element => {
      const focused = element.id === focusElement;
      const style = { left: `${element.left / canvas.viewportSize * 100}%`, top: `${element.top / height * 100}%`,
        width: `${element.width / canvas.viewportSize * 100}%`, height: `${element.height / height * 100}%`,
        transform: `rotate(${element.rotate}deg)`, outline: focused ? "3px solid currentColor" : undefined };
      if (element.type === "text") return <div key={element.id} className="imported-course-slide-text" data-focused={focused || undefined}
        style={{ ...style, color: element.defaultColor }}>{slideText(element.content)}</div>;
      if (element.type === "image") return <FixedSlideImage key={element.id} image={element} style={style} focused={focused} />;
      return <div key={element.id}
        style={{ ...style, position: "absolute" }} data-focused={focused || undefined}>
        {player ?? <span>课件中的本地视频</span>}
      </div>;
    })}
  </div>;
  const media = elements.find(element => element.type === "video" && playback?.elementId === element.id);
  return media?.type === "video" && playback && playback.outcome !== "skipped"
    ? <FixedVideoPlayer key={playback.cycle} media={media} playback={playback} renderSlide={renderSlide} />
    : renderSlide();
}

// Built-in paths and marker proportions from OpenMAIC 1.3.0's action engine and line renderer.
const whiteboardShapes = {
  rectangle: { label: "白板矩形", path: "M 0 0 L 1000 0 L 1000 1000 L 0 1000 Z" },
  circle: { label: "白板圆形", path: "M 500 0 A 500 500 0 1 1 499 0 Z" },
  triangle: { label: "白板三角形", path: "M 500 0 L 1000 1000 L 0 1000 Z" },
};
type WhiteboardDrawing = NonNullable<ReturnType<typeof whiteboardAt>>[number];
const whiteboardCellStyle = {
  border: "1px solid var(--workspace-line, var(--ax-border-strong))",
  padding: ".2em .35em",
  textAlign: "start",
} as const;

function WhiteboardFormula({ drawing }: { drawing: Extract<WhiteboardDrawing, { kind: "latex" }> }) {
  const formula = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = formula.current;
    if (!element) return;
    try {
      renderMath(drawing.latex, element, { displayMode: true, output: "mathml", trust: false, maxExpand: 400, maxSize: 20 });
    } catch {
      element.textContent = `无法排版的公式：${drawing.latex}`;
    }
  }, [drawing.latex]);
  return <div ref={formula} role="region" tabIndex={0} aria-label="白板公式" style={{
    position: "absolute", overflow: "auto", color: drawing.color,
    left: `${drawing.left}%`, top: `${drawing.top}%`, width: `${drawing.width}%`, height: `${drawing.height}%`,
  }} />;
}

function WhiteboardItem({ drawing }: { drawing: WhiteboardDrawing }) {
  const markerId = `whiteboard-arrow-${useId().replaceAll(":", "")}`;
  const viewBox = `0 0 ${WHITEBOARD_WIDTH} ${WHITEBOARD_HEIGHT}`;
  if (drawing.kind === "text") {
    return <p style={{ left: `${drawing.left}%`, top: `${drawing.top}%`, width: `${drawing.width}%`, height: `${drawing.height}%` }}>{drawing.text}</p>;
  }
  if (drawing.kind === "latex") return <WhiteboardFormula drawing={drawing} />;
  if (drawing.kind === "chart") {
    return <div role="region" tabIndex={0} aria-label="白板数据图表" style={{ position: "absolute", overflow: "auto",
      left: `${drawing.left}%`, top: `${drawing.top}%`, width: `${drawing.width}%`, height: `${drawing.height}%`,
      background: "var(--workspace-panel, var(--ax-panel))" }}>
      <Suspense fallback={<p role="status">正在打开图表…</p>}><OpenMaicWhiteboardChart chart={drawing.chart} /></Suspense>
    </div>;
  }
  if (drawing.kind === "table") {
    const [header, ...rows] = drawing.rows;
    return <div role="region" tabIndex={0} aria-label="白板表格区域" style={{
      position: "absolute", left: `${drawing.left}%`, top: `${drawing.top}%`, width: `${drawing.width}%`, height: `${drawing.height}%`,
      overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
    }}>
      <table aria-label="白板表格" style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", background: "var(--workspace-panel, var(--ax-panel))" }}>
        <thead><tr>{header.map((cell, column) => <th key={column} scope="col" style={whiteboardCellStyle}>{cell}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>
          {row.map((cell, column) => <td key={column} style={whiteboardCellStyle}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </div>;
  }
  if (drawing.kind === "code") {
    return <div role="region" tabIndex={0} aria-label="白板代码" style={{ position: "absolute", overflow: "auto",
      left: `${drawing.left}%`, top: `${drawing.top}%`, width: `${drawing.width}%`, height: `${drawing.height}%`,
      background: "var(--workspace-panel, var(--ax-panel))" }}>
      <div>{drawing.fileName || drawing.language}</div>
      <pre style={{ position: "static", margin: 0 }}><code>{drawing.lines.map(line => line.content).join("\n")}</code></pre>
    </div>;
  }
  // User colors pass only through CSS color. SVG paint receives fixed currentColor, never a saved URL.
  const style = { color: drawing.color };
  if (drawing.kind === "shape") {
    const shape = whiteboardShapes[drawing.shape];
    return <svg className="fusion-scene-whiteboard-geometry fusion-scene-whiteboard-shape" role="img" aria-label={shape.label} viewBox={viewBox} style={style}>
      <svg x={drawing.x} y={drawing.y} width={drawing.width} height={drawing.height} viewBox="0 0 1000 1000" preserveAspectRatio="none">
        <path d={shape.path} fill="currentColor" />
      </svg>
    </svg>;
  }
  const { width, dashed, arrowStart, arrowEnd } = drawing;
  const arrow = `url(#${markerId})`;
  const markerSize = 3 * Math.max(2, width);
  return <svg className="fusion-scene-whiteboard-geometry" role="img" aria-label={arrowStart || arrowEnd ? "白板箭头" : "白板连线"} viewBox={viewBox} style={style}>
    {(arrowStart || arrowEnd) && <defs>
      <marker id={markerId} markerUnits="userSpaceOnUse" orient="auto-start-reverse" markerWidth={markerSize} markerHeight={markerSize} viewBox="0 0 10 10" refX="5" refY="5">
        <path d="M 0 0 L 10 5 L 0 10 Z" fill="currentColor" />
      </marker>
    </defs>}
    <line x1={drawing.startX} y1={drawing.startY} x2={drawing.endX} y2={drawing.endY} stroke="currentColor" strokeWidth={width}
      strokeDasharray={dashed ? `${width * 5} ${width * (width <= 8 ? 2.5 : 1.5)}` : undefined}
      markerStart={arrowStart ? arrow : undefined} markerEnd={arrowEnd ? arrow : undefined} />
  </svg>;
}

function DiagramActivity({ diagram, steps, position, disabled, onStep }: {
  diagram: SavedDiagram; steps: DiagramStep[]; position: number; disabled: boolean; onStep: (step: number) => void;
}) {
  const [count, setCount] = useState(1);
  const [selected, setSelected] = useState(diagram.order[0]);
  const [focusEdges, setFocusEdges] = useState(false);
  const scripted = diagramPlaybackLength(steps) > 0;
  const visible = new Set(diagram.order.slice(0, count));
  const annotations = new Map<string, string>();
  const nodeStates = new Map<string, boolean>();
  let highlight: string | undefined;
  for (const action of steps.slice(0, position)) {
    if (action.kind === "reveal") visible.add(action.node);
    if (action.kind === "highlight") highlight = action.node;
    if (action.kind === "annotation" && action.text) annotations.set(action.node, action.text);
    if (action.kind === "state") {
      for (const [node, active] of action.nodes) nodeStates.set(node, active);
    }
  }
  const action = steps[position - 1];
  const ordered = diagram.order.map(id => diagram.nodes.find(node => node.id === id)!);
  const labels = new Map(ordered.map(node => [node.id, node.label]));
  const provided = ordered.every(node => node.position !== undefined);
  const columns = Math.ceil(Math.sqrt(ordered.length));
  const positions = ordered.map((node, index) => provided ? node.position!
    : { x: index % columns, y: Math.floor(index / columns) });
  const xs = positions.map(position => position.x), ys = positions.map(position => position.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const coordinates = new Map(ordered.map((node, index) => [node.id, {
    x: width ? 24 + (positions[index].x - left) / width * 592 : 320,
    y: height ? 24 + (positions[index].y - top) / height * 272 : 160,
  }]));
  const revealed = diagram.edges.filter(edge => visible.has(edge.from) && visible.has(edge.to));
  const focused = ordered.find(node => node.id === (visible.has(selected) ? selected : diagram.order[0]));
  const filter = focusEdges && revealed.length > 1;
  const edges = filter ? revealed.filter(edge => edge.from === focused?.id || edge.to === focused?.id) : revealed;
  const marker = `diagram-arrow-${useId().replaceAll(":", "")}`;
  return <>
    {diagram.description && <p>{diagram.description}</p>}
    <svg role="img" aria-label="图表节点与连线" viewBox="0 0 640 320" width="100%" style={{ maxHeight: "20rem" }}>
      <defs><marker id={marker} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto" viewBox="0 0 8 8">
        <path d="M0 0 L8 4 L0 8 Z" fill="currentColor" />
      </marker></defs>
      {edges.map(edge => {
        const from = coordinates.get(edge.from)!, to = coordinates.get(edge.to)!;
        const distance = Math.hypot(to.x - from.x, to.y - from.y);
        if (!distance) return <circle key={edge.id} cx={from.x + 9} cy={from.y - 9} r="9" fill="none" stroke="currentColor" />;
        const tip = Math.min(distance / 3, 13);
        return <line key={edge.id} x1={from.x} y1={from.y}
          x2={to.x - (to.x - from.x) / distance * tip} y2={to.y - (to.y - from.y) / distance * tip}
          stroke="currentColor" markerEnd={`url(#${marker})`} />;
      })}
      {ordered.filter(node => visible.has(node.id)).map(node => {
        const { x, y } = coordinates.get(node.id)!;
        const active = nodeStates.get(node.id);
        return <g key={node.id} data-highlighted={highlight === node.id ? true : undefined}
          data-active={active} opacity={active === undefined ? undefined : active ? 1 : 0.35}>
          <circle cx={x} cy={y} r="8" fill="currentColor" />
          {highlight === node.id && <circle cx={x} cy={y} r="12" fill="none" stroke="currentColor" strokeWidth="2" />}
          <text x={x} y={y + 18} textAnchor={x < 40 ? "start" : x > 600 ? "end" : "middle"} fill="currentColor" fontSize="12">
            {node.label.length > 28 ? `${node.label.slice(0, 27)}…` : node.label}
          </text></g>;
      })}
    </svg>
    {scripted ? <>
      <div className="tide-diagram-actions" role="group" aria-label="图表动作">
        <AaosButton disabled={disabled || position === 0} onClick={() => onStep(position - 1)}>上一个图表动作</AaosButton>
        <AaosButton disabled={disabled || position === steps.length} onClick={() => onStep(position + 1)}>下一个图表动作</AaosButton>
      </div>
      <p role="status">{action?.kind === "unsupported" ? "此动作没有可用于图表的目标或内容。" : action?.text}</p>
    </> : <>
    <div className="tide-diagram-actions" role="group" aria-label="图表节点顺序">
      <AaosButton disabled={count <= 1} onClick={() => {
        if (selected === diagram.order[count - 1]) setSelected(diagram.order[count - 2]);
        setCount(count - 1);
      }}>收起上一个节点</AaosButton>
      <AaosButton disabled={count >= ordered.length} onClick={() => setCount(count + 1)}>显示下一个节点</AaosButton>
    </div>
    {steps.length > 0 && <p>已保存的图表动作暂不可回放，可手动查看节点。</p>}
    </>}
    <ul className="tide-diagram-node-list" aria-label="已显示节点">{ordered.filter(node => visible.has(node.id)).map(node => {
      const active = nodeStates.get(node.id);
      const description = [highlight === node.id ? "讲解已高亮" : "", active === undefined ? "" : active ? "节点已激活" : "节点未激活"]
        .filter(Boolean).join("，");
      return <li key={node.id}>
        <button type="button" className="aaos-button" data-variant="secondary" aria-pressed={focused?.id === node.id} aria-description={description || undefined}
          onClick={() => setSelected(node.id)}>{node.label}</button>
        {annotations.has(node.id) && <span> · {annotations.get(node.id)}</span>}
      </li>;
    })}</ul>
    {focused?.details && <p>{focused.details}</p>}
    {revealed.length > 1 && <div className="tide-diagram-focus">
      <AaosButton aria-pressed={focusEdges} onClick={() => setFocusEdges(active => !active)}>只看所选节点的连线</AaosButton>
      <span aria-live="polite">{filter ? `「${focused?.label}」关联 ${edges.length} 条，已展示范围共 ${revealed.length} 条` : `已展示 ${edges.length} 条连线`}</span>
    </div>}
    {edges.length > 0 && <ul className="tide-diagram-edge-list" aria-label="已显示连线">{edges.map(edge => <li key={edge.id}>
      {labels.get(edge.from)} → {labels.get(edge.to)}{edge.label ? `（${edge.label}）` : ""}
    </li>)}</ul>}
  </>;
}

/** A human-selected view of stored Core candidates. Reviewable HTML opens in a separate preview. */
export function OpenMaicScenePanel({ onOpenModelSettings, onOpenPractice, readerSource, onLeaveState, buildRequest, resume:sceneResume, initialScene, initialSourcePin }: {
  onOpenModelSettings?:()=>void;
  initialScene?: DocumentPin;
  initialSourcePin?: DocumentPin;
  resume?: SceneResume;
  buildRequest?: number;
  onOpenPractice?: (preparation: PblPracticeSnapshot) => void;
  readerSource?: DocumentPin;
  onLeaveState?: (state: "ready" | "busy" | "dirty") => void;
} = {}) {
  const working = useOptionalCoreWorkingState(), identity = working?.server;
  const [rows, setRows] = useState<ListedScene[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<DocumentSummaryDto[]>([]);
  const [scene, setScene] = useState<SavedScene | null>(null), [step, setStep] = useState(0);
  const [videoRun, setVideoRun] = useState<{ cycle: number; outcome?: VideoOutcome }>({ cycle: 0 });
  const resetVideo = () => setVideoRun(current => ({ cycle: current.cycle + 1 }));
  const [preparation, setPreparation] = useState<DocumentDto | null>(null);
  const [sliderProgress, setSliderProgress] = useState<SliderProgress | null>(null);
  const [savedSliderProgress, setSavedSliderProgress] = useState<SliderProgress | null>(null);
  const [preview, setPreview] = useState<{ scene: SavedScene; scope: string } | null>(null);
  const previewScope = identity && working?.status === "ready" && !identity.recovery_requires_confirmation
    ? JSON.stringify([identity.workspace_id, identity.restore_epoch]) : null;
  // Page navigation can still be saving when a lesson opens. Its journal and
  // the position document share an identity but have independent revisions.
  // Read the position now. Writes and interactive previews still require ready.
  const workspaceScope = identity && working && !identity.recovery_requires_confirmation
    && (working.status === "ready" || working.status === "unsaved" || working.status === "saving")
    ? JSON.stringify([identity.workspace_id, identity.restore_epoch]) : null;
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [fault, setFault] = useState<{ cause: unknown }>();
  const [generationBusy, setGenerationBusy] = useState(false);
  const [offlineState, setOfflineState] = useState<OfflineState>("closed");
  const offlineOpen = offlineState !== "closed", offlineBusy = offlineState === "busy";
  const [goalDirty,setGoalDirty]=useState(false);
  const [builder,setBuilder]=useState<{scope:string;doc:DocumentDto;goal:string}>();
  const activeBuilder=builder&&readerSource&&builder.scope===workspaceScope&&
    sameValue(documentPin(builder.doc),documentPin(readerSource))?builder:undefined;
  const otherPending=!!readerSource&&!!working?.state.pending_openmaic&&
    !sameValue(working.state.pending_openmaic.material,documentPin(readerSource));
  async function prepareLesson(){
    if(!readerSource||!workspaceScope||!identity||otherPending)return;
    await act(async current=>{
      const doc=await readSelectedMaterial(documentPin(readerSource));
      if(!current())return;
      const goal=await savedLearningGoal(doc,identity).catch(()=>"");
      if(current())setBuilder({scope:workspaceScope,doc,goal});
    },"未能核对材料版本，未调用模型。");
  }
  const [dirty, setDirty] = useState(false);
  const [writeBusy, setWriteBusy] = useState(false);
  const [positionReady, setPositionReady] = useState(false), [answersDirty, setAnswersDirty] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(false);
  const companionId = useId();
  const [review, setReview] = useState<{goal: string} | null>(null);
  const companionPane = useRef<HTMLElement>(null);
  useEffect(() => {
    if (review) companionPane.current?.focus();
  }, [review]);
  const companionTrigger = useRef<HTMLButtonElement>(null);
  const answers = useRef<HTMLFieldSetElement>(null);
  const transcript = useRef<HTMLElement>(null);
  const stepsNav = useRef<HTMLElement>(null);
  function reveal(target: HTMLElement | null) {
    target?.focus({preventScroll:true});
    target?.scrollIntoView?.({block:"start"});
  }
  const historicalId = useId();
  const [showDetails, setShowDetails] = useState(false);
  const [tools,setTools] = useState<HTMLDivElement|null>(null);
  const [historicalSource, setHistoricalSource] = useState<DocumentDto | null>(null);
  const [material, setMaterial] = useState<DocumentDto | null>(null);
  const [companionDirty, setCompanionDirty] = useState(false);
  const companionLock = useRef(false);
  function companionChanged(value: boolean) {
    companionLock.current = value;
    setCompanionDirty(value);
  }
  const dirtyQuestions = useRef(new Set<string>());
  const position = useRef<ScenePosition | null>(null), epoch = useRef(0), lock = useRef(false);
  const owner = useRef(`openmaic-scene:${crypto.randomUUID()}`).current;
  const seen = useRef(new Set<string>());
  const knownIds = useRef(new Set<string>());
  useEffect(() => {
    epoch.current++; position.current = null; setScene(null); setStep(0); setBusy(false); setWriteBusy(false); lock.current = false;
    resetVideo();
    setMaterial(null); setReview(null); setHistoricalSource(null); companionChanged(false); setCompanionOpen(false);
    setPreparation(null);
    setSliderProgress(null); setSavedSliderProgress(null);
    setDirty(false); setPositionReady(false); setAnswersDirty(false); dirtyQuestions.current.clear(); setMessage(""); setError(""); setFault(undefined); setRows([]); setRemaining([]); setCursor(null); seen.current.clear(); knownIds.current.clear();
    return () => { epoch.current++; };
  }, [identity?.workspace_id, identity?.restore_epoch, identity?.recovery_requires_confirmation]);
  useEffect(() => { setPreview(null); }, [previewScope, scene]);
  // A catalog or fixed-version read can temporarily disable controls, but
  // only pending writes and edited content belong to the navigation guard.
  const draftUnresolved = offlineState === "dirty" || goalDirty || dirty || answersDirty
    || companionDirty || !!position.current?.unresolved;
  const protectedWrite = writeBusy || generationBusy || offlineBusy;
  const leaveState = protectedWrite ? "busy" : draftUnresolved ? "dirty" : "ready";
  useEffect(() => { onLeaveState?.(leaveState); }, [leaveState, onLeaveState]);
  useEffect(() => {
    if (!readerSource || !workspaceScope) return;
    const token = epoch.current;
    queueMicrotask(() => { if (epoch.current === token) void list(); });
  }, [workspaceScope, readerSource?.document_id, readerSource?.version, readerSource?.content_sha256]);
  useEffect(() => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: leaveState !== "ready" } })); }, [owner, leaveState]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } })); }, [owner]);
  async function act(work: (current: () => boolean) => Promise<void>, fallback = "操作未确认，请先核对原内容。", writing = false) {
    if (lock.current || generationBusy || offlineBusy) return;
    lock.current = true; setBusy(true); setWriteBusy(writing); setMessage(""); setError(""); setFault(undefined); const token = epoch.current;
    const current = () => token === epoch.current;
    try { await work(current); }
    catch (cause) {
      if (current()) {
        const summary = coreFailureReason(cause) ?? userErrorMessage(cause instanceof Error ? cause.message : null);
        setMessage("");
        setError(summary === userErrorMessage(null) ? fallback : summary);
        setFault({ cause });
      }
    }
    finally { if (current()) { lock.current = false; setBusy(false); setWriteBusy(false); } }
  }
  async function list(more = false) {
    await act(async current => {
      const buffered = more && remaining.length > 0;
      const next = more && !buffered ? cursor : null;
      if (next && seen.current.has(next)) throw new Error("文档分页重复，请刷新列表。");
      const page = buffered ? { documents: remaining, next_cursor: cursor }
        : await coreCommand<DocumentsListDto>("documents_list", next ? { cursor: next } : {});
      if (!current()) return;
      if (!Array.isArray(page.documents) || new Set(page.documents.map(r => r.document_id)).size !== page.documents.length)
        throw new Error("文档列表无法核对。");
      const ids = more ? knownIds.current : new Set<string>();
      if (readerSource && !buffered) page.documents.forEach(doc => ids.add(doc.document_id));
      const { scenes, unverified } = await listSceneCandidates(page.documents.slice(0, sceneBatchSize), readerSource
        ? { material: readerSource, workspace: identity!.workspace_id, knownIds: ids } : undefined);
      if (!current()) return;
      knownIds.current = ids;
      if (!more) seen.current.clear();
      if (next) seen.current.add(next);
      setRows(old => more ? [...old, ...scenes.filter(row => !old.some(x => x.document_id === row.document_id))] : scenes);
      setRemaining(page.documents.slice(sceneBatchSize));
      setCursor(page.next_cursor);
      const hint = scenes.length ? "打开课件时会核对版本。" : "本批文档暂无可核对的课件。";
      setMessage(unverified ? hint + `有 ${unverified} 份文档暂时无法核对，请在资料页查看。` : hint);
    }, "课件列表读取失败，请重新浏览。");
  }
  useEffect(() => {
    if (!initialScene || !workspaceScope) return;
    const token = epoch.current;
    queueMicrotask(() => { if (token === epoch.current) void open(documentPin(initialScene), initialSourcePin, sceneResume); });
  }, [workspaceScope, sceneResume, initialScene, initialSourcePin]);
  async function open(expected: DocumentPin, sourcePin?: DocumentPin, expectedPosition?: SceneResume) {
    if (dirty || answersDirty || companionLock.current || position.current?.unresolved) { setFault(undefined); setError("先保存或核对当前作答、伴学草稿与阅读位置，再切换场景。"); return; }
    await act(async current => {
      if (readerSource && !sourcePin) throw new Error("材料版本无法核对。");
      const read = await readSceneCandidate(expected.document_id, expected, sourcePin);
      if (!current()) return;
      if (!sameValue(documentPin(read.document), expected)) throw new Error("当前结果已变化，保留原先生成的固定版本。");
      // A legacy position pins its scene but not its original. A reader may inspect a
      // historical scene without its source; claiming a successful *resume* is stricter.
      if (expectedPosition && !sourcePin) {
        try {
          const pinned = read.source;
          const original = pinnedDocument(await coreCommand<DocumentDto>("document_version",
            { document_id: pinned.document_id, version: pinned.version }), pinned.document_id);
          if (!sameValue(documentPin(original), pinned)) throw new Error();
        } catch {
          throw new Error(`无法核对这节课绑定的材料 V${read.source.version}，已保留原阅读位置。请返回课程目录后重试。`);
        }
        if (!current()) return;
      }
      if (scene && read.quizReadFailure) {
        setError("新测验无法完整读取，已保留当前课件。");
        setFault({cause:{document:documentPin(read.document), reason:read.fallback}});
        return;
      }
      let savedPosition: ScenePosition | null = null, savedStep = 0, knownPosition = false;
      let savedSlider = read.slider ? initialSliderProgress(read.slider) : null;
      if ((!read.fallback || read.slider || diagramPlaybackLength(read.diagramSteps)) && identity && workspaceScope) {
        savedPosition = await ScenePosition.open(read, identity.workspace_id);
        if (!current()) return;
        try {
          if (read.slider) savedSlider = await savedPosition.readSlider();
          else savedStep = await savedPosition.read(expectedPosition);
          knownPosition = true;
        }
        catch (cause) {
          if (expectedPosition) throw new Error("保存的讲解位置已变化，请返回课程目录重新核对。");
          if (current()) {
            setError(read.slider ? "实验进度暂时无法核对，可以预览实验。" : "课件可读，阅读位置无法核对，原位置暂不覆盖。");
            setFault({ cause });
          }
        }
        if (!current()) return;
      }
      if (expectedPosition && (!knownPosition || read.slider)) throw new Error("未能核对保存的讲解位置，请返回课程目录。");
      if (dirtyQuestions.current.size) throw new Error("已保留原场景，请先保存或核对作答。");
      if (companionLock.current) throw new Error("请先保存或核对伴学草稿。");
      setMaterial(null); setReview(null); setHistoricalSource(null); setShowDetails(false); setPreparation(null); setCompanionOpen(false);
      setScene(read); position.current = savedPosition; setStep(savedStep); setDirty(false); setPositionReady(knownPosition);
      resetVideo();
      setSliderProgress(savedSlider); setSavedSliderProgress(savedSlider);
      setMessage(read.slider ? "已打开固定版本的数值绘制实验。" : knownPosition
        ? (savedPosition?.hasRecord ? "已打开固定场景版本与保存的阅读位置。" : "已打开固定版本课件，尚未保存阅读位置。")
        : read.fallback ? "" : "已打开固定版本课件；位置记录与工作区状态核对后才能保存阅读位置。");
    });
  }
  async function save() {
    await act(async current => {
      const p = position.current;
      if (!p || !identity || working?.status !== "ready" || !positionReady || identity.recovery_requires_confirmation) throw new Error("请先确认当前工作区与阅读位置状态。");
      if (scene?.slider && sliderProgress) {
        await p.saveSlider(sliderProgress);
        if (current()) { setSavedSliderProgress(sliderProgress); setMessage("实验进度已保存并读回。"); }
        return;
      }
      await p.save(step);
      if (current()) { setDirty(false); setMessage("阅读位置已保存并读回；未记录成绩或掌握。"); }
    }, "保存结果未确认，请先读取已保存进度。", true);
  }
  async function resume() {
    await act(async current => {
      if (!position.current) throw new Error("当前工作区没有可读取的位置记录。");
      if (scene?.slider) {
        const read = await position.current.readSlider();
        if (current()) { setSliderProgress(read); setSavedSliderProgress(read); setPositionReady(true); setMessage("已读取固定场景版本的实验进度。"); }
        return;
      }
      const read = await position.current.read();
      if (current()) { setStep(read); resetVideo(); setDirty(false); setPositionReady(true); setMessage("已读取固定场景版本的保存位置。"); }
    }, "已保存进度读取失败，当前内容保留。");
  }
  async function openSliderHtml() {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!scene || !invoke || !previewScope || preview?.scene !== scene || preview.scope !== previewScope) return;
    await act(async current => {
      const html = await readReviewedSliderPreview(scene);
      if (!current()) return;
      try { await invoke("open_openmaic_html_preview", { html }); }
      catch (cause) {
        if (current()) { setError("原始互动预览暂时无法打开，可继续使用本页的本地实验。"); setFault({ cause }); }
        return;
      }
      if (current()) setMessage("已打开独立互动预览，保存进度请使用本页实验。");
    });
  }
  const action = scene?.steps[step];
  const playback: VideoPlayback | undefined = action?.kind === "video" && action.elementId ? {
    ...videoRun, elementId: action.elementId, disabled: busy,
    finish: outcome => setVideoRun(current => current.cycle === videoRun.cycle && !current.outcome ? { ...current, outcome } : current),
  } : undefined;
  const whiteboard = scene ? whiteboardAt(scene.steps, step) : null;
  const scriptedDiagram = diagramPlaybackLength(scene?.diagramSteps) > 0;
  function moveTo(next: number) {
    setStep(next); resetVideo();
    if (positionReady) setDirty(true);
  }
  async function openMaterial(target: "reader" | "companion", goal?: string) {
    if (!scene) return;
    const pin = scene.source;
    await act(async current => {
      const selected = await coreCommand<DocumentDto>("document_version", { document_id: pin.document_id, version: pin.version });
      if (!current()) return;
      if (selected.document_id !== pin.document_id || selected.version !== pin.version || selected.content_sha256 !== pin.content_sha256)
        throw new Error("场景所绑定的材料版本无法核对。");
      if (target === "reader") { setHistoricalSource(selected); setShowDetails(false); }
      else {
        setMaterial(selected);
        if (goal) {
          setReview({goal});
          setCompanionOpen(true);
        }
      }
    });
  }
  async function prepareMilestone(id: string) {
    if (!scene?.project || !identity || !previewScope) return;
    await act(async current => {
      const document = await saveProjectPreparation(scene, id, identity.workspace_id);
      if (current()) setPreparation(document);
    }, undefined, true);
  }
  const speech = scene && !scene.fallback && scene.steps.length && scene.steps.every(item=>item.kind==="speech") ? scene.steps : null;
  const stepLocked = busy || generationBusy || Boolean(position.current?.unresolved);
  function seek(index:number) {
    if (!speech || stepLocked || !Number.isInteger(index) || index<0 || index>=speech.length) return;
    setShowDetails(false);
    setHistoricalSource(null);
    if (index!==step) moveTo(index);
  }
  const toggleSource = () => historicalSource ? setHistoricalSource(null) : void openMaterial("reader");
  const versionText = scene?.sourceStatus === "current" ? "绑定材料仍为当前版本"
    : scene?.sourceStatus === "historical" ? "绑定历史材料，未自动改用新版" : "材料当前性暂未核对";
  const canAuthor = readerSource && workspaceScope && !activeBuilder && !offlineOpen;
  const generate = canAuthor && (otherPending ?
    <p>另一份材料的课件请求待核对。请从「学习库 → 课程 → 课程工具 → 浏览已存课件」核对原请求，避免重复生成。</p>:
    <button type="button" disabled={busy||generationBusy} onClick={()=>void prepareLesson()}><BookOpenCheck size={16}/>用此材料生成课件</button>);
  const studying = !!scene && !offlineOpen;
  const onlyCurrent = !!(scene && studying && rows.length===1 && sameValue(documentPin(scene.document),documentPin(rows[0])));
  const sceneIntro = scene && <>
    <div className="tide-lesson-heading">
      <h3>{scene.title}</h3>
      <GlassSegments aria-label="课堂视图">
        <button type="button" aria-pressed={!historicalSource&&!showDetails} disabled={busy}
          onClick={()=>{setHistoricalSource(null);setShowDetails(false);}}>{scene.questions.length?"练习":scene.slider||scene.diagram?"互动":"讲解"}</button>
        <button type="button" aria-controls={historicalId} aria-pressed={!!historicalSource} disabled={busy||generationBusy}
          aria-label={historicalSource?"收起固定材料":"查看固定材料"} onClick={toggleSource}>原文</button>
        <button type="button" aria-pressed={showDetails} disabled={busy} onClick={()=>{setHistoricalSource(null);setShowDetails(true);}}>详情</button>
      </GlassSegments>
    </div>
    <section id={historicalId} hidden={!historicalSource} aria-label="课件固定材料" className="fusion-scene-source">
      {historicalSource && <>
        <h4>{documentDisplayTitle(historicalSource.title)} · 材料版本 {historicalSource.version}</h4>
        <pre tabIndex={0}>{historicalSource.text_projection}</pre>
      </>}
    </section>
    <section hidden={!showDetails} className="tide-lesson-details" aria-label="呈现范围" tabIndex={0}>
      <h4>呈现范围</h4>
      <p>场景版本 {scene.document.version} · {versionText}</p>
      {scene.outlineSlide && <p>本页按大纲生成。请对照材料核实结论和引文。</p>}
      <ul>{scene.limitations.map(text => <li key={text}>{text}</li>)}</ul>
    </section>
  </>;
  return <section className="imported-course-panel fusion-classroom tide-lesson" aria-label="已生成课件" data-studying={studying}>
    <div className="fusion-classroom-body" data-authoring={!readerSource || !!activeBuilder || offlineOpen || undefined} data-companion={Boolean(studying && companionOpen)}>
    <nav className="fusion-scene-index" aria-label="场景文档">
    {scene && studying && <>
      {speech && <>
        <div className="tide-syllabus-title"><h4>讲解　{step+1} / {speech.length}</h4><span><History size={16}/>课件 V{scene.document.version}</span></div>
        <ol className="tide-syllabus-steps">{speech.map((item,index)=><li key={item.id}>
          <button type="button" disabled={stepLocked} aria-current={step===index?"step":undefined}
            aria-label={`转到第 ${index+1} 步`} title={item.text} onClick={()=>seek(index)}>
            <b>{String(index+1).padStart(2,"0")}</b><span>{item.text}</span>
          </button>
        </li>)}</ol>
      </>}
      <section className="tide-syllabus-group">
        <h4>本节材料</h4>
        <button type="button" className="tide-material-link" aria-controls={historicalId} aria-expanded={!!historicalSource}
          disabled={busy||generationBusy} onClick={toggleSource}><BookOpen size={17}/>材料 V{scene.source.version} · {historicalSource?"收起原文":"回看原文"}</button>
        {readerSource && "title" in readerSource && typeof readerSource.title==="string" && readerSource.document_id===scene.source.document_id &&
          readerSource.version===scene.source.version && <small>{documentDisplayTitle(readerSource.title)}</small>}
        <small>{versionText}</small>
      </section>
      {readerSource && <section className="tide-syllabus-group">
        <h4>课程工具</h4>
        <div className="tide-course-tools" ref={setTools}>{generate}</div>
        {scene.lectureText !== undefined && <small>手写讲解 · 待复核，阅读不计成绩</small>}
      </section>}
    </>}
    <div className="tide-syllabus-title"><h4>{studying&&!readerSource?"课程工具":"已存课件"}</h4>
    <button type="button" aria-label={readerSource ? "刷新此材料的课件" : "浏览课件"} disabled={busy || generationBusy || offlineOpen || Boolean(readerSource && !workspaceScope)}
      onClick={() => void list()}><RefreshCw size={15}/>{readerSource?"刷新":"浏览课件"}</button></div>
    {readerSource && !workspaceScope && <p>请先确认工作区，再读取材料课件。</p>}
    {studying&&!readerSource&&scene?.lectureText!==undefined && <small>手写讲解 · 待复核，阅读不计成绩</small>}
    <ul className="tide-scene-list" data-current-only={onlyCurrent||undefined}>{rows.map(row => {
      const title = documentDisplayTitle(row.title, true);
      const sourceLabel = row.sourcePin && readerSource
        ? `材料版本 ${row.sourcePin.version}${row.sourcePin.version < readerSource.version ? "（历史）" : ""}` : "";
      return <li key={row.document_id}>
        <button type="button" aria-current={scene && sameValue(documentPin(scene.document), documentPin(row)) ? "page" : undefined}
          aria-label={`打开场景 ${title}`} aria-description={`候选课件，版本 ${row.version} ${sourceLabel}${row.resume ? " 继续讲解" : ""}`.trim()}
          disabled={busy || generationBusy || offlineOpen || dirty || answersDirty || companionDirty || Boolean(position.current?.unresolved)}
          onClick={() => void open(documentPin(row), row.sourcePin)}>
          <span>{onlyCurrent?"重新打开本课件":title}</span>{!onlyCurrent && <small>候选课件 <span>版本 {row.version}</span></small>}
          {sourceLabel && !onlyCurrent && <small>{sourceLabel}{row.resume && <strong>继续讲解</strong>}</small>}
        </button>
      </li>;
    })}</ul>
    {cursor || remaining.length ? <button type="button" disabled={busy || generationBusy || offlineOpen} onClick={() => void list(true)}>读取更多场景文档</button> : null}
    </nav>
    <div className="fusion-scene-main">
    {!studying && !offlineOpen && readerSource && <h3>此材料的课堂</h3>}
    {readerSource && identity && !identity.recovery_requires_confirmation && !initialScene && !activeBuilder &&
      <OpenMaicOfflineLecture key={JSON.stringify([identity.workspace_id, identity.restore_epoch, documentPin(readerSource)])}
        triggerHost={studying ? tools : null} source={documentPin(readerSource)} ready={working?.status === "ready" && !!workspaceScope}
        blocked={!workspaceScope || busy || generationBusy || dirty || answersDirty || companionDirty || Boolean(position.current?.unresolved)}
        onState={setOfflineState}
        onStored={doc => {
          const row = { ...documentPin(doc), title: doc.title, source_id: doc.source_id, source_revision: doc.source_revision,
            sourcePin: documentPin(readerSource) };
          setRows(old => [row, ...old.filter(item => item.document_id !== row.document_id)]);
          setMessage(""); setError(""); setFault(undefined);
        }}
        onOpen={doc => void open(documentPin(doc), documentPin(readerSource))} />}
    {!studying && generate}
    {workspaceScope && !initialScene && (!readerSource||activeBuilder) && <OpenMaicLocalGeneration onOpenModelSettings={onOpenModelSettings} openRequest={buildRequest}
      pinnedMaterial={activeBuilder?.doc} initialGoal={activeBuilder?.goal} onGoalDirty={setGoalDirty}
      key={workspaceScope+(activeBuilder?.doc.content_sha256??"")} onBusy={setGenerationBusy} openedScene={scene?.document}
      blocked={busy || dirty || answersDirty || companionDirty || Boolean(position.current?.unresolved)}
      onOpen={pin => void open(pin,readerSource?documentPin(readerSource):undefined)} />}
    {scene ? <article className="fusion-scene-stage" hidden={offlineOpen} aria-label="固定版本课件"
      data-alternate={!!historicalSource || showDetails} data-literal={scene.lectureText!==undefined}>
      {sceneIntro}
      {!scene.project && !scene.slider && !scene.diagram && !scene.fallback && scene.steps.length>0 &&
          <nav className="lesson-steps" tabIndex={-1} ref={stepsNav} aria-label="讲解步骤">
            <button type="button" aria-label="上一步讲解" disabled={stepLocked || step===0} onClick={()=>moveTo(step-1)}><ChevronLeft size={17}/>上一步</button>
            {speech && speech.length>1 && <input type="range" min={1} max={speech.length} value={step+1}
              disabled={stepLocked} aria-label="讲解进度" aria-valuetext={`第 ${step+1} 步，共 ${speech.length} 步`} onChange={event=>seek(event.currentTarget.valueAsNumber-1)}/>}
            <span>第 {step + 1} / {scene.steps.length} 步</span>
            <button type="button" aria-label="下一步讲解" disabled={stepLocked || step === scene.steps.length - 1
              || Boolean(playback && !playback.outcome)} onClick={() => moveTo(step + 1)}>下一步<ChevronRight size={17}/></button>
            {action?.text && action.kind !== "video" && <XiaoqiVoiceButton text={action.text}
              scope={JSON.stringify([scene.document.document_id,scene.document.version,scene.document.content_sha256,step])}
              disabled={stepLocked}/>}
            <button type="button" onClick={()=>reveal(transcript.current)}>本步讲解</button>
          </nav>}
      <div className="tide-scene-position" role="group" aria-label="课件阅读位置">
        <button ref={companionTrigger} type="button" aria-controls={companionId} aria-expanded={companionOpen}
          aria-label={companionOpen?"收起伴学":"打开伴学"} onClick={() => setCompanionOpen(value=>!value)}>
          {companionOpen?<><X size={16}/>收起伴学</>:<><MessageCircleQuestion size={17}/>就这段提问</>}
        </button>
        {(!scene.fallback || scriptedDiagram) && <>
          {dirty && !position.current?.unresolved ? <button type="button" disabled={busy} onClick={() => { setDirty(false); setMessage("本地阅读位置未保存；原保存位置未改变。"); }}>不保存本地阅读位置</button> : null}
          <button type="button" disabled={busy || !position.current} onClick={() => void resume()}><History size={17}/>读取已保存位置</button>
          <button className="lesson-build-primary" type="button" disabled={busy || !positionReady || working?.status !== "ready" || !position.current || Boolean(position.current.unresolved)} onClick={() => void save()}><Save size={16}/>保存阅读位置</button>
        </>}
      </div>
      {scene.questions.length>0 && !scene.fallback && (scene.lectureText !== undefined || scene.staticSlide || scene.slide || whiteboard) &&
        <button className="lesson-answer-link" type="button" disabled={busy} onClick={()=>reveal(answers.current)}>前往作答</button>}
      {scene.lectureText !== undefined &&
        <div className="offline-lecture-reading" tabIndex={0} key={scene.document.document_id}>
          <div className="offline-lecture-body" role="region" aria-label="手写讲解正文">{scene.lectureText}</div>
        </div>}
      {scene.project ? <section className="tide-project-practice" aria-label="项目实践"><h4>{scene.project.title}</h4>
        <p>{scene.project.description}</p>
        {scene.project.objective && <p><strong>学习目标</strong>　{scene.project.objective}</p>}
        <ol>{scene.project.milestones.map(milestone => <li key={milestone.id}>
          <strong>{milestone.title}</strong>
          {milestone.description && <p>{milestone.description}</p>}
          {milestone.microtasks.length > 0 && <ol>{milestone.microtasks.map(task => <li key={task.id}>
            {task.title}{task.description && <p>{task.description}</p>}
          </li>)}</ol>}
          <AaosButton variant="secondary" disabled={busy || !previewScope}
            aria-label={`为「${milestone.title}」保存实践准备正文`} onClick={() => void prepareMilestone(milestone.id)}>
            <Save size={16} aria-hidden="true"/>保存实践准备
          </AaosButton>
        </li>)}</ol>
        {preparation && <>
          <p role="status">已读回准备正文「{preparation.title}」，可在学习目标与资料的本地准备文档中重开。</p>
          {onOpenPractice && <AaosButton variant="primary" onClick={() => onOpenPractice(practiceSnapshot(preparation))}>前往学习目标与资料</AaosButton>}
        </>}
      </section> : scene.slider || scene.diagram ? <section className="tide-interactive-stage" tabIndex={-1} aria-label={scene.slider ? "数值绘制实验" : "结构化图表"}>
        <p>{scene.slider ? "保存后可在本版场景继续实验。"
          : scriptedDiagram ? "可逐步回放图表讲解并保存阅读位置。" : "可逐步查看节点和连线，关闭后预览重置。"}</p>
        {previewScope && preview?.scope === previewScope && preview.scene === scene ? <>
          {scene.slider && sliderProgress &&
            <SliderActivity slider={scene.slider} progress={sliderProgress} disabled={busy || Boolean(position.current?.unresolved)} onChange={setSliderProgress} />}
          {scene.diagram && <DiagramActivity diagram={scene.diagram} steps={scene.diagramSteps ?? []} position={step}
            disabled={busy || Boolean(position.current?.unresolved)} onStep={moveTo} />}
          <div className="tide-interactive-toolbar" role="group" aria-label="交互预览操作">
            {scene.slider && sliderProgress && <>
              <AaosButton variant="primary" disabled={busy || !positionReady || working?.status !== "ready" || !position.current || Boolean(position.current.unresolved)}
                onClick={() => void save()}>保存实验进度</AaosButton>
              <AaosButton variant="secondary" disabled={busy || !position.current} onClick={() => void resume()}>读取已保存实验进度</AaosButton>
              {scene.reviewedSliderHtml && typeof window.__TAURI__?.core?.invoke === "function" &&
                <AaosButton variant="ghost" disabled={busy} onClick={() => void openSliderHtml()}>打开原始互动预览</AaosButton>}
            </>}
            <AaosButton variant="ghost" disabled={busy} onClick={() => setPreview(null)}>关闭本地交互预览</AaosButton>
          </div>
          <OpenMaicMoreBelow />
        </> : <div className="tide-diagram-actions"><AaosButton variant="primary" disabled={busy || !previewScope}
          onClick={() => { if (previewScope) { setSliderProgress(savedSliderProgress); setPreview({ scene, scope: previewScope }); } }}>打开本地交互预览</AaosButton></div>}
      </section> : scene.fallback ? <p role="status">{scene.fallback}</p> : <>
        {scene.staticSlide ? <FixedMediaSlide key={JSON.stringify([identity?.workspace_id, identity?.restore_epoch,
          scene.document.document_id, scene.document.version, scene.document.content_sha256])}
          slide={scene.staticSlide} focusElement={action?.elementId} playback={playback} /> :
          scene.slide && scene.lectureText === undefined ? <TextSlide slide={scene.slide} reflow={scene.outlineSlide} focusElement={action?.elementId} /> : null}
        {whiteboard && <section className="fusion-scene-whiteboard" aria-label="讲解白板">
          <h6>讲解白板</h6>
          <div className="fusion-scene-whiteboard-canvas">
            {whiteboard.map(drawing => <WhiteboardItem key={drawing.id} drawing={drawing} />)}
          </div>
        </section>}
        {scene.quizWarning && <p role="alert">{scene.quizWarning}</p>}
        {scene.questions.length ? <fieldset ref={answers} tabIndex={-1} className="lesson-answers" disabled={busy}><legend>课件作答</legend>{scene.questions.map((q, index) => <Question key={`${scene.document.document_id}:${scene.document.version}:${q.id}`} question={q}
          group={`${scene.document.document_id}:${q.id}`} stored={{ document: scene.document }} order={scene.order}
          onReview={previewScope ? () => void openMaterial("companion", `复习第 ${index + 1} 题：${q.question}`) : undefined}
          onDirtyChange={value => { const key = `${scene.document.document_id}:${scene.document.version}:${q.id}`;
            if (value) dirtyQuestions.current.add(key); else dirtyQuestions.current.delete(key); setAnswersDirty(dirtyQuestions.current.size > 0); }} />)}</fieldset> : null}
        {scene.steps.length ? <section ref={transcript} tabIndex={-1} className="fusion-scene-transcript" aria-label="逐步讲解"><h6>讲师讲解</h6>
          {scene.lectureText !== undefined ?
            <div aria-live="polite"><p key={JSON.stringify([scene.document.document_id, scene.document.version, step])}>{action?.text}</p></div>
            : <p aria-live="polite">{action?.text}</p>}
          {playback?.outcome && <p role="status">{playback.outcome === "ended" ? "本地视频已播放完毕。" : "本次视频未完成播放。"}</p>}
          <button type="button" className="lesson-steps-back" onClick={()=>reveal(stepsNav.current)}>返回讲解步骤</button>
        </section> : <p>{scene.narrationWarning ?? "此场景没有讲解步骤。"}</p>}
      </>}

    </article> : busy || generationBusy || offlineOpen || error || (readerSource && !workspaceScope) || (!rows.length && message) ? null : (
      <p className="fusion-stage-empty">{rows.length ? "选择课件开始学习。" : readerSource ? "点击“刷新此材料的课件”查找课件。" : "点击“浏览课件”查看已保存的课程。"}</p>
    )}
    </div>
    {scene && <aside ref={companionPane} tabIndex={-1} id={companionId} hidden={!companionOpen || offlineOpen} className="fusion-scene-companion" aria-label="伴学助手"
      onKeyDown={event => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.stopPropagation();
        event.preventDefault();
        setCompanionOpen(false);
        companionTrigger.current?.focus();
      }}><h4>伴学助手</h4>
      {material ? <DeepTutorLearningPanel key={material.document_id + ":" + material.content_sha256} document={material}
          materialStatus={scene.sourceStatus} reviewGoal={review?.goal} onDirtyChange={companionChanged} />
        : <><p>本场材料 · 第 {scene.source.version} 版</p>
          <button type="button" disabled={busy} onClick={() => void openMaterial("companion")}>打开固定材料与练习</button></>}
    </aside>}
    </div>
    {busy ? <p role="status">正在读取或保存…</p> : null}
    {message && !error && !busy && !offlineOpen ? <p role="status">{message}</p> : null}{error ? <p role="alert">{error}</p> : null}
    {error && fault ? <RawReceiptButton label="课件场景操作失败" payload={fault.cause}/> : null}
  </section>;
}
