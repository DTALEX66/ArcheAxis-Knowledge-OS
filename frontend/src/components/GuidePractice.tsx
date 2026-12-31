import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { BookOpen, Files, NotebookPen, Play, X } from "lucide-react";
import { AaosButton } from "../design-system/AaosPrimitives";
import { GlassSurface } from "../design-system/GlassSurface";
import { beginFirstUseTour } from "../presentation/firstUseTour";
import { PRACTICE_STEPS, RESUME_PRACTICE_EVENT, type PracticeStep, type PracticeVisit } from "../presentation/guideProgress";
import { DocumentSnapshot } from "./DocumentSnapshot";
import { ReaderContentModes } from "./ReaderContentModes";

const DocumentEditor = lazy(() => import("./DocumentEditor").then(module => ({ default: module.DocumentEditor })));
const practiceKey = "archeaxis.first-use-guide.practice.v1";
const title = "雨后街角的颜色";
const original = "傍晚六点，雨刚停。砖墙是暖红色，路面的积水映出蓝灰色的天空。";
const initial: JSONContent = { type:"doc", content:[
  { type:"paragraph", content:[{type:"text", text:original}] },
  { type:"paragraph", content:[{type:"text", text:"我的观察："}] },
] };
type Example = { version:number; content:JSONContent };
function newExample():Example { return {version:1,content:structuredClone(initial)}; }
function validPart(part: JSONContent, depth = 0): boolean {
  return !!part && typeof part.type === "string" && depth < 64 &&
    (part.type !== "text" || typeof part.text === "string") &&
    (part.content === undefined || (Array.isArray(part.content) && part.content.every(child=>validPart(child, depth+1))));
}
function readExample(): Example | null {
  try {
    const value = JSON.parse(localStorage.getItem(practiceKey) ?? "null") as Example | null;
    if (value && Number.isSafeInteger(value.version) && value.version > 1 && value.content?.type === "doc" &&
      Array.isArray(value.content.content) && value.content.content.length && validPart(value.content)) return value;
  } catch { /* A failed read is not evidence that a save succeeded. */ }
  return null;
}
const tips: Record<PracticeStep, [string, string]> = {
  new:["新建演示笔记", "从这份观察记录新建一份副本，练习改写和保存。无需模型。"],
  open:["打开资料", "打开这份演示文档，读一读雨后街角的颜色。"],
  source:["对照原件", "点「原件」查看保留的记录。右侧正文可以修改，原件会保留原样。"],
  edit:["写下你的观察", "在「我的观察」后加一句话，例如“冷暖两色形成对比”。写好后再看保存位置。"],
  save:["亲手保存笔记", "点「保存草稿」。仅保存到本机演示区，成功后可重新打开。"],
  verify:["找回保存结果", "点「查看保存版」从演示区重新读取，核对刚写下的文字。"],
  result:["已读回演示笔记", "这份演示不会出现在个人资料库。退出后可以导入自己的资料。"],
};

const extra: Record<Exclude<PracticeStep,"result">, {result:string;retry:string}> = {
  new:{result:"新副本只在当前演示里打开，不修改个人资料。",retry:"不想新建时可退出演示，返回工作台。"},
  open:{result:"打开后可以切换原件和正文。",retry:"编辑器加载较慢时请稍候，按 Esc 可暂停。"},
  source:{result:"左侧只读，右侧可写。改动只留在副本。",retry:"没有看到对照内容时，再点一次「原件」。"},
  edit:{result:"新文字写在右侧正文，这里不会自动保存。",retry:"按 Esc 可暂停，使用工具栏撤销或继续编辑。"},
  save:{result:"保存后点「查看保存版」，以后也能在使用引导里重开。",retry:"失败时保持本页打开，先复制文字，再检查本机存储。"},
  verify:{result:"重新读取后可核对刚保存的文字，或回工作台。",retry:"读回不一致时先保留当前文字，不要覆盖其他窗口的修改。"},
};

function showDraft(owner:string, dirty:boolean) {
  window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", {detail:{owner,dirty}}));
}

/** P03 with an isolated sample instead of a personal document. No Core session,
 * recently-opened list, assistant, import journal or business receipt is used. */
export function GuidePractice({visit, active, exit, openImport}: {visit:PracticeVisit; active:boolean; exit:()=>void; openImport:()=>void}) {
  const id = useId();
  const [saved, setSaved] = useState(() => readExample());
  const [step, setStep] = useState<PracticeStep>(() => {
    if (visit.start === "verify" || visit.start === "result") return saved ? "verify" : "new";
    return visit.start === "save" ? "edit" : visit.start;
  });
  const [draft, setDraft] = useState<Example | null>(() =>
    step === "new" ? null : step === "verify" ? saved : newExample());
  const [showSource, setShowSource] = useState(step === "edit" || step === "verify");
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState(() =>
    !saved && (visit.start === "verify" || visit.start === "result") ? "没有找到上次的演示保存版，可以重新体验。" :
    visit.start === "save" || visit.start === "edit" ? "未保存的演示文字不会保留，请在副本上重新编辑。" : "");
  const dirty = useRef(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [snapshot, setSnapshot] = useState<Example | null>(null);
  const [baseline] = useState(() => localStorageSafeRead());
  function localStorageSafeRead() {
    try { return localStorage.getItem(practiceKey); } catch { return undefined; }
  }
  const expected = useRef(baseline);
  const stageRef = useRef<HTMLHeadingElement>(null);
  const updateDirty = useCallback((next:boolean) => {
    dirty.current = next;
    setHasDraft(next);
    showDraft(id,next);
  },[id]);
  useEffect(() => () => showDraft(id,false), [id]);
  useEffect(() => { if (active) visit.onProgress(step); }, [step,active,visit]);
  useEffect(() => {
    const resume = () => setPaused(false);
    window.addEventListener(RESUME_PRACTICE_EVENT, resume);
    return () => window.removeEventListener(RESUME_PRACTICE_EVENT, resume);
  }, []);
  const leave = useRef(exit);
  leave.current = exit;
  useLayoutEffect(() => {
    if (!active || paused) return;
    if (step === "result") { stageRef.current?.focus(); return; }
    let disposed = false;
    const [heading,description] = tips[step];
    const selector = {
      new:'[data-example-action="new"]', open:'[data-example-action="open"]', source:'[data-guide="reader-source"]',
      edit:'.document-editor .ProseMirror', save:'[data-guide="document-save"]', verify:'[data-example-action="verify"]',
    }[step];
    const stop = beginFirstUseTour(() => true, message => { if (!disposed) setNotice(message); }, {
      stages:[{ page:"03", targets:[".guide-practice " + selector], title:heading,
        description, details:extra[step], focusTarget:true, next:step==="edit" ? "看保存位置" : undefined,
        side: step==="save" ? "top" : step==="source" || step==="verify" ? "left" : undefined,
        path:"使用引导 › 带我体验" }],
      restore: stageRef.current, onExitPractice: () => leave.current(),
      onStop: finished => {
        if (disposed) return;
        if (finished && step === "edit" && dirty.current) setStep("save");
        else {
          setPaused(true);
          if (finished && step === "edit") setNotice("先在正文补充一句话，写好后再点保存草稿。");
        }
      },
    });
    return () => { disposed = true; stop(); };
  },[active,paused,step]);

  function go(next:PracticeStep) {
    setNotice("");
    setStep(next);
  }
  function verify() {
    const copy = readExample();
    if (!copy || JSON.stringify(copy) !== JSON.stringify(saved)) {
      setPaused(true);
      setNotice("演示保存版未能核对。请保留编辑内容，检查本机存储后重试。"); return;
    }
    setSnapshot(copy);
    go("result");
  }
  async function save(content:JSONContent, version:number) {
    const text = (node:JSONContent):string => node.text ?? (node.content ?? []).map(text).join("");
    if (!dirty.current || !text(content).trim() || text(content).trim() === text(initial).trim()) {
      setPaused(true);setStep("edit");
      setNotice("请先补充自己的文字，再保存演示笔记。");
      throw new Error("No personal observation in example");
    }
    try {
      if (expected.current === undefined || localStorage.getItem(practiceKey) !== expected.current)
        throw new Error("Example storage changed");
      const copy:Example = {content,version:version+1};
      const bytes = JSON.stringify(copy);
      localStorage.setItem(practiceKey,bytes);
      expected.current = bytes;
      const read = readExample();
      if (!read || JSON.stringify(read) !== bytes) throw new Error("Example not read back");
      setSaved(read);
      // The editor releases the draft guard after acknowledging this version.
      setDraft(read);
      return read;
    } catch (error) {
      setPaused(true);setStep("edit");
      setNotice("未能核对演示存储。请保留文字，检查本机存储或其他窗口中的修改，再试一次。");
      throw error;
    }
  }

  const [heading,description] = tips[step];
  const section = step === "new" ? "从一份观察记录开始" : step === "open" ? "刚刚新建 · 演示副本" :
    step === "result" ? heading : step === "verify" ? "已保存到本机演示区" : "对照阅读与写作";
  return <section className="guide-practice" aria-label="阅读与编辑 · 隔离演示">
    <header>
      <strong><BookOpen size={18} aria-hidden/>演示资料</strong>
      <span>与个人资料隔离 · 仅手动保存</span>
      {step !== "result" && paused && <AaosButton variant="ghost" onClick={() => {setNotice("");setPaused(false);}}>
        <Play size={15} aria-hidden/>继续提示
      </AaosButton>}
      {(paused || step==="result") && <AaosButton onClick={exit}><X size={16} aria-hidden/>退出演示</AaosButton>}
      {!paused && step!=="result" && <span>Esc 暂停提示</span>}
    </header>
    <GlassSurface as="section" material="pane" lens={false} className="guide-practice-paper">
      <div className="guide-practice-heading">
        <span>{PRACTICE_STEPS.indexOf(step)+1} / {PRACTICE_STEPS.length}</span>
        <h2 tabIndex={-1} ref={stageRef}>{section}</h2>
        {step==="verify" && <AaosButton data-example-action="verify" variant="primary" onClick={verify} disabled={hasDraft}>查看保存版</AaosButton>}
      </div>
      {notice ? <p role="alert">{notice}</p> : (paused || step==="result") && <p role="status">{description}</p>}
      {step==="new" || step==="open" ? <article className="guide-practice-intro">
        {step==="new" ? <Files size={32} aria-hidden/> : <NotebookPen size={32} aria-hidden/>}
        <h3>{title}</h3>
        {step==="new" ? <p>{original}</p> : <p>副本已在演示区新建。打开后可以并排查看原件和正文。</p>}
        {step==="new" ?
          <AaosButton variant="primary" data-example-action="new" onClick={() => { setDraft(newExample());go("open"); }}>
            <NotebookPen size={18} aria-hidden/>新建演示笔记
          </AaosButton> :
          <AaosButton variant="primary" data-example-action="open" onClick={() => go("source")}>
            <BookOpen size={18} aria-hidden/>打开演示资料
          </AaosButton>}
        {saved && <p>再次保存会替换上次的演示笔记。<AaosButton variant="ghost" onClick={verify}>查看上次保存版</AaosButton></p>}
      </article> : step==="result" && snapshot ? <article className="guide-practice-result">
        <h3>{title} · 演示保存版</h3>
        <DocumentSnapshot value={snapshot.content} label="重新读取的演示笔记" showRaw={false}/>
        <div className="guide-task-actions"><AaosButton variant="primary" onClick={exit}>回到工作台</AaosButton>
          <AaosButton onClick={openImport}>导入自己的资料</AaosButton></div>
      </article> : <>
        <div className="stitch-reader-modes" role="group" aria-label="阅读辅助视图">
          <ReaderContentModes linked body={!showSource} original={showSource} onBody={() => setShowSource(false)}
            onOriginal={() => {setShowSource(!showSource);if(step==="source")go("edit");}}/>
          <strong>{title}</strong>
        </div>
        <div className="guide-practice-spread" data-compare={showSource}>
          {showSource && <article><h3>原件 · 只读</h3><pre tabIndex={0} aria-label="并排原件正文">{original}</pre></article>}
          <article aria-label="文档正文与编辑">
            {showSource && <h3>正文 · 可编辑</h3>}
            <Suspense fallback={<p role="status">正在载入文档编辑器…</p>}>
              {draft && <DocumentEditor documentTitle="演示笔记" manualSaveOnly content={draft.content} version={draft.version}
                onDirtyChange={value => {
                  updateDirty(value);
                  if (value && step==="verify") go("edit");
                  if (!value) go("verify");
                }}
                onSave={save}/>}
            </Suspense>
          </article>
        </div>
      </>}
    </GlassSurface>
  </section>;
}
