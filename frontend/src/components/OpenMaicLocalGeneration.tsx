import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto } from "../api/generated/core-contract";
import { canGenerateScene, checkGeneration, describeGeneration, documentPin, generateOpenMaic, outlineChoices, prepareOutline,
  prepareScene, readSelectedMaterial, type DocumentPin, type OutlineChoice,
  type OutlineMode } from "../presentation/openMaicGeneration";
import type { PendingOpenMaic } from "../presentation/coreWorkingState";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { sameValue } from "../presentation/exchangeProof";

type Outline = { doc: DocumentDto; choices: OutlineChoice[] };
type ObservedFailure = NonNullable<PendingOpenMaic["observed_failure"]>;

type Props = {
  blocked: boolean;
  onBusy: (busy: boolean) => void;
  onOpen: (pin: DocumentPin) => void;
};

const sceneKinds: Record<string, string> = { slide: "幻灯片", quiz: "测验", interactive: "交互场景" };

const failureMessages: Record<ObservedFailure, string> = {
  unauthorized: "生成未获授权。检查工作区权限后可另开请求。",
  invalid: "资料、大纲或模型输出未通过生成校验。核对设置后可另开请求。",
  unavailable: "本地模型或课程组件暂不可用。恢复后可另开请求。",
  timeout: "生成超时，未收到可用结果。可核对原结果或明确另开请求。",
};

function confirmedFailure(error: unknown): ObservedFailure | null {
  const status = error instanceof ApiError ? error.status : null;
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 422) return "invalid";
  if (status === 503) return "unavailable";
  if (status === 504) return "timeout";
  return null;
}

export function OpenMaicLocalGeneration({ blocked, onBusy, onOpen }: Props) {
  const id = useId();
  const working = useOptionalCoreWorkingState();
  const pending = working?.state.pending_openmaic;
  const ready = Boolean(working?.server && ["ready", "unsaved"].includes(working.status));
  const [rows, setRows] = useState<DocumentSummaryDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [material, setMaterial] = useState<DocumentDto | null>(null);
  const [requirement, setRequirement] = useState("");
  const [mode, setMode] = useState<OutlineMode>("lesson");
  const [outline, setOutline] = useState<Outline | null>(null);
  const [choice, setChoice] = useState<OutlineChoice | null>(null);
  const [scene, setScene] = useState<DocumentDto | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false), generation = useRef(0);

  useEffect(() => () => { generation.current++; onBusy(false); }, [onBusy]);

  async function run(task: (current: () => boolean) => Promise<void>) {
    if (lock.current || blocked) return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    const epoch = generation.current, current = () => epoch === generation.current;
    try { await task(current); }
    catch (e) { if (current()) setError(e instanceof Error ? e.message : "操作未完成，请保留当前选择。"); }
    finally {
      if (current()) {
        lock.current = false;
        setBusy(false);
        onBusy(false);
      }
    }
  }

  async function load(more = false) {
    await run(async current => {
      const page = await coreCommand<DocumentsListDto>("documents_list", more && cursor ? { cursor } : {});
      if (!current()) return;
      if (!Array.isArray(page.documents) || (more && page.next_cursor === cursor)
        || new Set(page.documents.map(doc => doc.document_id)).size !== page.documents.length) {
        throw new Error("资料列表无法核对，请刷新后再试。");
      }
      setRows(previous => more ? [...previous, ...page.documents.filter(doc => !previous.some(old => old.document_id === doc.document_id))]
        : page.documents);
      setCursor(page.next_cursor);
      setStatus(page.documents.length ? "请选择资料的已保存版本。" : "这一页没有可选资料。");
    });
  }

  function resetOutline() {
    setOutline(null);
    setChoice(null);
    setScene(null);
  }

  async function selectMaterial(documentId: string) {
    setMaterial(null);
    resetOutline();
    const row = rows.find(item => item.document_id === documentId);
    if (!row) return;
    await run(async current => {
      const found = await readSelectedMaterial(row);
      if (current()) setMaterial(found);
    });
  }

  function accept(result: Awaited<ReturnType<typeof checkGeneration>>) {
    if (result.stage === "outline") {
      setOutline({ doc: result.doc, choices: result.choices });
      setChoice(null);
      setStatus("大纲已保存并读回。请核对内容并选择一节。");
    } else {
      setScene(result.doc);
      setStatus("课件已保存并读回。可以打开固定结果。");
    }
  }

  async function submit(stage: "outline" | "scene") {
    if (!material || pending || !working?.server || !ready) return;
    const { session, server } = working;
    const goal = requirement.trim();
    const prepare = stage === "outline" && goal ? () => prepareOutline(material, goal, mode)
      : stage === "scene" && outline && choice && canGenerateScene(choice)
        ? () => prepareScene(documentPin(material), documentPin(outline.doc), choice) : null;
    if (!prepare) return;
    await run(async current => {
      const request = await prepare();
      const descriptor = await describeGeneration(request, server.restore_epoch);
      if (!current()) return;
      const scope = session.getSnapshot().server;
      if (scope?.workspace_id !== server.workspace_id || scope.restore_epoch !== server.restore_epoch) {
        throw new Error("工作区身份已变化；课件请求尚未发送。");
      }
      await session.replaceOpenMaic(undefined, descriptor);
      if (!current()) return;
      setStatus(stage === "outline" ? "正在本机生成大纲…" : "正在本机生成课件…");
      let result: DocumentDto;
      try {
        result = await generateOpenMaic(request);
      } catch (e) {
        const failure = confirmedFailure(e);
        if (failure) await session.replaceOpenMaic(descriptor, { ...descriptor, observed_failure: failure });
        if (current()) {
          setStatus("");
          if (!failure) setError("生成结果未确认。请核对原请求；关闭或读取本面板不会重新生成。");
        }
        return;
      }
      if (!current()) return;
      await session.replaceOpenMaic(descriptor, undefined);
      if (current()) accept(request.stage === "outline"
        ? { stage: "outline", doc: result, choices: outlineChoices(result, request) }
        : { stage: "scene", doc: result });
    });
  }

  async function verify() {
    if (!pending || !working || !ready) return;
    await run(async current => {
      let result: Awaited<ReturnType<typeof checkGeneration>>;
      try {
        result = await checkGeneration(pending);
      } catch {
        if (current()) setError("仍未读到与原请求一致的固定结果。已保留请求编号。");
        return;
      }
      if (!current()) return;
      const source = result.stage === "outline" && (!material || !sameValue(documentPin(material), pending.material))
        ? await readSelectedMaterial(pending.material) : null;
      if (!current()) return;
      await working.session.replaceOpenMaic(pending, undefined);
      if (!current()) return;
      if (source) setMaterial(source);
      accept(result);
    });
  }

  async function allowNewAttempt() {
    if (!pending?.observed_failure || !working || !ready) return;
    await run(async current => {
      await working.session.replaceOpenMaic(pending, undefined);
      if (current()) setStatus("可以审阅原设置，准备另一次生成。");
    });
  }

  const inputDisabled = blocked || busy || !!pending;
  return <details>
    <summary>从资料生成课件</summary>
    <section aria-label="本地课件生成" aria-busy={busy}>
      <p>使用当前可用的本地模型。生成结果由你核对。</p>
      <button type="button" disabled={inputDisabled} onClick={() => void load()}>读取可用资料</button>
      {rows.length > 0 && <label htmlFor={`${id}-material`}>用于生成的资料
        <select id={`${id}-material`} value={material?.document_id ?? ""} disabled={inputDisabled}
          onChange={event => void selectMaterial(event.target.value)}>
          <option value="">请选择已保存资料</option>
          {rows.map(row => <option key={row.document_id} value={row.document_id}>{row.title} · v{row.version}</option>)}
        </select>
      </label>}
      {cursor && <button type="button" disabled={inputDisabled} onClick={() => void load(true)}>读取更多资料</button>}
      {material && <>
        <p>使用固定版本 {material.title} · v{material.version}</p>
        <label htmlFor={`${id}-objective`}>生成目标
          <textarea id={`${id}-objective`} value={requirement} maxLength={8000} disabled={inputDisabled}
            onChange={event => { setRequirement(event.target.value); resetOutline(); }} />
        </label>
        <label htmlFor={`${id}-mode`}>大纲类型
          <select id={`${id}-mode`} value={mode} disabled={inputDisabled}
            onChange={event => { setMode(event.target.value === "interactive" ? "interactive" : "lesson"); resetOutline(); }}>
            <option value="lesson">课程大纲</option><option value="interactive">交互大纲</option>
          </select>
        </label>
        {!outline && <button type="button" disabled={inputDisabled || !ready || !requirement.trim()}
          onClick={() => void submit("outline")}>确认在本机生成大纲</button>}
      </>}
      {outline && <>
        <p>固定大纲 {outline.doc.title} · v{outline.doc.version}</p>
        <label htmlFor={`${id}-section`}>要生成的章节
          <select id={`${id}-section`} value={choice?.id ?? ""} disabled={inputDisabled}
            onChange={event => { setChoice(outline.choices.find(row => row.id === event.target.value) ?? null); setScene(null); }}>
            <option value="">请选择大纲章节</option>
            {outline.choices.map(row => <option key={row.id} value={row.id} disabled={!canGenerateScene(row)}>
              {row.title} · {sceneKinds[row.kind] ?? "此类型暂不可生成"}
            </option>)}
          </select>
        </label>
        {!scene && <button type="button" disabled={inputDisabled || !ready || !choice || !canGenerateScene(choice)}
          onClick={() => void submit("scene")}>确认在本机生成所选章节</button>}
      </>}
      {scene && <button type="button" disabled={blocked || busy} onClick={() => onOpen(documentPin(scene))}>打开本次生成的课件</button>}
      {pending && !busy && <>
        <p>原请求编号 {pending.request_id}</p>
        <p>{pending.observed_failure ? failureMessages[pending.observed_failure] : "原请求结果未知，等待明确核对。"}</p>
        <button type="button" disabled={blocked || !ready} onClick={() => void verify()}>核对原生成结果</button>
        {pending.observed_failure && <button type="button" disabled={blocked || !ready} onClick={() => void allowNewAttempt()}>准备新的生成请求</button>}
      </>}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  </details>;
}
