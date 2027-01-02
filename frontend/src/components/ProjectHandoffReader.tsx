import { FutureHostBoundary, useFutureHostReadBasis, fixedDocumentObject, closeFutureHostPlans } from "./FutureHostBoundary";
import { FileUp, UsersRound } from 'lucide-react';
import { Component, useEffect, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { coreCommand } from "../api/core";
import { MAX_PROPOSAL_BYTES, parseContextProposal, assertPreview, assertSnapshot, verifyProposalFingerprint, type ContextProposal, type Preview, type Snapshot } from "../api/projectHandoff";
import type { Selection } from "../api/generated/project-handoff";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { focusVisibleTarget } from "../presentation/focus";
import { DocumentSnapshot } from "./DocumentSnapshot";
import { RawReceiptButton } from "./DiagnosticConsole";
import "./ProjectHandoffReader.css";

// Stored future/opaque nodes remain intact; a projection failure must not unmount Exchange.
class SnapshotProjection extends Component<{value: JSONContent}, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <p role="alert">固定正文结构暂不能预览；原文档未改变，本次未展示不支持的结构。</p>
      : <DocumentSnapshot value={this.props.value} label="固定版本全文" showRaw={false} />;
  }
}

const purposeNames = {learning:"学习",research:"研究",conversion:"资料转换",visualization:"可视化"};
function referenceRange(selection:Selection) {
  switch(selection.kind){
    case "whole_object": return "完整文档";
    case "page_range": return "第 "+selection.first_page+" 至 "+selection.last_page+" 页";
    case "time_range": return selection.start_ms+" 至 "+selection.end_ms+" 毫秒";
    case "text_range": return "指定文本片段";
  }
}

/** Local human reads only: the proposal never grants navigation, execution or acceptance. */
export function ProjectHandoffReader() {
  const futureHost=useFutureHostReadBasis();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [readingFile, setReadingFile] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const expiresAt = preview ? Math.min(preview.expires_at_ms,snapshot?.expires_at_ms ?? preview.expires_at_ms) : null;
  const [proposalOpen, setProposalOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const restoring = useRef(false);
  const root = useRef<HTMLElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const snapshotHeading = useRef<HTMLHeadingElement>(null);
  const generation = useRef(0), locked = useRef(false), mounted = useRef(false), opened = useRef(false);
  const approved = useRef<ContextProposal | null>(null);
  // Radix marks the opener tree aria-hidden while its own modal portal is open.
  const visible = () => {
    if (!root.current?.isConnected || root.current.closest('[hidden],[inert]') || (!opened.current && root.current.closest('[aria-hidden="true"]'))) return false;
    for (let node: HTMLElement | null = root.current; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    }
    return true;
  };
  function clear(message = "") {
    generation.current++; locked.current = false; approved.current = null;
    setReadingFile(false); setFileName("");
    setPreview(null); setSnapshot(null); setProposalOpen(true); setBusy(false); setError(message);
  }
  function changeOpen(next: boolean) {
    if (next && !visible()) return;
    opened.current = next; clear(); setText(""); setOpen(next);
  }
  useEffect(() => {
    mounted.current = true;
    const invalidate = () => { clear("工作区已变化；请重新取得并粘贴当前提案。"); setText(""); };
    window.addEventListener("workspace-invalidated", invalidate);
    const pause = () => { restoring.current = true; setPaused(true); invalidate(); };
    const resume = () => { restoring.current = false; setPaused(false); };
    window.addEventListener("workspace-restore-start", pause);
    window.addEventListener("workspace-restore-finish", resume);
    return () => { mounted.current = false; generation.current++; locked.current = false;
      window.removeEventListener("workspace-invalidated", invalidate);
      window.removeEventListener("workspace-restore-start", pause);
      window.removeEventListener("workspace-restore-finish", resume);
    };
  }, []);
  useEffect(() => {
    if (expiresAt===null) return;
    const timer = window.setTimeout(() => clear("提案已到期；正文已关闭，请重新取得提案。"), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  useEffect(() => {
    if (!open) return;
    // Dock retains parked views. A portal must not keep their body visible.
    const observer = new MutationObserver(() => {
      if (opened.current && !visible()) { opened.current = false; clear(); setText(""); setOpen(false); }
    });
    observer.observe(document.body, {subtree:true,childList:true,attributes:true,attributeFilter:["hidden","inert","aria-hidden","style","class"]});
    return () => observer.disconnect();
  }, [open]);
  useEffect(() => {
    if (snapshot) snapshotHeading.current?.focus();
    else if (preview) previewHeading.current?.focus();
  }, [preview, snapshot]);
  const current = (request: number) => mounted.current && !restoring.current && opened.current && visible() && request === generation.current;
  // Load the selected text only. Both input methods require the same explicit
  // preview and fixed version checks, and lose authority on close or restore.
  async function chooseProposal(file?: File) {
    if (!file || !opened.current || restoring.current) return;
    clear();
    const request = generation.current;
    if (file.size > MAX_PROPOSAL_BYTES) { setError("提案超过 64 KiB，请重新选择交接提案文件。"); return; }
    setReadingFile(true);
    try {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!current(request)) return;
      if (!content.trim()) { setError("文件没有内容，请选择完整的交接提案。"); return; }
      setText(content); setFileName(file.name);
    } catch {
      if (current(request)) setError("无法读取这份提案，请重新选择 UTF-8 文本文件。");
    } finally {
      if (current(request)) setReadingFile(false);
    }
  }
  async function read(body: boolean) {
    if (locked.current || restoring.current || !opened.current || !visible()) return;
    locked.current = true; setBusy(true); setError("");
    const request = ++generation.current,hostRead=futureHost.capture();
    try {
      if (body) {
        if (!preview || !approved.current) throw new Error("请先明确预览当前提案。");
        const proposal = approved.current;
        assertPreview(preview, proposal);
        if (preview.reference_state === "NOT_FOUND") throw new Error("此本机工作区未找到引用，未读取其他对象。");
        const value = await coreCommand<unknown>("project_handoff_snapshot", {body:proposal});
        assertPreview(preview, proposal); // The preview can expire before the body arrives.
        const bound = assertSnapshot(value, proposal, preview.proposal_sha256);
        if (current(request)) { setSnapshot(futureHost.remember(bound,hostRead)); setProposalOpen(false); }
      } else {
        setPreview(null); setSnapshot(null); approved.current = null;
        const proposal = parseContextProposal(text);
        const value = await coreCommand<unknown>("project_handoff_preview", {body:proposal});
        const bound = assertPreview(value, proposal);
        await verifyProposalFingerprint(proposal, bound.proposal_sha256);
        assertPreview(bound, proposal); // Digest work may finish after expiry or another selection.
        if (current(request)) { approved.current = proposal; setPreview(bound); setProposalOpen(false); }
      }
    } catch (cause) {
      if (current(request)) { setSnapshot(null); setError(cause instanceof Error ? cause.message : "只读核验失败；未打开正文。"); }
    } finally {
      if (current(request)) { locked.current = false; setBusy(false); }
    }
  }
  return <section ref={root} tabIndex={-1} aria-label="协作与交接" data-context-surface="collaboration">
    <AaosDialog contentClassName="tide-handoff" title="跨项目固定引用阅读" description="仅在本机阅读，不会执行提案或入库。"
      onEscapeKeyDown={closeFutureHostPlans}
      open={open} onOpenChange={changeOpen} material="floating" trigger={<button ref={trigger} type="button" data-context-command="open" data-context-label="打开协作与交接"><UsersRound size={18} aria-hidden/><span>协作</span></button>}
      onCloseAutoFocus={event => { event.preventDefault(); focusVisibleTarget(trigger.current, root.current); }}>
      <div className="handoff-content" tabIndex={0} role="region" aria-label="交接提案与引用" data-context-surface="collaboration"
        data-context-identity={generation.current}>
        <div className="handoff-scope"><UsersRound size={17} aria-hidden/><strong>本机提案</strong><span>固定引用 · 只读</span></div>
        {!preview && <p>先核对交接提案中的用途和版本，再决定是否打开本机原文。跨端同步、共同审阅和发送尚未接入。</p>}
        <details><summary>协作与交接帮助</summary><p>先选择或粘贴自己收到的 JSON 提案，再预览用途与固定引用。预览不等于授权：仅当原文身份核对成功且明确选择后才可本机读取。本页不会发送或执行提案，不会改动知识库。</p></details>
        <details className="tide-handoff-proposal" open={proposalOpen} onToggle={event => setProposalOpen(event.currentTarget.open)}>
          <summary>{preview ? "查看或更换提案" : "输入交接提案"}</summary>
          <div className="handoff-file">
            <input type="file" accept=".json,application/json" hidden ref={input} aria-label="本机交接提案文件"
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void chooseProposal(file);
              }}/>
            <button type="button" disabled={paused || busy || readingFile} onClick={() => input.current?.click()}>
              <FileUp size={16} aria-hidden/>选择提案文件
            </button>
            <span role="status">{readingFile ? "正在读取提案…" : fileName || "支持 JSON 文件，最大 64 KiB。提案有效期最长 30 秒。"}</span>
          </div>
          <label>粘贴提案内容<textarea aria-label="上下文提案 JSON" rows={4} value={text} autoComplete="off" spellCheck={false}
            placeholder="也可在此粘贴完整的交接提案 JSON"
            onChange={event => {clear();setText(event.target.value);}} /></label>
          <button type="button" className="handoff-primary" disabled={paused || busy || readingFile || !text.trim()}
            data-context-command="inspect" data-context-label="预览引用信息"
            data-context-reason={paused?"工作区正在恢复":busy||readingFile?"正在核对提案":!text.trim()?"请先选择或粘贴提案":undefined}
            onClick={() => void read(false)}>预览引用信息</button>
          {snapshot && preview ? <RawReceiptButton label="跨项目引用预览" visibleLabel="核对预览身份" payload={preview} category="data" /> : null}
        </details>
        {paused ? <p role="status">恢复核对中，暂不读取引用。</p> : null}
        {busy ? <p role="status">正在核对本机固定引用…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {preview && preview.proposal.payload.kind === "context" ? <section className="handoff-preview" aria-label="提案只读预览"
          data-context-surface="collaboration" data-context-identity={preview.proposal_sha256}>
          {!snapshot && <h3 tabIndex={-1} ref={previewHeading}>本机文档第 {preview.proposal.payload.source.reference.version} 版</h3>}
          <p>交接用途 · {purposeNames[preview.proposal.payload.purpose]}　引用范围 · {referenceRange(preview.proposal.payload.source.selection)}</p>
          <p>来源身份未认证，选区尚未核验。</p>
          {!snapshot && preview.reference_state!=="NOT_FOUND" && <p>打开后显示固定版本全文，请自行核对位置和依据。</p>}
          <p>{preview.reference_state === "CURRENT" ? "预览时，此引用与当前保存版本一致。" : preview.reference_state === "STALE" ? "预览时，当前保存版本已变化；可明确读取所引用的旧版，不替代为新版。" : "本机未找到此引用，正文不可用。"}</p>
          {!snapshot && <><RawReceiptButton label="跨项目引用预览" visibleLabel="核对预览身份" payload={preview} category="data" />
          <button type="button" className="handoff-primary" disabled={paused || busy || preview.reference_state === "NOT_FOUND"}
            data-context-command="read" data-context-label="打开固定版本全文"
            data-context-reason={paused?"工作区正在恢复":busy?"正在读取":preview.reference_state==="NOT_FOUND"?"本机未找到此引用":undefined}
            onClick={() => void read(true)}>打开固定版本全文</button></>}
        </section> : null}
        {snapshot ? <section className="handoff-reading" aria-label="本机固定版本只读正文"><h3 tabIndex={-1} ref={snapshotHeading}>本机固定版本 · 第 {snapshot.reference.version} 版 · 只读</h3>
          <p>{snapshot.reference_state === "STALE" ? "读取时当前保存版本已变化；这里保留并显示引用的旧版全文。" : "读取时此固定版本仍与当前保存版本一致。"}</p>
          <FutureHostBoundary page="GLOBAL-COLLAB" anchor="handoff.fixedReference" active={open&&!busy&&!paused}
            scope={futureHost.scope} object={fixedDocumentObject("handoff-reference",snapshot.reference)}
            objectScope={futureHost.scopeOf(snapshot)}/>
          <SnapshotProjection key={`${snapshot.proposal_sha256}:${snapshot.reference.document_id}:${snapshot.reference.version}`} value={snapshot.editor_json as JSONContent} />
          <RawReceiptButton label="跨项目固定正文身份" visibleLabel="核对正文身份" payload={Object.fromEntries(Object.entries(snapshot).filter(([key]) => key !== "editor_json"))} category="data" />
        </section> : null}
      </div>
      <footer className="handoff-footer">
        <span>{expiresAt!==null ? <>
          有效至 <time dateTime={new Date(expiresAt).toISOString()}>
            {new Date(expiresAt).toLocaleTimeString("zh-CN", {hour12:false})}
          </time>{snapshot ? " · 到期后关闭正文" : " · 到期后请重新获取提案"}
        </> : "关闭后清空本次输入"}</span>
        <button type="button" onClick={() => changeOpen(false)}>关闭并返回</button>
      </footer>
    </AaosDialog>
  </section>;
}
