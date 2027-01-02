import { pickerMessage,useMacPickerStatus } from "./MacCustodyPicker";
import { planMacSelection } from "../presentation/macCustodySelection";
import type { SourceDto } from "../api/generated/core-contract";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { MotionCue } from "./MotionCue";
import { KnowledgeFileHelp } from "./KnowledgeFileHelp";
import { ExternalWebMarkdownImport } from "./ExternalWebMarkdownImport";
import type { PreparedWebMarkdown } from "../presentation/externalWebMarkdown";
import { isMobileTransfer } from "../presentation/mobileTransfer";
import { AaosButton } from "../design-system/AaosPrimitives";
import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { EXTENSION_TO_KIND } from "../api/conversionKinds";
import { sha256 } from "../presentation/exchangeProof";
import { confirmedImport, type ImportReceipt } from "../presentation/importReceipt";
import { reportGuideReceipt } from "../presentation/guideReceipts";

const MAX_BYTES = 64 * 1024 * 1024;
const declaredExtensions = Object.keys(EXTENSION_TO_KIND).length;
const declaredKinds = new Set(Object.values(EXTENSION_TO_KIND)).size;
type Attempt = { name: string; bytes: number; expectedHash: string; body: { name: string; content_base64: string }; webDraft?:true };
type Confirmed = { name: string; bytes: number; receipt: ImportReceipt; webDraft?:true };
type ImportActions = {
  importRequest?:number;
  practiceBank?:boolean;
  onImported?: (receipt: ImportReceipt) => void;
  onOpenSource?: (id: string) => void;
  onReadSource?: (target: SourceJourneyTarget) => void;
  sources?: readonly SourceDto[];
  onShowFolder?: () => void;
  onShowMobile?: () => void;
};

/** Preserve the selected bytes until canonical custody has been acknowledged. No conversion is started here. */
export function SingleOriginalImport({ importRequest, practiceBank, onImported, onOpenSource, onReadSource, sources, onShowFolder, onShowMobile }: ImportActions) {
  const owner = useId();
  const macPicker=useMacPickerStatus();
  const macInput=useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<"reading"|"checking"|"saving">("reading");
  const [selected, setSelected] = useState<{name:string;bytes:number}|null>(null);
  const [pending, setPending] = useState<Attempt | null>(null);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const [message, setMessage] = useState("");
  const alive = useRef(true), flight = useRef(false), request = useRef<Attempt | null>(null);
  useEffect(()=>{const input=macInput.current;if(macPicker!=="READY"||!input)return;const cancel=()=>{if(!request.current)setMessage(pickerMessage.CANCELLED)};input.addEventListener("cancel",cancel);return()=>input.removeEventListener("cancel",cancel)},[macPicker]);
  function publish() { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: flight.current || !!request.current } })); }
  useEffect(() => { alive.current = true; return () => { alive.current = false; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } })); }; }, [owner]);

  useEffect(()=>{
    // A fresh import intent can dismiss an old file validation message only.
    if(importRequest&&!flight.current&&!request.current&&!confirmed)setMessage("");
  },[importRequest]);
  async function submit(attempt: Attempt) {
    setPhase("saving");
    const receipt = confirmedImport(await coreCommand("source_import", { body: attempt.body }), attempt.expectedHash);
    if (!alive.current) return;
    if (!practiceBank) reportGuideReceipt({ kind: "import", duplicate: receipt.duplicate });
    request.current = null; setPending(null); setConfirmed({ name: attempt.name, bytes: attempt.bytes, receipt, webDraft:attempt.webDraft });
    setMessage(practiceBank?"已保存题库文件，请从题库列表选择文件和题目位置。":attempt.webDraft?receipt.duplicate?"这份网页整理稿已在本地，已确认对应记录；原网页未核验。":"网页整理稿已保存在本地；原网页未核验。":receipt.duplicate ? "这份原件已在本地，已确认对应记录。" : "原件已保存在本地。");
    try { onImported?.(receipt); }
    catch { setMessage(attempt.webDraft?"整理稿已确认保存；目录刷新未完成。可打开整理稿，或稍后刷新原件目录。":"原件已确认保存；目录刷新未完成。可打开刚导入的原件，或稍后刷新原件目录。"); }
  }
  // One custody transaction for a real file or explicit user-supplied text.
  // Do not extend the existing host body contract or start a conversion/network call.
  async function saveBytes(name:string,bytes:Uint8Array,webDraft?:PreparedWebMarkdown) {
    setPhase("checking");
    const expectedHash=await sha256(bytes);
    if(webDraft&&(expectedHash!==webDraft.envelopeSha256||bytes.byteLength!==webDraft.bytes))throw new Error("整理稿预览与待存字节不符；未发起导入。");
    let binary="";
    for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
    if(!alive.current)return;
    const attempt:Attempt={name,bytes:bytes.length,expectedHash,body:{name,content_base64:btoa(binary)},...(webDraft?{webDraft:true}:{})};
    request.current=attempt;setPending(attempt);publish();
    await submit(attempt);
  }
  async function importWebDraft(snapshot:PreparedWebMarkdown) {
    if(practiceBank||flight.current||request.current)return;
    if(macPicker!=="OTHER"&&macPicker!=="READY"){setMessage(pickerMessage.UNAVAILABLE);return;}
    setConfirmed(null);flight.current=true;publish();setBusy(true);setPhase("checking");setSelected({name:snapshot.name,bytes:snapshot.bytes});setMessage("");
    try{
      const bytes=new TextEncoder().encode(snapshot.text);
      if(bytes.byteLength>MAX_BYTES||bytes.byteLength!==snapshot.bytes)throw new Error("待存整理稿字节数不符。");
      if(!alive.current)return;
      await saveBytes(snapshot.name,bytes,snapshot);
    }catch{
      if(alive.current)setMessage(request.current?"整理稿保存结果待核对；保留同一次导入的准确字节，请重试。":"整理稿预览与待存字节无法核对，未发起导入。");
    }finally{flight.current=false;if(alive.current){setBusy(false);publish();}}
  }
  async function choose(file: File | undefined) {
    if (!file || flight.current || request.current) return;
    setConfirmed(null);
    if (isMobileTransfer(file.name)) {
      setMessage("这是手机交接文件。请在“导入与互通”的“手机收件”中选择文件，未存为普通原件。");
      if (!practiceBank) onShowMobile?.();
      return;
    }
    if(practiceBank&&!/\.(json|csv|tsv)$/i.test(file.name)){setMessage("请选择 JSON、CSV 或 TSV 题库。");return;}
    if(macPicker!=="OTHER"){
      if(macPicker!=="READY"){setMessage(pickerMessage.UNAVAILABLE);return}
      const planned=planMacSelection([file],"file");
      if(planned.outcome!=="PREVIEW"){setMessage(pickerMessage[planned.outcome]);return}
      const refusal=planned.rows[0].refusal;if(refusal){setMessage(pickerMessage[refusal]);return}
    }
    if (file.size > MAX_BYTES) { setMessage("文件超过 64 MiB 上限，未发起导入。请先选一份较小的资料。"); return; }
    flight.current = true; publish(); setBusy(true); setPhase("reading"); setSelected({name:file.name,bytes:file.size}); setMessage("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength !== file.size) throw new Error("所选文件未完整读取");
      if (!alive.current) return;
      await saveBytes(file.name,bytes);
    } catch (error) {
      if (alive.current) setMessage(request.current ? "导入结果尚未确认。已保留本次文件内容，请检查本地工作区连接，再重试这一次导入；不要改选文件。" : macPicker==="READY"&&error instanceof DOMException&&["NotAllowedError","SecurityError","NotReadableError"].includes(error.name)?pickerMessage.READ_DENIED:"文件暂时无法完整读取，未发起导入。请确认文件可打开，再重新选择。");
    } finally { flight.current = false; if (alive.current) { setBusy(false); publish(); } }
  }
  async function retry() {
    if (flight.current || !request.current) return;
    flight.current = true; publish(); setBusy(true); setMessage("");
    try { await submit(request.current); }
    catch { if (alive.current) setMessage("导入结果仍未确认。请保留原文件，检查本地工作区连接后重试这一次导入。"); }
    finally { flight.current = false; if (alive.current) { setBusy(false); publish(); } }
  }
  // Only the matching catalogue row carries the revision. The reader rechecks the bytes.
  const receipt = confirmed?.receipt;
  const source = receipt && sources?.find(row => row.source_id === receipt.source_id && row.sha256 === receipt.sha256);
  return <section className="exchange-single-import" data-context-surface="import-file" data-context-identity={JSON.stringify([confirmed?.receipt.source_id,confirmed?.receipt.sha256,!!pending])} aria-label="导入一份原件" aria-busy={busy}>
    {practiceBank?<h4>选择 JSON、CSV 或 TSV 题库文件</h4>:<p className="exchange-import-heading">
      {(busy || confirmed || pending || message) && <MotionCue kind="feedback" phase={busy ? "working" : confirmed ? "confirmed" : "attention"}/>}
      <span className="exchange-format-scope">
        <strong>多格式本地原件 · 单文件 64 MiB 以内</strong>
        <span>PDF、Office / ODF、文本与 Markdown、HTML、图片、音视频、字幕、压缩包、画布和引用。</span>
        <small>{declaredExtensions} 个后缀 / {declaredKinds} 个转换方向为声明覆盖，不保证全部格式能解析；未登记格式可仅保留原件。提取另有限制，结果和资格以实际回执为准。</small>
      </span>
    </p>}
    <label className="exchange-choose-file" data-disabled={busy || !!pending}><span>选择文件并导入</span><input type="file" data-context-command="import" data-context-label={practiceBank?"选择并导入题库文件":"选择文件并导入"} data-context-reason={pending?"上一份文件需要先核对":"文件选择器暂不可用"} accept={practiceBank?".json,.csv,.tsv":undefined} data-guide={practiceBank?undefined:"first-original"} aria-label={practiceBank?"导入题库文件":"导入原件"} disabled={busy || !!pending || macPicker==="CHECKING" || macPicker==="UNAVAILABLE"} ref={macInput} onChange={event => { if(macPicker==="READY"&&!event.target.files?.length)setMessage(pickerMessage.EMPTY);void choose(event.target.files?.[0]); event.target.value = ""; }} /></label>
    {!practiceBank&&<ExternalWebMarkdownImport disabled={busy||!!pending||macPicker==="CHECKING"||macPicker==="UNAVAILABLE"} confirmedSha={confirmed?.webDraft?confirmed.receipt.sha256:undefined} onImport={snapshot=>void importWebDraft(snapshot)}/>}
    {busy ? <div className="exchange-import-progress" role="status"><strong>{phase === "reading" ? "正在读取文件" : phase === "checking" ? "正在计算文件指纹" : "正在等待本地保存确认"}…</strong><span>{selected?.name} · {selected?.bytes.toLocaleString()} 字节</span><small>请等待当前阶段结束；尚未确认保存，不会启动转换或要求重复导入。</small></div> : null}
    {message ? <p role={pending ? "alert" : "status"}>{message}</p> : null}
    {pending && !busy ? <div><p>待核对：{pending.name}（{pending.bytes} 字节）。重试使用刚才同一份内容。</p><AaosButton variant="primary" onClick={() => void retry()}>重试这一次原件导入</AaosButton></div> : null}
    {confirmed ? <div className="exchange-import-result">
      <p>{confirmed.webDraft?"已确认整理稿：":"已确认原件："}{confirmed.name}（{confirmed.bytes} 字节）</p>
      {source?.source_revision && onReadSource ? <button type="button" className="exchange-read-now" data-context-command="read" data-context-label="阅读刚导入的固定原件" onClick={() => onReadSource({
        source_id: source.source_id, source_revision: source.source_revision, sha256: source.sha256,
      })}>直接阅读</button> : null}
      {onOpenSource ? <AaosButton variant="secondary" data-context-command="details" onClick={() => onOpenSource(confirmed.receipt.source_id)} title="打开刚导入的原件">查看文件与解析结果</AaosButton> : null}
    </div> : null}
    {!practiceBank&&<KnowledgeFileHelp key={confirmed?.name} file={confirmed?.name} onShowFolder={onShowFolder}/>}
  </section>;
}
