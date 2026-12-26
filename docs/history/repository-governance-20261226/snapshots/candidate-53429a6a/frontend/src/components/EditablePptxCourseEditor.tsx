import { useEffect, useRef, useState, type ReactNode } from "react";
import { applySlideEdit, type SlideEdit } from "../adapters/openmaicSlideEditor";
import { saveEditablePptxCourse, type StoredEditablePptxCourse } from "../presentation/editablePptxCourse";
import { slideText, type ImportedTextElement, type ImportedTextSlide } from "../presentation/importedCourse";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { useDocumentWriteLease } from "../workspace/documentSessions";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { failureMessage, userErrorMessage } from "../presentation/labels";
import { RawReceiptButton } from "./DiagnosticConsole";

type Fields = { id: string; text: string; x: string; y: string };
function fieldsFor(element?: ImportedTextElement): Fields | undefined {
  return element && { id: element.id, text: slideText(element.content), x: String(element.left), y: String(element.top) };
}

export default function EditablePptxCourseEditor({ initial, onClose, renderSlide }: {
  initial: StoredEditablePptxCourse;
  onClose: () => void;
  renderSlide: (slide: ImportedTextSlide, selected?: string) => ReactNode;
}) {
  const [saved, setSaved] = useState(initial);
  const [pages, setPages] = useState(initial.pages);
  const [index, setIndex] = useState(0);
  const [fields, setFields] = useState(() => fieldsFor(initial.pages[0].slide.elements[0]));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<{ text: string; cause: unknown }>();
  function showError(cause: unknown, fallback: string) {
    const safe = failureMessage(cause);
    setMessage("");
    setError({ text: safe === userErrorMessage(null) ? fallback : safe, cause });
  }
  const inFlight = useRef(false);
  const page = pages[index];
  const selected = page.slide.elements.find(element => element.id === fields?.id);
  const selectedFields = fieldsFor(selected);
  const inputDirty = !!fields && !!selectedFields
    && (fields.text !== selectedFields.text || fields.x !== selectedFields.x || fields.y !== selectedFields.y);
  const dirty = pages !== saved.pages || inputDirty;
  const working = useOptionalCoreWorkingState();
  const lease = useDocumentWriteLease(saved.document.document_id);
  const owner = useDraftOwner("pptx-course-editor");
  const readOnly = !lease.canWrite || (working !== null
    && (working.status !== "ready" || working.server?.recovery_requires_confirmation === true));
  useDraftRecoverySource(owner, saved.document.title,
    () => dirty ? [{ label: saved.document.title, text: JSON.stringify({ pages, input: fields }) }] : []);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: dirty || busy } }));
    return () => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } })); };
  }, [owner, dirty, busy]);

  function edits(slide: ImportedTextSlide): ImportedTextSlide {
    if (!inputDirty || !fields || !selectedFields) return slide;
    const x = fields.x.trim() ? Number(fields.x) : NaN;
    const y = fields.y.trim() ? Number(fields.y) : NaN;
    const written = fields.text !== selectedFields.text ? applySlideEdit(slide, { type: "edit", id: fields.id, text: fields.text }) : slide;
    return x !== Number(selectedFields.x) || y !== Number(selectedFields.y)
      ? applySlideEdit(written, { type: "move", id: fields.id, x, y }) : written;
  }

  function changeCanvas(change?: SlideEdit) {
    try {
      const pending = edits(page.slide);
      const slide = change ? applySlideEdit(pending, change) : pending;
      setPages(previous => previous.map((item, i) => i === index ? { ...item, slide } : item));
      setFields(fieldsFor(slide.elements.find(element => element.id === (change?.id ?? fields?.id))));
      setError(undefined); setMessage("");
    } catch (failure) {
      showError(failure, "幻灯片编辑失败，请核对文本和位置。");
    }
  }

  function navigate(next: number) {
    setIndex(next);
    setFields(fieldsFor(pages[next].slide.elements[0]));
    setMessage(""); setError(undefined);
  }

  async function save() {
    if (inFlight.current || readOnly || !dirty) return;
    inFlight.current = true; setBusy(true); setError(undefined); setMessage("");
    try {
      const slide = edits(page.slide);
      const pending = pages.map((item, i) => i === index && slide !== item.slide ? { ...item, slide } : item);
      const result = await lease.write(() => saveEditablePptxCourse(saved, pending));
      setSaved(result); setPages(result.pages);
      setFields(fieldsFor(result.pages[index].slide.elements.find(element => element.id === fields?.id)));
      setMessage(`可编辑副本已保存为第 ${result.document.version} 版。`);
    } catch (failure) {
      showError(failure, "保存结果未确认，请保留修改并核对副本版本。");
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  return <section className="imported-course-panel" aria-label="PPTX 课堂编辑">
    <h4>{saved.document.title}</h4>
    <nav aria-label="编辑页码">
      <button type="button" disabled={busy || inputDirty || index === 0} onClick={() => navigate(index - 1)}>上一页</button>
      <span aria-live="polite">第 {index + 1} / {pages.length} 页</span>
      <button type="button" disabled={busy || inputDirty || index === pages.length - 1} onClick={() => navigate(index + 1)}>下一页</button>
    </nav>
    <h5>{page.title}</h5>
    {renderSlide(page.slide, fields?.id)}
    {readOnly ? <p role="status">当前编辑副本为只读。已输入的内容会保留在此处。</p> : null}
    <fieldset disabled={busy || readOnly}>
      <legend>文本框</legend>
      <label>选择文本框<select value={fields?.id ?? ""} disabled={inputDirty}
        onChange={event => setFields(fieldsFor(page.slide.elements.find(element => element.id === event.target.value)))}>
        <option value="" disabled>选择文本框</option>
        {page.slide.elements.map((element, i) => <option key={element.id} value={element.id}>
          {i + 1}. {slideText(element.content).slice(0, 40)}
        </option>)}
      </select></label>
      <button type="button" onClick={() => {
        const width = page.slide.viewportSize;
        const height = width * page.slide.viewportRatio;
        changeCanvas({ type: "add", id: `text-${crypto.randomUUID()}`, text: "新文本框",
          x: width * 0.08, y: height * 0.15, width: width * 0.55, height: height * 0.18 });
      }}>新增文本框</button>
      {fields ? <>
        <label>文字<textarea value={fields.text} onChange={event => setFields({ ...fields, text: event.target.value })} /></label>
        <label>横向位置<input type="number" step="any" value={fields.x} onChange={event => setFields({ ...fields, x: event.target.value })} /></label>
        <label>纵向位置<input type="number" step="any" value={fields.y} onChange={event => setFields({ ...fields, y: event.target.value })} /></label>
        <button type="button" disabled={!inputDirty} onClick={() => changeCanvas()}>应用到预览</button>
      </> : null}
    </fieldset>
    <button type="button" disabled={busy || readOnly || !dirty} onClick={() => void save()}>保存可编辑副本</button>
    <button type="button" disabled={busy || dirty} onClick={onClose}>返回课堂候选</button>
    {dirty ? <button type="button" disabled={busy} onClick={() => {
      setPages(saved.pages); setFields(fieldsFor(saved.pages[index].slide.elements[0])); setError(undefined); setMessage("已恢复最近保存的版本。");
    }}>放弃本次未保存的修改</button> : null}
    {message ? <p role="status">{message}</p> : null}
    {error ? <><p role="alert">{error.text}</p><RawReceiptButton label="幻灯片编辑失败" payload={error.cause}/></> : null}
  </section>;
}
