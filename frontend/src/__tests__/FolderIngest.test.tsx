import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FolderIngest } from "../components/FolderIngest";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { asrModelFailure } from "./fixtures/asrModelFailure";
import { ApiError, type JobAdmissionRefusal } from "../api/client";
import { createHash, webcrypto } from "node:crypto";

const bridge = vi.hoisted(() => ({ call: vi.fn(), open: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

const HASH = createHash("sha256").update("x").digest("hex");

/** A file as a directory picker reports it: its path inside the picked folder, and readable bytes. */
function picked(path: string, text = path.endsWith("/b.md") ? "b" : "x") {
  const name = path.split("/").pop() ?? path;
  const file = new File([text], name);
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(text).buffer });
  return file;
}

function upload(files: File[]) {
  const input = screen.getByLabelText("选择文件夹");
  fireEvent.change(input, { target: { files } });
}

type Status = ReturnType<typeof status>;
const statuses = new Map<string, Status>(), requests = new Map<string, string>();
const manifests=new Map<string,any>();
const sources = new Set<string>(), origins = new Map<string, { reference: string; name: string }>();
let enqueueState = "queued", executionState = "succeeded";
let view: ReturnType<typeof render>;
// Match Core's CAS identity and source_origins primary key. Names do not make
// identical content a second source or rescue a colliding origin reference.
function sourceFor(text: string) {
  const digest = createHash("sha256").update(text).digest("hex");
  return `src_${createHash("sha256").update(digest).digest("hex").slice(0, 24)}`;
}
function hashOfBase64(content: unknown) { return createHash("sha256").update(Buffer.from(String(content), "base64")).digest("hex"); }
function status(job_id: string, input_ref: string, state: string, request_id: string | null = null, attempt: number | null = request_id ? 1 : null) {
  return { job_id, input_ref, state, request_id, attempt, error: state === "failed" ? "SIMULATED worker failure" : null,
    attempts: request_id ? [{ attempt, request_id, state, budget:{deadline_ms:90000,split:false,words:false}, continuation:{new_attempt_eligible_state:["failed","cancelled"].includes(state),resume_status:"NOT_SUPPORTED"} }] : [] };
}
function deferred<T>() { let resolve!: (value:T)=>void; const promise = new Promise<T>(yes=>{resolve=yes;}); return {promise,resolve}; }
function memberName(payload:Record<string,any>):string{return manifests.get(payload.batch_id).members.find((m:any)=>m.ordinal===payload.body.ordinal).relative_path;}
function memberRef(payload:Record<string,any>):string{return `${payload.batch_id}:${encodeURIComponent(memberName(payload))}`;}
function jobId(payload:Record<string,any>):string{return `folder-${payload.body.kind}-${payload.body.source_revision}`;}
async function fixture(operation: string, payload: Record<string,unknown>): Promise<unknown> {
  const body = payload.body as Record<string,unknown>;
  if(operation === "ingest_batches_list")return {workspace_id:"workspace",restore_epoch:"epoch",batches:[],next_cursor:null};
  if(operation === "ingest_batch_register"){
    const id=String(body.batch_id),old=manifests.get(id)??{...body,members:[]};
    const members=new Map((old.members as any[]).map(m=>[m.ordinal,m]));
    for(const m of body.members as any[])members.set(m.ordinal,m);
    const saved={...old,members:[...members.values()],complete:members.size===body.expected_members};manifests.set(id,saved);return saved;
  }
  if (operation === "ingest_member_import") {
    const sha256=hashOfBase64(body.content_base64);
    const source_id=`src_${createHash("sha256").update(sha256).digest("hex").slice(0,24)}`;
    const duplicate=sources.has(source_id); sources.add(source_id);
    const name=memberName(payload),reference=memberRef(payload);
    const key=JSON.stringify([source_id,"path",reference]);
    if(!origins.has(key))origins.set(key,{reference,name});
    return {batch_id:payload.batch_id,ordinal:body.ordinal,source_id,sha256,duplicate};
  }
  if (operation === "ingest_member_enqueue") { const job=jobId(payload); statuses.set(job,status(job,String(body.source_id),enqueueState,enqueueState==="queued"?null:"historical_request")); return {job_id:job,state:enqueueState}; }
  if (operation === "job_execution_status") { const stored=statuses.get(String(payload.job_id)); if(!stored)throw new Error("SIMULATED missing job"); return structuredClone(stored); }
  if (operation === "job_execute") {
    expect(body).toEqual({deadline_ms:90000,split:false,words:false}); expect(String(payload.request_id)).toMatch(/^folder_run_[a-zA-Z0-9_-]+$/);
    const job=String(payload.job_id), request=String(payload.request_id), wire=JSON.stringify(payload), old=statuses.get(job)!;
    if (requests.has(request)) { if(requests.get(request)!==wire)throw new ApiError(409,"different frozen payload","unavailable"); return {job_id:job,request_id:request,state:old.state,replayed:true}; }
    requests.set(request,wire);statuses.set(job,status(job,old.input_ref,executionState,request,(old.attempt??0)+1));
    return {job_id:job,request_id:request,state:"running",replayed:false};
  }
  if (operation === "job_execution_cancel") { const old=statuses.get(String(payload.job_id))!; if(payload.request_id!==old.request_id)throw new ApiError(409,"wrong cancellation request","unavailable"); statuses.set(old.job_id,status(old.job_id,old.input_ref,"cancelled",old.request_id,old.attempt)); return {job_id:old.job_id,request_id:old.request_id,cancel_requested:true}; }
  throw new Error(`Unexpected finite operation ${operation}`);
}

describe("folder ingest", () => {
  beforeEach(() => {
    resetDiagnostics();
    vi.stubGlobal("crypto", webcrypto);
    bridge.call.mockReset(); bridge.open.mockReset(); statuses.clear(); requests.clear(); manifests.clear(); sources.clear(); origins.clear(); enqueueState="queued"; executionState="succeeded";
    bridge.call.mockImplementation(fixture);
    view = render(<FolderIngest onOpenSource={bridge.open} />);
  });

  it.each(["same","revision","workspace","epoch","ordinal","source"])("SIMULATED resumes only the exact reader batch and source (%s)",async difference=>{
    const pin={batch_id:"a",workspace_id:"workspace",restore_epoch:"e",ordinal:0,source_id:"source",source_revision:"a".repeat(64)};
    view.rerender(<FolderIngest onOpenSource={bridge.open} requestedBatch={pin}/>);
    const member={...pin,relative_path:"pinned.md",byte_length:9,job_id:"convert",job_state:"queued",kind:"text",disposition:"pending",
      ...(difference==="ordinal"?{ordinal:1}:difference==="revision"?{source_revision:"b".repeat(64)}:difference==="source"?{source_id:"other"}:{})};
    bridge.call.mockResolvedValueOnce({workspace_id:difference==="workspace"?"other":"workspace",restore_epoch:difference==="epoch"?"new":"e",
      batch_id:"a",folder_label:"册",expected_members:1,registered_members:1,complete:true,next_ordinal:null,members:[member]});
    fireEvent.click(screen.getByRole("button",{name:"读取当前原件所在批次"}));
    if(difference==="same"){
      expect(await screen.findByText("pinned.md",{exact:true})).toBeVisible();
      expect(screen.getByRole("button",{name:"开始处理本批文件"})).toBeEnabled();
    }else{
      expect(await screen.findByText(/批次未完整读回/)).toBeVisible();
      expect(screen.queryByText("pinned.md")).toBeNull();
    }
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["ingest_batch_get"]);
  });

  it.each(["node_modules", ".venv", ".project-local", "build", "target", "NODE_MODULES", ".VENV", ".PROJECT-LOCAL", "BUILD", "TARGET", ".hidden-folder"])("SIMULATED refuses selected excluded root %s before any Core request", async root => {
    upload([picked(`${root}/package/index.md`)]);
    expect(await screen.findByRole("status")).toHaveTextContent("选中的根目录属于排除目录");
    expect(bridge.call).not.toHaveBeenCalled();
    expect(view.container.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(screen.queryByLabelText("批次真实统计")).not.toBeInTheDocument();
  });

  it("SIMULATED rejected excluded root preserves the earlier batch without adding handled rows", async () => {
    upload([picked("册/keep.bin")]);
    await screen.findByText("仅保管原件", {exact:true});
    await waitFor(()=>expect(screen.getByLabelText("选择文件夹")).toBeEnabled());
    const beforeCalls=bridge.call.mock.calls.length;
    const beforeRows=view.container.querySelector("tbody")!.textContent;
    const beforeStats=screen.getByLabelText("批次真实统计").textContent;
    upload([picked(".project-local/runtime/snapshot.txt")]);
    expect(await screen.findByRole("status")).toHaveTextContent("选中的根目录属于排除目录");
    expect(bridge.call).toHaveBeenCalledTimes(beforeCalls);
    expect(view.container.querySelector("tbody")!.textContent).toBe(beforeRows);
    expect(screen.getByLabelText("批次真实统计").textContent).toBe(beforeStats);
  });

  it.each([".project-local", ".hidden-folder"])("SIMULATED preserves legacy excluded-root %s history but refuses its file reselection", async root => {
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      if(op==="ingest_batches_list")return {workspace_id:"workspace",restore_epoch:"epoch",batches:[{batch_id:"past",folder_label:root,expected_members:1,registered_members:1,complete:true,created_at:"2026"}],next_cursor:null};
      if(op==="ingest_batch_get")return {workspace_id:"workspace",restore_epoch:"epoch",batch_id:"past",folder_label:root,expected_members:1,registered_members:1,complete:true,created_at:"2026",members:[{ordinal:0,relative_path:"runtime/snapshot.txt",byte_length:1,disposition:"pending",source_id:null,source_revision:null,job_id:null,kind:null,job_state:null}],next_ordinal:null};
      return fixture(op,p);
    });
    fireEvent.click(screen.getByRole("button",{name:"读取历史批次"}));
    fireEvent.click(await screen.findByRole("button",{name:`查看批次 ${root}`}));
    await screen.findByText("runtime/snapshot.txt",{exact:true});
    const beforeCalls=bridge.call.mock.calls.length;
    fireEvent.change(screen.getByLabelText("重新选择此批次文件夹"),{target:{files:[picked(`${root}/runtime/snapshot.txt`)]}});
    expect(await screen.findByRole("status")).toHaveTextContent("选中的根目录属于排除目录");
    expect(bridge.call).toHaveBeenCalledTimes(beforeCalls);
    expect(screen.getByText("runtime/snapshot.txt",{exact:true})).toBeInTheDocument();
  });

  it("SIMULATED accepts an ordinary non-hidden root containing excluded-directory text", async () => {
    upload([picked("My node_modules notes/keep.bin")]);
    await screen.findByText("仅保管原件",{exact:true});
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1);
    expect([...manifests.values()][0].folder_label).toBe("My node_modules notes");
  });

  it("SIMULATED rejects a well-shaped receipt for different bytes and never queues conversion", async () => {
    bridge.call.mockImplementation(async (op:string,p:Record<string,unknown>) => op === "ingest_member_import"
      ? {batch_id:p.batch_id,ordinal:(p.body as {ordinal:number}).ordinal,source_id:"wrong-content",sha256:"0".repeat(64),duplicate:false} : fixture(op,p));
    upload([picked("册/a.md")]);
    await screen.findByText("原件导入未确认",{exact:true});
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("原件已保管 0");
    expect(screen.queryByRole("button",{name:"打开保留原件"})).toBeNull();
    expect(bridge.call.mock.calls.some(([op]) => op === "ingest_member_enqueue" || op === "job_execute")).toBe(false);
  });

  it("SIMULATED reads durable history after remount without uploading or executing and requests file reselection", async () => {
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      if(op==="ingest_batches_list")return {workspace_id:"workspace",restore_epoch:"epoch",batches:[{batch_id:"past",folder_label:"册",expected_members:1,registered_members:1,complete:true,created_at:"2026"}],next_cursor:null};
      if(op==="ingest_batch_get")return {workspace_id:"workspace",restore_epoch:"epoch",batch_id:"past",folder_label:"册",expected_members:1,registered_members:1,complete:true,created_at:"2026",members:[{ordinal:0,relative_path:"a.md",byte_length:1,disposition:"pending",source_id:null,source_revision:null,job_id:null,kind:null,job_state:null}],next_ordinal:null};
      return fixture(op,p);
    });
    fireEvent.click(screen.getByRole("button",{name:"读取历史批次"}));
    fireEvent.click(await screen.findByRole("button",{name:"查看批次 册"}));
    expect(await screen.findByText("a.md",{exact:true})).toBeInTheDocument();
    expect(screen.getByLabelText("重新选择此批次文件夹")).toBeInTheDocument();
    expect(bridge.call.mock.calls.every(([op])=>["ingest_batches_list","ingest_batch_get"].includes(op))).toBe(true);
    fireEvent.change(screen.getByLabelText("重新选择此批次文件夹"),{target:{files:[picked("册/other.md")]}});
    expect(await screen.findByRole("status")).toHaveTextContent("路径、数量或大小上不符");
    expect(bridge.call.mock.calls.every(([op])=>["ingest_batches_list","ingest_batch_get"].includes(op))).toBe(true);
  });

  it("SIMULATED freezes a lost registration ACK and explicitly replays the exact manifest before any upload",async()=>{
    let lost=true;
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      const result=await fixture(op,p);
      if(op==="ingest_batch_register"&&lost){lost=false;throw new Error("SIMULATED lost registration ACK");}
      return result;
    });
    upload([picked("册/a.md")]);
    await screen.findByRole("button",{name:"重试准备此批次"});
    expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_import")).toBe(false);
    fireEvent.click(screen.getByRole("button",{name:"重试准备此批次"}));
    await screen.findByText("已入队",{exact:true});
    const registrations=bridge.call.mock.calls.filter(([op])=>op==="ingest_batch_register");
    expect(registrations).toHaveLength(2);expect(registrations[0][1]).toEqual(registrations[1][1]);
    expect(manifests.size).toBe(1);expect(origins.size).toBe(1);
  });
  it("SIMULATED stop during durable registration does not start uploading after its ACK",async()=>{
    const pending=deferred<unknown>();
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="ingest_batch_register"?pending.promise:fixture(op,p));
    upload([picked("册/a.md")]);
    await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_batch_register")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button",{name:"停止"}));
    const sent=bridge.call.mock.calls.find(([op])=>op==="ingest_batch_register")![1];
    await act(async()=>pending.resolve(await fixture("ingest_batch_register",sent)));
    await waitFor(()=>expect(screen.getByLabelText("选择文件夹")).toBeEnabled());
    expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_import")).toBe(false);
    expect(screen.getByRole("button",{name:"下一批（剩余 1）"})).toBeInTheDocument();
  });

  it("queues by the full hash with the kind in the identity, and retains each relative member origin", async () => {
    upload([picked("资料/笔记/a.md"), picked("资料/说明.bin", "bytes")]);

    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("ingest_member_import", expect.objectContaining({
      body: expect.objectContaining({ ordinal: 0, expected_sha256: HASH }),
    })));
    // Wait for the second file's actual result before asserting the whole batch.
    // The first ingest_member_import call does not mean both asynchronous hashes finished.
    expect(await screen.findByText("仅保管原件")).toBeInTheDocument();
    // A03: the job id carries the kind and the full digest, not a 12-char truncation.
    expect(bridge.call).toHaveBeenCalledWith("ingest_member_enqueue", expect.objectContaining({
      body: expect.objectContaining({kind:"text",source_id:sourceFor("x"),source_revision:HASH}),
    }));
    // A10: each member keeps its own origin within the same opaque batch.
    const imports = bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_import");
    const refs = imports.map(([, p]) => memberRef(p));
    expect(refs.every((ref) => typeof ref === "string" && ref.length > 0)).toBe(true);
    expect(new Set(refs).size).toBe(2);
    expect(new Set(refs.map(ref=>ref.split(":")[0])).size).toBe(1);
    expect(refs[0]).not.toBe("资料");
    // A .bin has no mapped Core route: the original is kept, and no job is invented for it.
    expect(imports).toHaveLength(2);
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_enqueue")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("已入队 1");
    expect(screen.getByRole("status")).toHaveTextContent("仅保管 1");
    expect(screen.getByRole("status")).not.toHaveTextContent(/全部处理完毕|已成功|失败待处理/);
    expect(screen.getByRole("status")).toContainElement(screen.getByLabelText("批次真实统计"));
    expect(view.container.textContent?.match(/已入队 1/g)).toHaveLength(1);
  });

  it("SIMULATED preserves same-byte members, nested names and exact import replay without duplicating CAS", async () => {
    const relative = ["左/a.md", "右/a.md", "other.md", "a%2Fb.md", "a/b.md"];
    upload(relative.map(path=>picked(`册/${path}`, "shared")));
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("已入队 5"));
    const imports=bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import");
    expect(imports).toHaveLength(relative.length);
    expect(sources.size).toBe(1);
    expect(origins.size).toBe(relative.length);
    expect([...origins.values()].map(origin=>origin.name).sort()).toEqual([...relative].sort());
    const refs=imports.map(([,payload])=>memberRef(payload));
    expect(new Set(refs).size).toBe(relative.length);
    for (const [,payload] of imports) {
      expect(memberRef(payload).split(":").slice(1).join(":")).toBe(encodeURIComponent(memberName(payload)));
      const replay=await fixture("ingest_member_import",payload);
      expect(replay).toMatchObject({source_id:sourceFor("shared"),sha256:createHash("sha256").update("shared").digest("hex"),duplicate:true});
    }
    expect(sources.size).toBe(1);
    expect(origins.size).toBe(relative.length);
    const queued=bridge.call.mock.calls.filter(([op])=>op==="ingest_member_enqueue");
    expect(new Set(queued.map(([,payload])=>payload.body.source_id))).toEqual(new Set([sourceFor("shared")]));
    expect(new Set(queued.map(([,payload])=>jobId(payload))).size).toBe(1);
    expect(bridge.call.mock.calls.some(([op])=>op==="job_execute")).toBe(false);
  });

  it("leaves a folder containing a mobile control file unregistered", async () => {
    for (const name of ["交接目标.AAOSHANDOFF", "a".repeat(32) + "-reconcile.json"]) {
      upload([picked("资料/笔记.md"), picked("资料/回件/" + name)]);
      expect(await screen.findByRole("status")).toHaveTextContent("手机收件");
      expect(bridge.call).not.toHaveBeenCalled();
    }
  });

  it("refuses the whole submission on private state, including the root name and any case (A02)", async () => {
    upload([picked("项目/正常.md"), picked("项目/.codex/token.json")]);
    expect(await screen.findByRole("status")).toHaveTextContent("整个文件夹被拒绝");
    expect(bridge.call).not.toHaveBeenCalled();

    // Case-insensitive: `.CODEX` is the same private state on Windows.
    upload([picked("folder/OK/.CODEX/x.md")]);
    expect(await screen.findByRole("status")).toHaveTextContent("整个文件夹被拒绝");
    expect(bridge.call).not.toHaveBeenCalled();

    // The picked folder's own name being private is caught, because the visible path includes it.
    upload([picked(".codex/secret.md")]);
    expect(await screen.findByRole("status")).toHaveTextContent("整个文件夹被拒绝");
    expect(bridge.call).not.toHaveBeenCalled();
  });

  it("shows the real receipt state instead of writing every success as already-queued (A03)", async () => {
    bridge.call.mockImplementation(async (operation: string, payload: Record<string, unknown>) => {
      if (operation === "ingest_member_import") return { batch_id:payload.batch_id,ordinal:(payload.body as {ordinal:number}).ordinal,source_id: "src-a", sha256: HASH, duplicate: false };
      if (operation === "ingest_member_enqueue") return { job_id: jobId(payload), state: "succeeded" };
      return fixture(operation,payload);
    });
    upload([picked("册/a.md")]);
    expect(await screen.findByText("已成功")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("已成功 1");
    expect(screen.getByRole("status")).not.toHaveTextContent("已入队 1");
    // A result that already succeeded is not offered for batch execution.
    expect(screen.queryByRole("button", { name: "开始处理本批文件" })).not.toBeInTheDocument();
  });

  it("treats a real 409 as a conflict, not as already-queued (A03)", async () => {
    bridge.call.mockImplementation(async (operation: string,payload:Record<string,unknown>) => {
      if (operation === "ingest_member_import") return { batch_id:payload.batch_id,ordinal:(payload.body as {ordinal:number}).ordinal,source_id: "src-a", sha256: HASH, duplicate: true };
      if (operation === "ingest_member_enqueue") throw new ApiError(409, "identity conflict", "unavailable");
      return fixture(operation,payload);
    });
    upload([picked("册/a.md")]);
    expect(await screen.findByText("作业身份冲突")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("冲突 1");
    expect(screen.getByRole("status")).not.toHaveTextContent("已在队列");
  });

  it("skips hidden and dependency paths without asking the Core", async () => {
    upload([picked("册/.env"), picked("册/node_modules/pkg/index.md"), picked("册/keep.md")]);
    expect(await screen.findByText("跳过：隐藏路径")).toBeInTheDocument();
    expect(await screen.findByText("跳过：排除目录")).toBeInTheDocument();
    const imported = bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_import");
    expect(imported).toHaveLength(1);
    expect(memberName(imported[0][1])).toBe("keep.md");
  });

  it("refuses an original above the Core's import limit before reading it", async () => {
    const heavy = picked("册/big.pdf");
    Object.defineProperty(heavy, "size", { value: 64 * 1024 * 1024 + 1 });
    upload([heavy]);
    expect(await screen.findByText("未导入：超过大小上限")).toBeInTheDocument();
    expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_import")).toBe(false);
  });

  it("advances a 201-file folder across batches so none is left behind (A01)", async () => {
    const many = Array.from({ length: 201 }, (_, index) => picked(`册/f${index}.bin`));
    const input = screen.getByLabelText("选择文件夹");
    upload(many);

    // Observe the batch's completion boundary. Repeated missing-role queries
    // format the growing table on every row mutation and starve async digests.
    const completed = () => waitFor(() => expect(input).toBeEnabled(), {
      container: input, timeout: 10000,
      mutationObserverOptions: { attributes: true, attributeFilter: ["disabled"] },
    });
    await completed();
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_import")).toHaveLength(200);
    expect(screen.getByRole("status")).toHaveTextContent("剩余 1 项待下一批");
    expect(screen.queryByText("跳过：超过本次上限")).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: /下一批（剩余 1）/ }));
    await completed();
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_import")).toHaveLength(201);
    expect(sources.size).toBe(1);
    expect(origins.size).toBe(201);
    expect(screen.getByRole("status")).toHaveTextContent("仅保管 201");
    expect(view.container.querySelectorAll("tbody tr")).toHaveLength(24);
    fireEvent.click(screen.getByRole("button",{name:"最后一页文件"}));
    expect(screen.getByRole("region",{name:/批次明细与操作/})).toHaveFocus();
    expect(view.container.querySelectorAll("tbody tr")).toHaveLength(9);
    fireEvent.click(screen.getByRole("button",{name:"第一页文件"}));
    expect(view.container.querySelectorAll("tbody tr")).toHaveLength(24);
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_import")).toHaveLength(201);
    expect(screen.queryByRole("button", { name: /下一批/ })).not.toBeInTheDocument();
  }, 15000);

  it("SIMULATED reselecting the same root/path imports updated bytes as a new batch and keeps earlier rows",async()=>{
    upload([picked("册/a.bin","before")]);await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1));await waitFor(()=>expect(screen.getByLabelText("选择文件夹")).not.toBeDisabled());
    upload([picked("册/a.bin","after")]);await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(2));
    const calls=bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import").map(([,p])=>p);
    expect(memberRef(calls[0])).not.toBe(memberRef(calls[1]));expect(calls[0].body.content_base64).not.toBe(calls[1].body.content_base64);
    await waitFor(()=>expect(view.container.querySelectorAll("tbody tr")).toHaveLength(2));
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent(/^原件已保管 1 · 仅保管 1$/);
    expect(screen.getByText("此前选择的文件（1）")).toBeVisible();
  });

  it("SIMULATED separate same-name roots use distinct provenance but preserve content-addressed conversion identity",async()=>{
    upload([picked("册/a.md","same")]);await screen.findByText("已入队",{exact:true});
    expect(screen.getByText("已入队",{exact:true}).closest("tr")).toHaveTextContent("转换状态：已入队");
    upload([picked("册/a.md","same")]);await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(2));
    const queued=bridge.call.mock.calls.filter(([op])=>op==="ingest_member_enqueue");expect(queued).toHaveLength(2);expect(jobId(queued[0][1])).toBe(jobId(queued[1][1]));
    expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(0);
  });

  it("retains uncertain enqueue identity and reconciles without another import or execute",async()=>{
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      if(op==="ingest_member_enqueue"){await fixture(op,p);throw new Error("SIMULATED lost enqueue ACK");}
      return fixture(op,p);
    });
    upload([picked("册/a.md")]);await screen.findByText("处理结果待确认");
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("处理结果待确认 1");
    fireEvent.click(screen.getByRole("button",{name:"查看处理进度"}));
    await screen.findByText("已入队",{exact:true});
    expect(screen.getByRole("status")).toHaveTextContent("已入队 1");
    expect(screen.getByRole("status")).not.toHaveTextContent("处理结果待确认");
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_enqueue")).toHaveLength(1);
    expect(bridge.call.mock.calls.some(([op])=>op==="job_execute")).toBe(false);
  });
  it("does not claim an uncertain import was refused",async()=>{
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{if(op==="ingest_member_import")throw new Error("SIMULATED lost import ACK");return fixture(op,p);});
    upload([picked("册/a.md")]);await screen.findByText("原件导入未确认",{exact:true});
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("原件导入未确认 1");
    expect(screen.queryByText("未导入",{exact:true})).toBeNull();
    expect(bridge.call.mock.calls.some(([op])=>["ingest_member_enqueue","job_execute"].includes(op))).toBe(false);
  });
  it("executes this batch's queued jobs to a real terminal state (A06)", async () => {
    upload([picked("册/a.md")]);
    const run = await screen.findByRole("button", { name: "开始处理本批文件" });
    await userEvent.setup().click(run);
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("job_execute", { job_id: `folder-text-${HASH}`, request_id:expect.stringMatching(/^folder_run_/), body:{deadline_ms:90000,split:false,words:false} }));
    expect(await screen.findByText("已成功", { exact: true })).toBeInTheDocument();
    expect(screen.getByText(/转换状态：已成功；原件已保留/)).toBeInTheDocument();
  });

  it("reports the two members of one completed conversion without a second execution", async () => {
    upload([picked("册/甲.md","相同内容"),picked("册/乙.md","相同内容")]);
    await waitFor(() => expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("已入队 2"));
    fireEvent.click(screen.getByRole("button", { name: "开始处理本批文件" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已成功 2"));
    expect(screen.getByRole("status")).not.toHaveTextContent(/重新处理|未确认|处理完毕/);
    expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
  });

  it("stops on request and continues on the next batch (A01 stop)", async () => {
    const gate: { release?: (value: unknown) => void } = {};
    bridge.call.mockImplementation((operation: string, payload: Record<string,unknown>) => operation === "ingest_member_import"
      ? new Promise((resolve) => { gate.release = resolve; })
      : fixture(operation,payload));
    upload([picked("册/a.md"), picked("册/b.md")]);
    await waitFor(() => expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "停止" }));
    const sent=bridge.call.mock.calls.find(([op])=>op==="ingest_member_import")![1];
    gate.release?.({batch_id:sent.batch_id,ordinal:sent.body.ordinal, source_id: "src-a", sha256: HASH, duplicate: false });
    // a.md completes; b.md was not started and remains for the next batch.
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("剩余 1 项待下一批"));
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "ingest_member_import")).toHaveLength(1);
  });

  it("does not claim an absolute path the browser never handed over", async () => {
    upload([picked("册/a.md")]);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已入队 1"));
    fireEvent.click(screen.getByText("导入与恢复说明", { selector: "summary" }));
    const note = screen.getByText(/无法从浏览器取得磁盘绝对路径/);
    expect(note).toBeInTheDocument();
    expect(note).not.toHaveTextContent("D:");
  });

  it("updates a failed row by stable key after async retry and never reimports or reenqueues", async () => {
    enqueueState="failed"; upload([picked("册/a.md")]);
    await screen.findByRole("button",{name:"重新处理失败文件"});
    const before=bridge.call.mock.calls.filter(([op])=>["ingest_member_import","ingest_member_enqueue"].includes(op)).length;
    await userEvent.setup().click(screen.getByRole("button",{name:"重新处理失败文件"}));
    await screen.findByText("已成功",{exact:true});
    expect(bridge.call.mock.calls.filter(([op])=>["ingest_member_import","ingest_member_enqueue"].includes(op))).toHaveLength(before);
    const call=bridge.call.mock.calls.find(([op])=>op==="job_execute")!;
    expect(call[1].request_id).not.toBe("historical_request");
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("已成功 1");
  });
  // Shape and error text from folder-picker-native-7525-20261024-01 and
  // current5822-folder-resume-existing-batch-20261024-04/failure_job.
  // Only the job/request/attempt identities are rebound to this synthetic row.
  function nativeDocxFailure(current: Status) {
    return {schema:"archeaxis.worker-response/v1",type:"job_result",request_id:current.request_id,
      job_id:current.job_id,attempt:current.attempt,protocol_minor:0,status:"failed",outputs:[],measurements:{},warnings:[],
      error:{code:"AAK-WORKER-003",message:"File is not a zip file",retryable:false}};
  }
  async function runDocxFailure(change: (result: ReturnType<typeof nativeDocxFailure>) => void = () => {}, filename = "broken.docx") {
    executionState="failed";
    let raw="";
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      const value=await fixture(op,p);
      if(op==="job_execution_status" && (value as Status).state==="failed") {
        const current=value as Status, result=nativeDocxFailure(current); change(result);
        raw=JSON.stringify(result); return {...current,error:raw};
      }
      return value;
    });
    upload([picked(`册/${filename}`)]);
    fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));
    await screen.findByText("失败待处理",{exact:true});
    return {row:screen.getByText(filename,{exact:true}).closest("tr")!,raw};
  }
  it("SIMULATED missing ASR component explains recovery, opens exact diagnostics and retains guarded retry",async()=>{
    const {row,raw}=await runDocxFailure(result=>{result.error.message=asrModelFailure({job_id:"fixture",request_id:"fixture",attempt:1}).error.message;},"speech.wav");
    expect(row).toHaveTextContent("缺少语音转写模型，本次转写未完成。");
    expect(row).toHaveTextContent("原件已保留");
    expect(row).toHaveTextContent("无需重新导入原件");
    expect(row).toHaveTextContent("应用不会自动下载模型");
    expect(row).not.toHaveTextContent("C:/registered/asr");
    expect(within(row).getByRole("button",{name:"查看处理进度"})).toBeEnabled();
    expect(within(row).getByRole("button",{name:"重新处理失败文件"})).toBeEnabled();
    const diagnostics=render(<DiagnosticConsole/>);
    fireEvent.click(within(row).getByRole("button",{name:"查看诊断：语音转写模型缺失诊断"}));
    await waitFor(()=>expect(diagnostics.container.querySelector("pre")).not.toBeNull());
    const report=JSON.parse(diagnostics.container.querySelector("pre")!.textContent!);
    expect(report.error).not.toMatch(/registered\/asr|app\/runtime|model-dir/);
    const original=JSON.parse(raw);
    expect(JSON.parse(report.error)).toEqual({
      ...original,error:{...original.error,message:"ASR model directory not found: [本地路径]"},
    });
    expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1);
  });
  it("SIMULATED native bad-DOCX failure has a readable neutral summary while diagnostics retain the exact worker error",async()=>{
    const {row,raw}=await runDocxFailure();
    expect(row).toHaveTextContent("文档结构无法读取，请检查文件格式或文件是否损坏。");
    expect(row).not.toHaveTextContent("archeaxis.worker-response/v1");
    expect(row).not.toHaveTextContent("File is not a zip file");
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("失败待处理 1");
    expect(view.container).not.toHaveTextContent("失败待重试");
    // Worker retryable:false is not a substitute for Core's continuation grant.
    expect(within(row).getByRole("button",{name:"重新处理失败文件"})).toBeEnabled();
    const diagnostics=render(<DiagnosticConsole/>);
    fireEvent.click(within(row).getByRole("button",{name:"查看诊断：此文件导入与转换详细信息"}));
    await waitFor(()=>expect(diagnostics.container.querySelector("pre")).not.toBeNull());
    expect(JSON.parse(diagnostics.container.querySelector("pre")!.textContent!).status.error).toBe(raw);
    expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
  });
  it.each(["schema","type","job_id","request_id","attempt","status"] as const)("SIMULATED mismatched embedded %s never attributes its failure reason to this row",async field=>{
    const {row}=await runDocxFailure(result=>{Object.assign(result,{[field]:field==="attempt"?2:"unrelated"});});
    expect(row).toHaveTextContent("转换未完成，请查看诊断详情核对原因。");
    expect(row).not.toHaveTextContent("文档结构无法读取");
    expect(row).not.toHaveTextContent("archeaxis.worker-response/v1");
  });
  it("SIMULATED unknown technical worker failure stays concise without implying a retry will fix it",async()=>{
    const {row}=await runDocxFailure(result=>{result.error.message="worker stack {private_path: C:/example} "+"long diagnostic ".repeat(60);});
    expect(row).toHaveTextContent("转换未完成，请查看诊断详情核对原因。");
    expect(row).not.toHaveTextContent("private_path");
    expect(row).not.toHaveTextContent("long diagnostic");
    expect(row).not.toHaveTextContent("稍后重试");
  });
  it("retries only the failed sibling and retains a successful source without any new import", async () => {
    bridge.call.mockImplementation(async (op:string,p:Record<string,unknown>)=>{
      if(op==="ingest_member_enqueue") { const body=p.body as {source_id:string}; const job=jobId(p),state=body.source_id===sourceFor("second")?"failed":"succeeded"; statuses.set(job,status(job,body.source_id,state,"historical_request"));return {job_id:job,state}; }
      return fixture(op,p);
    });
    upload([picked("册/a.md","first"),picked("册/b.md","second")]);
    await screen.findByRole("button",{name:"重新处理失败文件"});
    const successRow=screen.getByText("a.md",{exact:true}).closest("tr")!;
    expect(within(successRow).getByText("已成功",{exact:true})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"重新处理失败文件"}));
    await waitFor(()=>expect(screen.getAllByText("已成功",{exact:true})).toHaveLength(2));
    const executed=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(executed).toHaveLength(1);expect(executed[0][1].job_id).toBe(`folder-text-${createHash("sha256").update("second").digest("hex")}`);
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(2);
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_enqueue")).toHaveLength(2);
  });
  it("claims single flight synchronously for two retry clicks",async()=>{
    enqueueState="failed";upload([picked("册/a.md")]);const button=await screen.findByRole("button",{name:"重新处理失败文件"});
    const ack=deferred<unknown>();bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="job_execute"?ack.promise:fixture(op,p));
    fireEvent.click(button);fireEvent.click(button);
    await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1));
    const p=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];await act(async()=>{ack.resolve(await fixture("job_execute",p));});await screen.findByText("已成功",{exact:true});
  });
  it("lost ACK keeps one frozen request and same retry does not create another attempt",async()=>{
    let lost=true;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{const result=await fixture(op,p);if(op==="job_execute"&&lost){lost=false;throw new Error("SIMULATED lost ACK after durable claim");}return result;});
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));
    await screen.findByRole("button",{name:"重试上次处理"});const first=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];
    expect(screen.getByLabelText("选择文件夹")).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"重试上次处理"}));await screen.findByText("已成功",{exact:true});
    const calls=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(calls).toHaveLength(2);expect(calls[1][1]).toEqual(first);expect(statuses.get(String(first.job_id))?.attempt).toBe(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1);
  });
  it("UNKNOWN can reconcile the same durable terminal without sending inference or execution again",async()=>{
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{const result=await fixture(op,p);if(op==="job_execute")throw new Error("lost ACK");return result;});
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));
    fireEvent.click(await screen.findByRole("button",{name:"检查上次处理结果"}));await screen.findByText("已成功",{exact:true});
    expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
  });
  it("wrong execute ACK keeps UNKNOWN rather than accepting a sibling receipt",async()=>{
    render(<DiagnosticConsole/>);
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{const value=await fixture(op,p);return op==="job_execute"?{...(value as object),job_id:"wrong_job"}:value;});
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));await screen.findByRole("button",{name:"重试上次处理"});expect(screen.queryByText("已成功",{exact:true})).not.toBeInTheDocument();
    expect(screen.queryByText(/执行回执身份不匹配/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"查看诊断：此文件导入与转换详细信息"}));
    expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent("执行回执身份不匹配");
  });
  it("wrong request/source/budget readback cannot settle a frozen write",async()=>{
    render(<DiagnosticConsole/>);
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{const value=await fixture(op,p);return op==="job_execution_status"&&requests.size?{...(value as object),input_ref:"wrong_source"}:value;});
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));await screen.findByRole("button",{name:"重试上次处理"});expect(screen.queryByText(/状态回执身份不匹配/)).not.toBeInTheDocument();expect(screen.queryByText("已成功",{exact:true})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"查看诊断：此文件导入与转换详细信息"}));
    expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent("状态回执身份不匹配");
  });
  it("a rejected job or missing current eligibility never exposes a fresh execute",async()=>{
    enqueueState="rejected";upload([picked("册/a.md")]);await screen.findByText("已拒绝",{exact:true});expect(screen.queryByRole("button",{name:"重新处理失败文件"})).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"开始处理本批文件"})).not.toBeInTheDocument();expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(0);
  });
  it("definite Core permission refusal freezes identity and offers readback rather than blind execution",async()=>{
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{if(op==="job_execute")throw new ApiError(403,"route denied","unavailable");return fixture(op,p);});
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));await screen.findByRole("button",{name:"检查上次处理结果"});expect(screen.queryByRole("button",{name:"重试上次处理"})).not.toBeInTheDocument();expect(screen.getByLabelText("选择文件夹")).toBeDisabled();expect(screen.queryByRole("button",{name:"启用文字解析"})).toBeNull();
  });
  it("enables beside the frozen batch item, then explicitly retries the exact request",async()=>{
    let disabled=true;
    const row=()=>({capability:"text.extract",enabled:!disabled,enabled_basis:"the workspace's capability record; an absent record means enabled"});
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      if(op==="capabilities_list")return {capabilities:[row()]};
      if(op==="capability_set_enabled"){expect(p).toEqual({capability:"text.extract",enabled:true});disabled=false;return {capability:row()};}
      if(op==="job_execute"&&disabled){const row=statuses.get(String(p.job_id))!;const receipt={schema:"archeaxis.job-admission-refusal/v1",code:"AAK-CAP-001",job_id:p.job_id,request_id:p.request_id,input_ref:row.input_ref,kind:"text",capability:"text.extract",budget:p.body,admission_state:"NOT_ADMITTED",request_consumed:false,active_execution:false,enabled:false,same_request_retry_allowed:true} as JobAdmissionRefusal;throw new ApiError(409,"disabled","unavailable",undefined,receipt);}
      return fixture(op,p);
    });
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));
    const retry=await screen.findByRole("button",{name:"重试上次处理"});const first=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];expect(requests.size).toBe(0);
    fireEvent.click(screen.getByRole("button",{name:"启用文字解析"}));await screen.findByText(/该能力已启用，并已重新核对工作区设置/);
    expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);expect(requests.size).toBe(0);
    fireEvent.click(retry);await screen.findByText("已成功",{exact:true});
    const calls=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(calls).toHaveLength(2);expect(calls[1][1]).toEqual(first);expect(statuses.get(String(first.job_id))?.attempt).toBe(1);
  });  it("requests current Core cancellation with the exact execution identity; 202 is not terminal",async()=>{
    executionState="running";const ack=deferred<unknown>();bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="job_execution_cancel"?ack.promise:fixture(op,p));
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));await screen.findByText("作业运行中",{exact:true});fireEvent.click(screen.getByRole("button",{name:"请求取消当前转换"}));
    await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="job_execution_cancel")).toHaveLength(1));const execute=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];const cancel=bridge.call.mock.calls.find(([op])=>op==="job_execution_cancel")![1];expect(cancel).toEqual({job_id:execute.job_id,request_id:execute.request_id});
    await act(async()=>{ack.resolve({job_id:execute.job_id,request_id:execute.request_id,cancel_requested:true});});
    expect(screen.getAllByText(/取消待确认/).length).toBeGreaterThan(0);expect(screen.queryByText("已取消",{exact:true})).not.toBeInTheDocument();
    const old=statuses.get(String(execute.job_id))!;statuses.set(old.job_id,status(old.job_id,old.input_ref,"cancelled",old.request_id,old.attempt));await screen.findByText("已取消",{exact:true});expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("已取消 1");
    executionState="succeeded";await waitFor(()=>expect(screen.getByRole("button",{name:"重新处理失败文件"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"重新处理失败文件"}));await screen.findByText("已成功",{exact:true});const calls=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(calls).toHaveLength(2);expect(calls[1][1].request_id).not.toBe(execute.request_id);expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_import")).toHaveLength(1);
  });
  it("cancel versus success race respects persisted success, not the cancellation ACK",async()=>{
    executionState="running";bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{if(op==="job_execution_cancel"){const old=statuses.get(String(p.job_id))!;statuses.set(old.job_id,status(old.job_id,old.input_ref,"succeeded",old.request_id,old.attempt));return {job_id:p.job_id,request_id:p.request_id,cancel_requested:true};}return fixture(op,p);});
    upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));await screen.findByText("作业运行中",{exact:true});fireEvent.click(screen.getByRole("button",{name:"请求取消当前转换"}));await screen.findByText("已成功",{exact:true});expect(screen.queryByText("已取消",{exact:true})).not.toBeInTheDocument();
  });
  it("stopping later conversions leaves the current job to settle and does not start its sibling",async()=>{
    const ack=deferred<unknown>();bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="job_execute"?ack.promise:fixture(op,p));upload([picked("册/a.md"),picked("册/b.md")]);
    await waitFor(()=>expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("已入队 2"));fireEvent.click(screen.getByRole("button",{name:"开始处理本批文件"}));await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1));fireEvent.click(screen.getByRole("button",{name:"停止"}));
    const p=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];await act(async()=>{ack.resolve(await fixture("job_execute",p));});await screen.findByText("已成功",{exact:true});expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("已入队 1");
  });
  it.each(["queued","succeeded"])("ASR partial: folder %s status alone cannot confirm a full transcript", async state=>{
    enqueueState=state;
    upload([picked("册/a.wav"),picked("册/b.md")]);
    if(state==="queued"){
      await waitFor(()=>expect(screen.getByRole("button",{name:"开始处理本批文件"})).toBeEnabled());
      fireEvent.click(screen.getByRole("button",{name:"开始处理本批文件"}));
    }
    await waitFor(()=>expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("原件已保管 2 · 已成功 1 · 媒体结果待核对 1"));
    const audio=screen.getByText("a.wav").closest("tr")!;
    expect(audio).not.toHaveTextContent("已成功");
    fireEvent.click(within(audio).getByRole("button",{name:"打开并核对媒体结果"}));
    expect(bridge.open).toHaveBeenCalledWith(sourceFor("x"),`folder-transcribe-${HASH}`,HASH);
    expect(bridge.call.mock.calls.some(([op])=>op==="job_output")).toBe(false);
  });
  it("ASR partial: saved folder history keeps the source and media result without assuming coverage",async()=>{
    const pin={batch_id:"past",workspace_id:"w",restore_epoch:"e",ordinal:0,source_id:"voice",source_revision:HASH};
    bridge.call.mockResolvedValueOnce({...pin,folder_label:"册",expected_members:1,registered_members:1,complete:true,next_ordinal:null,
      members:[{...pin,relative_path:"a.wav",byte_length:1,job_id:"saved",job_state:"succeeded",kind:"transcribe",disposition:"pending"}]});
    view.rerender(<FolderIngest onOpenSource={bridge.open} requestedBatch={pin}/>);
    fireEvent.click(screen.getByRole("button",{name:"读取当前原件所在批次"}));
    await screen.findByText("a.wav");
    expect(screen.getByLabelText("批次真实统计")).toHaveTextContent("原件已保管 1 · 媒体结果待核对 1");
    fireEvent.click(screen.getByRole("button",{name:"打开并核对媒体结果"}));
    expect(bridge.open).toHaveBeenCalledWith("voice","saved",HASH);
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["ingest_batch_get"]);
  });
  it("successful locate passes real source and saved job, original-only locate carries no invented job",async()=>{
    enqueueState="succeeded";upload([picked("册/a.md"),picked("册/original.bin")]);await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("已成功 1 · 仅保管 1"));fireEvent.click(await screen.findByRole("button",{name:"打开成功产物与来源"}));expect(bridge.open).toHaveBeenCalledWith(sourceFor("x"),`folder-text-${HASH}`,HASH);fireEvent.click(screen.getByRole("button",{name:"打开保留原件"}));expect(bridge.open).toHaveBeenCalledWith(sourceFor("x"),undefined,HASH);expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(0);
  });
  it("unmounted late ACK cannot change a newly mounted batch or start further conversion",async()=>{
    const ack=deferred<unknown>();bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="job_execute"?ack.promise:fixture(op,p));upload([picked("册/a.md")]);fireEvent.click(await screen.findByRole("button",{name:"开始处理本批文件"}));await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1));const p=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];view.unmount();view=render(<FolderIngest onOpenSource={bridge.open}/>);await act(async()=>{ack.resolve(await fixture("job_execute",p));});expect(screen.queryByText("已成功",{exact:true})).not.toBeInTheDocument();expect(screen.queryByLabelText("批次真实统计")).not.toBeInTheDocument();
  });
});
