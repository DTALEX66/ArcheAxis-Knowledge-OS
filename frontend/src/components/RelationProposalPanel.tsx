import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { assertCoreDto, type ContextConsumptionDto, type ContextGrantDto, type DocumentDto, type KnowledgeDto, type MachineDocumentsPageDto, type MachineTaskRowDto, type MachineTasksPageDto, type RelationDto } from "../api/generated/core-contract";
import { resolveProductModel } from "../runtime/modelBinding";

const question = "请基于固定来源与目标知识，提出一条可供人工复核的关系建议。";
const kinds = {related: "相关", supports: "支持", contradicts: "矛盾", depends_on: "依赖"};
type Pin = Pick<DocumentDto, "document_id" | "version" | "content_sha256">;
type Candidate = {
  answer_id: string; source: Pin; target: {kind: "knowledge"; knowledge_id: string};
  source_text_sha256: string; suggestion: Pick<RelationDto, "kind" | "label"> | null; model: string;
};
type TaskReadback = Pick<MachineTaskRowDto, "task_id" | "scope" | "outcome" | "conditions" | "model_version" | "knowledge_version">;

function pin(document: DocumentDto): Pin {
  return {document_id: document.document_id, version: document.version, content_sha256: document.content_sha256};
}

async function sha256(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,"0")).join("");
}

function readCandidate(value: unknown, source: DocumentDto): Candidate {
  const row = value as Candidate & {schema?: string; output_sha256?: string} | null;
  const match = row?.source;
  if (!row || row.schema !== "archeaxis.relation-proposal/v1" || !match
    || typeof row.answer_id !== "string" || !/^answer_req_[a-f0-9]{64}$/.test(row.answer_id)
    || match.document_id !== source.document_id || match.version !== source.version || match.content_sha256 !== source.content_sha256
    || row.target?.kind !== "knowledge" || typeof row.target.knowledge_id !== "string" || !row.target.knowledge_id
    || typeof row.model !== "string" || !row.model.trim()
    || !/^[a-f0-9]{64}$/.test(row.source_text_sha256) || !/^[a-f0-9]{64}$/.test(row.output_sha256 ?? "")
    || (row.suggestion !== null && (!row.suggestion || !Object.hasOwn(kinds,row.suggestion.kind)
      || typeof row.suggestion.label !== "string" || !row.suggestion.label.trim()))) {
    throw new Error("RELATION_PROPOSAL_MISMATCH");
  }
  return row;
}

export function RelationProposalPanel({source, enabled, onAdopt}: {
  source: DocumentDto; enabled: boolean;
  onAdopt: (relation: Omit<RelationDto, "id">, answerId: string) => void;
}) {
  const [grants, setGrants] = useState<MachineDocumentsPageDto>();
  const [selection, setSelection] = useState<{snapshot: ContextConsumptionDto; knowledge: KnowledgeDto}>();
  const [candidate, setCandidate] = useState<Candidate>();
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [answerId, setAnswerId] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const text = source.text_projection;
  const canSend = Boolean(text.trim()) && new TextEncoder().encode(text).length <= 16_384;

  async function run(operation: () => Promise<void>, failure: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setNotice("");
    try { await operation(); }
    catch { setNotice(failure); }
    finally { lock.current = false; setBusy(false); }
  }
  async function readTask(id: string): Promise<Candidate> {
    const task = await coreCommand<TaskReadback>("machine_task_get",{task_id:id});
    if (task.task_id !== id || task.scope !== "runtime.answer" || task.outcome !== "unmeasured") throw new Error("RELATION_TASK_MISMATCH");
    const answer = JSON.parse(task.conditions);
    const proposal = readCandidate(answer.relation_proposal,source);
    if (answer.schema !== "archeaxis.machine-answer/v1" || answer.authority !== "candidate"
      || answer.answer_id !== id || answer.knowledge_id !== proposal.target.knowledge_id
      || !task.knowledge_version?.startsWith(proposal.target.knowledge_id + "@")
      || proposal.answer_id !== id || proposal.model !== task.model_version || proposal.source_text_sha256 !== await sha256(text)) {
      throw new Error("RELATION_TASK_MISMATCH");
    }
    return proposal;
  }
  const grantPage = () => {
    const cursor = grants?.next_cursor;
    void run(async () => setGrants(await coreCommand<MachineDocumentsPageDto>("machine_contexts_list",cursor?{cursor}:{})), "授权列表暂时无法读取。");
  };
  function select(id: string) {
    setSelection(undefined);
    if (!id) return;
    void run(async () => {
      const document = await coreCommand<DocumentDto>("document_get",{document_id:id});
      if (document.document_id !== id) throw new Error("GRANT_MISMATCH");
      const grant = assertCoreDto<ContextGrantDto>("ContextGrantDto",(document.editor_json as {attrs?: Record<string,unknown>}).attrs?.archeaxis_context_grant);
      if (grant.state !== "granted" || grant.consumer !== "local-machine" || !grant.operations.includes("answer")
        || !grant.knowledge_id || (grant.expires_at !== null && grant.expires_at <= Math.floor(Date.now()/1000))) throw new Error("GRANT_UNAVAILABLE");
      const knowledge = await coreCommand<KnowledgeDto>("knowledge_get",{id:grant.knowledge_id});
      if (knowledge.knowledge_id !== grant.knowledge_id || knowledge.status !== "accepted") throw new Error("KNOWLEDGE_UNAVAILABLE");
      setSelection({knowledge,snapshot:{...pin(document),purpose:grant.purpose}});
    },"请选择仍有效的本机回答授权和已接纳知识。");
  }
  function generate() {
    if (!selection || !enabled || !canSend || answerId) return;
    void run(async () => {
      const model = await resolveProductModel("answer","fast");
      const requestId = `relation_${crypto.randomUUID()}`;
      const expectedId = `answer_req_${await sha256(requestId)}`;
      const textSha = await sha256(text);
      setAnswerId(expectedId);
      const reply = await coreCommand<{answer_id?: string}>("machine_answer",{body:{
        knowledge_id:selection.knowledge.knowledge_id, question, client_request_id:requestId,
        context_grant:selection.snapshot, relation_proposal:{source:pin(source),source_text_sha256:textSha},
        max_tokens:Math.min(model?.profile.max_tokens ?? 512,512), timeout_s:model?.profile.timeout_s ?? 120,
        ...(model ? {model_configuration:model,model:model.profile.model} : {}),
      }});
      if (reply.answer_id !== expectedId) throw new Error("RELATION_TASK_MISMATCH");
      const produced = await readTask(expectedId);
      if (produced.target.knowledge_id !== selection.knowledge.knowledge_id) throw new Error("RELATION_TASK_MISMATCH");
      setCandidate(produced); setAnswerId("");
    },"本次建议未确认。可核对已有回执。");
  }
  function previous() {
    void run(async () => {
      const page = await coreCommand<MachineTasksPageDto>("machine_tasks_list",historyCursor?{cursor:historyCursor}:{});
      for (const row of page.items) {
        if (row.scope !== "runtime.answer" || row.outcome !== "unmeasured") continue;
        try {
          const proposal = readCandidate(JSON.parse(row.conditions).relation_proposal,source);
          setCandidate(await readTask(proposal.answer_id)); setAnswerId(""); setHistoryCursor(null); return;
        } catch { /* Other requests and document versions share this history. */ }
      }
      setHistoryCursor(page.next_cursor);
      setNotice(page.next_cursor?"本页没有当前固定版本的建议，可继续查前一页。":"没有找到当前固定版本的既有建议。");
    },"建议历史暂时无法读取。");
  }
  return <details>
    <summary>本机 AI 关系建议</summary>
    <p>建议保存在本机回答历史。你可以查看建议，再决定是否加入草稿。</p>
    <button type="button" disabled={busy || !enabled || !canSend} onClick={grantPage}>{grants?.next_cursor?"读取下一页授权":"读取已保存的回答授权"}</button>
    {grants && <label>目标知识的回答授权<select disabled={busy || !!answerId} value={selection?.snapshot.document_id ?? ""} onChange={event=>select(event.target.value)}>
      <option value="">选择一份授权</option>{grants.items.map(row=><option key={row.document_id} value={row.document_id}>{documentDisplayTitle(row.title)} · v{row.version}</option>)}
    </select></label>}
    {!canSend && <p>此版本没有可提交的正文，或正文超过 16 KiB。</p>}
    {selection && canSend && <details open><summary>将交给本机模型的材料</summary>
      <p>{documentDisplayTitle(source.title)} · v{source.version}</p><pre>{text}</pre>
      <p>目标知识 · {selection.knowledge.knowledge_id}</p><pre>{selection.knowledge.body}</pre>
      <button type="button" disabled={busy || !enabled || !!answerId} onClick={generate}>提交所示材料并生成建议</button>
    </details>}
    {answerId && <button type="button" disabled={busy} onClick={()=>void run(async()=>{setCandidate(await readTask(answerId));setAnswerId("");},"此请求的建议暂不可读。")}>核对本次建议</button>}
    <button type="button" disabled={busy || !!answerId} onClick={previous}>{historyCursor?"查前一页建议":"读取已有建议"}</button>
    {candidate && <section aria-label="固定版本的 AI 关系建议"><p>模型：{candidate.model}</p>
      {candidate.suggestion ? <><p>{kinds[candidate.suggestion.kind]} · {candidate.suggestion.label}</p>
        <button type="button" disabled={busy || !enabled} onClick={()=>{
          const suggestion = candidate.suggestion;
          if (!suggestion) return;
          onAdopt({...suggestion,target:candidate.target},candidate.answer_id);setCandidate(undefined);
        }}>采用建议并加入草稿</button></> : <p>模型未提出关系。</p>}
    </section>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
