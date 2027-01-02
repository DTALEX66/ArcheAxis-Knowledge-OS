import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import type { CoreWorkingStateSession } from "../presentation/coreWorkingState";
import { ApiError } from "../api/client";
import { CanonicalContextSpace } from "../spaces/CanonicalContextSpace";
import { parseLocalExpiry } from "../presentation/localExpiry";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import type { DocumentDto, ContextGrantDto } from "../api/generated/core-contract";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
type J=Record<string,any>;
const grant=(state:ContextGrantDto["state"]="candidate"):ContextGrantDto=>({schema:"archeaxis.context-grant/v1",purpose:"学习资料",consumer:"local-machine",operations:["answer"],knowledge_id:"knowledge_original",provenance:[{kind:"knowledge",knowledge_id:"knowledge_original"}],authorization_basis:"本人决定",expires_at:null,state});
function dto(id:string,value=grant(),version=1):DocumentDto{return {context_grant_access:{workspace_id:"workspace_one",restore_epoch:"initial",fenced:false},document_id:id,title:id,version,content_sha256:"a".repeat(64),source_id:null,source_revision:null,text_projection:"原文",blocks:[],editor_json:{type:"doc",attrs:{archeaxis_context_grant:value,ownerUnknown:{raw:"原始载荷"}},content:[{type:"future",payload:"保留原文"}]}};}
let docs:Map<string,DocumentDto>,writes:J[],original:(op:string,p?:J)=>Promise<unknown>;
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);docs=new Map([["context_saved",dto("context_saved")]]);writes=[];bridge.call.mockReset();original=async(op,p={})=>{
 if(op==="machine_contexts_list")return {items:[...docs.values()].map(d=>({document_id:d.document_id,title:d.title,version:d.version,content_sha256:d.content_sha256})),next_cursor:null};
 if(op==="document_get")return structuredClone(docs.get(p.document_id));
 if(op==="document_create"){writes.push(structuredClone(p));const id=await documentRequestIdentity(p.body.create_request_id);if(!docs.has(id))docs.set(id,{...dto(id),title:p.body.title,editor_json:structuredClone(p.body.editor_json)});return structuredClone(docs.get(id));}
 if(op==="document_draft"){writes.push(structuredClone(p));const old=docs.get(p.document_id)!;const next={...old,version:old.version+1,editor_json:structuredClone(p.body.editor_json)};docs.set(p.document_id,next);return structuredClone(next);}
 throw new Error(`unimplemented ${op}`);
};bridge.call.mockImplementation(original);});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
it.each(["version","digest"])("prevents using an opened grant when the list pin no longer matches (%s)",async(field)=>{
 const onUse=vi.fn();const first=dto("context_saved",grant("granted"));
 docs.set("context_saved",first);render(<CanonicalContextSpace onUse={onUse}/>);
 const pick=await screen.findByRole("button",{name:"context_saved · v1"});fireEvent.click(pick);
 await screen.findByText("上下文版本 1");
 const use=screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"});expect(use).toBeEnabled();
 const next={...first,...(field==="version"?{version:2}:{content_sha256:"b".repeat(64)})};
 docs.set("context_saved",next);fireEvent.click(pick);
 expect(await screen.findByRole("alert")).toHaveTextContent("授权版本或内容已变化");
 expect(screen.getByText("上下文版本 1")).toBeInTheDocument();
 expect(screen.getByText("状态：授权待核对")).toBeInTheDocument();
 expect(use).toBeDisabled();fireEvent.click(use);expect(onUse).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"刷新上下文"}));
 await waitFor(()=>expect(screen.queryByText("正在读取上下文…")).not.toBeInTheDocument());
 expect(use).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"context_saved · v"+next.version}));
 await waitFor(()=>expect(use).toBeEnabled());fireEvent.click(use);
 expect(onUse).toHaveBeenCalledWith({document_id:next.document_id,version:next.version,content_sha256:next.content_sha256,purpose:"学习资料"},grant("granted"));
 expect(writes).toEqual([]);
});
it("distinguishes equal-title short-ID results and sends the full selected identity with discoverable diagnostics",async()=>{
 resetDiagnostics();const first="knowledge_sameprefix_"+"a".repeat(40)+"_tail12",second="knowledge_sameprefix_"+"b".repeat(40)+"_tail12";
 bridge.call.mockImplementation(async(op,p)=>op==="search"?{items:[{knowledge_id:first,head:"同名知识"},{knowledge_id:second,head:"同名知识"}]}:op==="knowledge_get"?{knowledge_id:p.id,status:"accepted"}:original(op,p));
 render(<><CanonicalContextSpace/><DiagnosticConsole/></>);
 fireEvent.click(screen.getByRole("button",{name:"新建上下文候选"}));
 fireEvent.change(screen.getByLabelText("查找已保存知识"),{target:{value:"同名"}});fireEvent.click(screen.getByRole("button",{name:"查找上下文知识"}));
 fireEvent.click(await screen.findByRole("button",{name:/同名知识 · 结果 2/}));
 await waitFor(()=>expect(screen.getByRole("button",{name:"查看诊断：固定知识完整编号"})).toBeInTheDocument());
 expect(bridge.call).toHaveBeenCalledWith("knowledge_get",{id:second});
 fireEvent.click(screen.getByRole("button",{name:"查看诊断：固定知识完整编号"}));
 expect(screen.getByLabelText("诊断控制台")).toHaveTextContent(second);expect(screen.getByLabelText("诊断控制台")).not.toHaveTextContent(first);
 expect(writes).toEqual([]);resetDiagnostics();
});
async function open(){fireEvent.click(await screen.findByRole("button",{name:"context_saved · v1"}));await waitFor(()=>expect(screen.getByLabelText("用途")).toHaveValue("学习资料"));const fields=screen.getByLabelText("上下文授权设置") as HTMLDetailsElement;if(!fields.open){fireEvent.click(fields.querySelector("summary")!);await waitFor(()=>expect(fields.open).toBe(true));}}
it("preserves unknown envelope while explicit grant/readback supplies exact consumption, then revokes without erasing source",async()=>{
 const use=vi.fn();render(<CanonicalContextSpace onUse={use}/>);await open();fireEvent.click(screen.getByRole("button",{name:"明确授权并保存"}));await screen.findByText("已保存并核对授权。");expect(writes[0].body.editor_json.attrs.ownerUnknown).toEqual({raw:"原始载荷"});expect(writes[0].body.editor_json.content).toEqual([{type:"future",payload:"保留原文"}]);fireEvent.click(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"}));expect(use.mock.calls[0][0]).toEqual({document_id:"context_saved",version:2,content_sha256:"a".repeat(64),purpose:"学习资料"});fireEvent.click(screen.getByRole("button",{name:"撤回上下文授权"}));await screen.findByText("已撤回并核对授权。");expect(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"})).toBeDisabled();expect((docs.get("context_saved")!.editor_json as J).attrs.archeaxis_context_grant.state).toBe("revoked");
});
it("lost acknowledgement freezes create identity and does not erase a later draft",async()=>{
 let first=true;bridge.call.mockImplementation(async(op,p)=>{const result=await original(op,p);if(op==="document_create"&&first){first=false;throw new Error("lost ack");}return result;});render(<CanonicalContextSpace/>);fireEvent.click(screen.getByRole("button",{name:"新建上下文候选"}));fireEvent.change(screen.getByLabelText("用途"),{target:{value:"发送版本"}});fireEvent.click(screen.getByRole("button",{name:"保存上下文草稿"}));await screen.findByRole("alert");fireEvent.change(screen.getByLabelText("用途"),{target:{value:"随后编辑"}});fireEvent.click(screen.getByRole("button",{name:"重试原上下文保存"}));await screen.findByText("已保存提交版本，后续编辑已保留。");expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(screen.getByLabelText("用途")).toHaveValue("随后编辑");expect(docs.size).toBe(2);
});
it("readback with matching grant but altered owner data cannot qualify a save or consumption",async()=>{
 bridge.call.mockImplementation(async(op,p)=>{const result=await original(op,p) as DocumentDto;if(op==="document_get"&&result?.version===2)(result.editor_json as J).attrs.ownerUnknown={raw:"CHANGED"};return result;});render(<CanonicalContextSpace/>);await open();fireEvent.click(screen.getByRole("button",{name:"明确授权并保存"}));await screen.findByRole("alert");expect(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"})).toBeDisabled();expect(screen.getByRole("button",{name:"核对原保存结果"})).toBeInTheDocument();
});
it("preserves the edited purpose and distinguishes list failure from an empty library across retry",async()=>{
 bridge.call.mockRejectedValueOnce(new Error("offline"));
 render(<CanonicalContextSpace/>);
 expect(await screen.findByRole("alert")).toHaveTextContent("上下文列表读取失败");
 fireEvent.click(screen.getByRole("button",{name:"新建上下文候选"}));
 fireEvent.change(screen.getByLabelText("用途"),{target:{value:"未保存的用途"}});
 expect(screen.getByRole("alert")).toHaveTextContent("上下文列表读取失败");
 fireEvent.click(screen.getByRole("button",{name:"刷新上下文"}));
 await screen.findByRole("button",{name:"context_saved · v1"});
 expect(screen.queryByText("上下文列表读取失败，请刷新。")).not.toBeInTheDocument();
 expect(screen.getByLabelText("用途")).toHaveValue("未保存的用途");
 expect(writes).toEqual([]);
});
it("list error is explicit rather than an empty saved context claim",async()=>{
 bridge.call.mockRejectedValue(new Error("offline"));render(<CanonicalContextSpace/>);await screen.findByRole("alert");expect(screen.queryByText("先查找要授权的知识。")).not.toBeInTheDocument();expect(writes).toEqual([]);
});

it("stages local expiry without silently granting, saving or dropping it on a switch",async()=>{
 const use=vi.fn();render(<CanonicalContextSpace onUse={use}/>);await open();const local="2032-07-09T10:11:23";
 fireEvent.change(screen.getByLabelText("到期时间（本地时间）"),{target:{value:local}});expect(screen.getByRole("button",{name:"明确授权并保存"})).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"保存上下文草稿"}));fireEvent.click(screen.getByRole("button",{name:"新建上下文候选"}));expect(writes).toEqual([]);expect(parseLocalExpiry((screen.getByLabelText("到期时间（本地时间）") as HTMLInputElement).value)).toBe(parseLocalExpiry(local));
 fireEvent.click(screen.getByRole("button",{name:"取消到期时间修改"}));expect(screen.getByLabelText("到期时间（本地时间）")).toHaveValue("");fireEvent.change(screen.getByLabelText("到期时间（本地时间）"),{target:{value:local}});fireEvent.click(screen.getByRole("button",{name:"应用到期时间"}));fireEvent.click(screen.getByRole("button",{name:"保存上下文草稿"}));await waitFor(()=>expect(writes).toHaveLength(1));expect(writes[0].body.editor_json.attrs.archeaxis_context_grant.expires_at).toBe(parseLocalExpiry(local));expect(writes[0].body.editor_json.attrs.archeaxis_context_grant.state).toBe("candidate");expect(use).not.toHaveBeenCalled();
});
it.each([0,Number.MAX_SAFE_INTEGER])("retains exact persisted expiry %s when only purpose changes",async(expires_at)=>{
 docs.set("context_saved",dto("context_saved",{...grant(),expires_at}));render(<CanonicalContextSpace/>);await open();if(expires_at===0)expect(parseLocalExpiry((screen.getByLabelText("到期时间（本地时间）") as HTMLInputElement).value)).toBe(0);else expect(screen.getByText(/日期选择器无法显示原到期时间/)).toBeInTheDocument();fireEvent.change(screen.getByLabelText("用途"),{target:{value:"更改说明"}});fireEvent.click(screen.getByRole("button",{name:"保存上下文草稿"}));await waitFor(()=>expect(writes).toHaveLength(1));expect(writes[0].body.editor_json.attrs.archeaxis_context_grant.expires_at).toBe(expires_at);
});

const transitions = [
  { from: "candidate", action: "明确授权并保存", pending: "授权", to: "granted", label: "已授权" },
  { from: "granted", action: "撤回上下文授权", pending: "撤回", to: "revoked", label: "已撤回" },
] as const;
const useLabel="使用已保存上下文进入纠正与评测";
const button=(name:string)=>screen.getByRole("button",{name});

it.each(transitions)("empty draft purpose blocks authorization; withdrawal obeys the saved authority ($from to $to)",async({from,action,label})=>{
  const saved=dto("context_saved",grant(from)); docs.set(saved.document_id,saved); const use=vi.fn(); const neighbor=dto("context_neighbor",grant("granted")); if(from==="granted") docs.set(neighbor.document_id,neighbor);
  render(<CanonicalContextSpace onUse={use}/>); await open();
  const input=screen.getByLabelText("用途");
  fireEvent.change(input,{target:{value:"  "}});
  if(from==="granted"){
    expect(button(action)).toBeEnabled();
    expect(button(useLabel)).toBeDisabled(); expect(writes).toEqual([]);
    fireEvent.click(button(action));
    await screen.findByText("已撤回并核对原授权。未保存的编辑已保留为新草稿，尚未授权。");
    const exact=structuredClone(saved.editor_json) as J;
    exact.attrs.archeaxis_context_grant.state="revoked";
    expect(writes).toEqual([{document_id:saved.document_id,body:{expected_version:1,editor_json:exact}}]);
    expect(writes[0].body.editor_json.attrs.archeaxis_context_grant.purpose).toBe("学习资料");
    expect(docs.get(saved.document_id)).toEqual({...saved,version:2,editor_json:exact});
    expect(docs.get(neighbor.document_id)).toEqual(neighbor); expect(docs.size).toBe(2);
    expect(input).toHaveValue("  "); expect(input).toBeEnabled();
    expect(screen.getByText(/^状态：/)).toHaveTextContent("候选");
    expect(button(useLabel)).toBeDisabled(); expect(button("明确授权并保存")).toBeDisabled();
    fireEvent.click(button(useLabel)); fireEvent.click(button("明确授权并保存"));
    expect(writes).toHaveLength(1); expect(use).not.toHaveBeenCalled(); return;
  }
  expect(button(action)).toBeDisabled();
  fireEvent.click(button(action));
  expect(screen.getByText(/^状态：/)).not.toHaveTextContent(label);
  expect(input).toBeEnabled();
  expect(button(useLabel)).toBeDisabled();
  expect(writes).toHaveLength(0);
  fireEvent.change(input,{target:{value:"学习资料"}});
  expect(button(action)).toBeEnabled();
  fireEvent.click(button(from==="candidate" ? "保存上下文草稿" : action));
  await screen.findByText(from==="candidate" ? "已保存候选，尚未授权。" : "已撤回并核对授权。");
  expect(writes).toHaveLength(1);
  expect(writes[0].body.editor_json.attrs.archeaxis_context_grant.state).toBe(from==="candidate" ? "candidate" : "revoked");
});

it.each(transitions)("a definite refusal of $to preserves the editable $from and no retry",async({from,action,label})=>{
  docs.set("context_saved",dto("context_saved",grant(from)));
  let sends=0;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="document_draft"){ sends++; throw new ApiError(422,"refused"); }
    return original(op,p);
  });
  render(<CanonicalContextSpace/>); await open(); fireEvent.click(button(action));
  await screen.findByRole("alert");
  expect(screen.getByText(/^状态：/)).not.toHaveTextContent(label);
  expect(screen.getByLabelText("用途")).toBeEnabled();
  expect(button(action)).toBeEnabled();
  expect(screen.queryByRole("button",{name:"重试原上下文保存"})).toBeNull();
  expect(sends).toBe(1);
  expect((docs.get("context_saved")!.editor_json as J).attrs.archeaxis_context_grant.state).toBe(from);
});

it.each(transitions)("lost $to acknowledgement stays pending until a read-only reconciliation",async({from,action,pending,label})=>{
  docs.set("context_saved",dto("context_saved",grant(from)));
  bridge.call.mockImplementation(async(op,p)=>{
    const value=await original(op,p);
    if(op==="document_draft") throw new Error("lost acknowledgement");
    return value;
  });
  const use=vi.fn();
  render(<CanonicalContextSpace onUse={use}/>); await open(); fireEvent.click(button(action));
  await screen.findByRole("alert");
  expect(screen.getByText(/^状态：/)).toHaveTextContent(pending+"结果待核对");
  expect(button(useLabel)).toBeDisabled();
  expect(button("明确授权并保存")).toBeDisabled();
  expect(button("撤回上下文授权")).toBeDisabled();
  expect(screen.getByLabelText("用途")).toBeDisabled();
  fireEvent.click(button("核对原保存结果"));
  await screen.findByText("原保存结果已核对。");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText(/^状态：/)).toHaveTextContent(label);
  expect(writes).toHaveLength(1);
  expect(use).not.toHaveBeenCalled();
  if(from==="candidate") expect(button(useLabel)).toBeEnabled();
  else expect(button(useLabel)).toBeDisabled();
});

it("acknowledged write followed by a mismatched read must not be resent or accepted by reconciliation",async()=>{
  let altered=true;
  bridge.call.mockImplementation(async(op,p)=>{
    const value=await original(op,p) as DocumentDto;
    return op==="document_get" && value.version===2 && altered ? {...value,content_sha256:"b".repeat(64)} : value;
  });
  render(<CanonicalContextSpace/>); await open(); fireEvent.click(button("明确授权并保存"));
  await screen.findByRole("alert");
  expect(button(useLabel)).toBeDisabled();
  expect(screen.queryByRole("button",{name:"重试原上下文保存"})).toBeNull();
  fireEvent.click(button("核对原保存结果"));
  await screen.findByText("原文只读");
  fireEvent.click(button("返回保留的草稿"));
  expect(button(useLabel)).toBeDisabled();
  altered=false;
  fireEvent.click(button("核对原保存结果"));
  await screen.findByText("原保存结果已核对。");
  expect(button(useLabel)).toBeEnabled();
  expect(writes).toHaveLength(1);
});

it.each([false,true])("revokes only the last saved grant and keeps unsaved fields ungranted (lost acknowledgement %s)",async lost=>{
  const saved=dto("context_saved",grant("granted"));
  docs.set(saved.document_id,saved);
  bridge.call.mockImplementation(async(op,p)=>{
    const result=await original(op,p);
    if(lost && op==="document_draft")throw new Error("LOST_ACK");
    return result;
  });
  const use=vi.fn();
  render(<CanonicalContextSpace onUse={use}/>);await open();
  const purpose=screen.getByLabelText("用途");
  fireEvent.change(purpose,{target:{value:"待讨论的另一个用途"}});
  fireEvent.click(screen.getByRole("checkbox",{name:"允许本地复测"}));
  expect(button(useLabel)).toBeDisabled();
  fireEvent.click(button("撤回上下文授权"));
  await waitFor(()=>expect(writes).toHaveLength(1));
  expect(writes[0].document_id).toBe(saved.document_id);
  expect(writes[0].body.expected_version).toBe(1);
  const revoked=structuredClone(saved.editor_json) as J;
  revoked.attrs.archeaxis_context_grant.state="revoked";
  expect(writes[0].body.editor_json).toEqual(revoked);
  if(lost){
    await screen.findByRole("alert");
    expect(screen.getByText(/^状态：/)).toHaveTextContent("撤回结果待核对");
    expect(screen.queryByText(/已撤回并核对/)).toBeNull();
    fireEvent.click(button("核对原保存结果"));
  }
  expect(await screen.findByText(/已撤回并核对原授权/)).toBeVisible();
  expect(screen.getByText(/^状态：/)).toHaveTextContent("候选，尚未授权");
  expect(purpose).toHaveValue("待讨论的另一个用途");
  expect(screen.getByRole("checkbox",{name:"允许本地复测"})).toBeChecked();
  expect(screen.queryByRole("button",{name:"撤回上下文授权"})).toBeNull();
  expect(button(useLabel)).toBeDisabled();
  expect(button("保存上下文草稿")).toBeEnabled();
  expect(docs.size).toBe(1);
  expect(writes).toHaveLength(1);
  expect(use).not.toHaveBeenCalled();
});
it("keeps an expired grant readable and revocable without allowing reuse",async()=>{
  docs.set("context_saved",dto("context_saved",{...grant("granted"),expires_at:1}));
  const use=vi.fn();
  render(<CanonicalContextSpace onUse={use}/>);await open();
  expect(screen.getByText(/^状态：/)).toHaveTextContent("已到期");
  expect(button(useLabel)).toBeDisabled();
  fireEvent.click(button(useLabel));
  expect(use).not.toHaveBeenCalled();
  expect(button("撤回上下文授权")).toBeEnabled();
  expect(writes).toEqual([]);
});
it.each(["fenced","missing","other-epoch","other-workspace","recovery","fresh"] as const)(
 "only uses a matching current grant after restore (%s)", async mode=>{
  const saved=dto("context_saved",grant("granted"));
  const server={workspace_id:"workspace_one",restore_epoch:"d".repeat(32),recovery_requires_confirmation:mode==="recovery"};
  saved.context_grant_access=mode==="missing"?undefined:{
    workspace_id:mode==="other-workspace"?"other":server.workspace_id,
    restore_epoch:mode==="other-epoch"?"initial":server.restore_epoch,fenced:mode==="fenced",
  };
  docs.set(saved.document_id,saved);
  const view={server,status:"ready",state:{}};
  const session={subscribe:()=>()=>{},getSnapshot:()=>view} as unknown as CoreWorkingStateSession;
  const use=vi.fn();
  render(<CoreWorkingStateProvider session={session}><CanonicalContextSpace onUse={use}/></CoreWorkingStateProvider>);
  await open();
  const status=screen.getByText(/^状态：/);
  if(mode==="fresh"){
    expect(status).toHaveTextContent("已授权");
    expect(button(useLabel)).toBeEnabled();
  }else{
    expect(status).not.toHaveTextContent("已授权");
    if(mode==="fenced"){
      expect(status).toHaveTextContent("恢复前的授权已停用");
      expect(screen.queryByRole("button",{name:"撤回上下文授权"})).toBeNull();
    }
    expect(button(useLabel)).toBeDisabled();
  }
  fireEvent.click(button(useLabel));
  expect(use).toHaveBeenCalledTimes(mode==="fresh"?1:0);
  expect(writes).toEqual([]);
 });
it.each(["verified","restored","inactive","expired","drift","other-id","other-version","other-hash","other-editor","timeout"])(
  "only reports continued permission after a refused revoke and an exact eligible read (%s)", async mode => {
    const originalGrant = { ...grant("granted"), expires_at: mode === "expired" ? 0 : null };
    const doc = dto("context_saved", originalGrant);
    docs.set(doc.document_id, doc);
    const server = { workspace_id:"workspace_one", restore_epoch:mode==="restored" ? "a".repeat(32) : "initial",recovery_requires_confirmation:false };
    doc.context_grant_access = {workspace_id:server.workspace_id,restore_epoch:server.restore_epoch,fenced:false};
    const view = { server, status:"ready", state:{} };
    const session = { subscribe:()=>()=>{}, getSnapshot:()=>view } as unknown as CoreWorkingStateSession;
    let writes=0;
    bridge.call.mockImplementation(async (op,p) => {
      if(op==="document_draft") { writes++; throw new ApiError(422,"SYNTHETIC_REFUSED"); }
      if(op==="knowledge_qualification") {
        expect(p).toEqual({id:originalGrant.knowledge_id});
        return {exists:true,knowledge_id:originalGrant.knowledge_id,status:"accepted",active:mode!=="inactive",currentness:"current",successor_count:0,superseded_by:null};
      }
      if(op==="document_get" && writes) {
        if(mode==="timeout") throw new Error("SYNTHETIC_TIMEOUT");
        if(mode==="drift") view.server={...server,workspace_id:"workspace_other"};
        if(mode==="other-id") return {...doc,document_id:"context_other"};
        if(mode==="other-version") return {...doc,version:doc.version+1};
        if(mode==="other-hash") return {...doc,content_sha256:"b".repeat(64)};
        if(mode==="other-editor") return dto(doc.document_id,{...originalGrant,purpose:"不同用途"});
      }
      return original(op,p);
    });
    render(<CoreWorkingStateProvider session={session}><CanonicalContextSpace/></CoreWorkingStateProvider>);
    await open();
    fireEvent.click(button("撤回上下文授权"));
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(mode==="verified"?"撤回未保存，原授权仍有效":"撤回未保存，原授权状态待核对");
    expect(notice).toBeVisible();
    expect(screen.getByText(/^状态：/)).not.toHaveTextContent("已撤回");
    expect(screen.queryByText(/SYNTHETIC_/)).toBeNull();
    if(mode==="drift")expect(button("撤回上下文授权")).toBeDisabled();
    else expect(button("撤回上下文授权")).toBeEnabled();
    if(mode!=="verified") expect(button(useLabel)).toBeDisabled();
    expect(writes).toBe(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_get").length).toBeLessThanOrEqual(2);
    expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","document_draft","knowledge_qualification"].includes(op))).toBe(true);
  }
);
it("retains a confirmed write through a read timeout and ignores other selections until explicit reconciliation", async ()=>{
  docs.set("context_other",dto("context_other"));
  docs.set("context_saved",dto("context_saved",grant("granted")));
  let timeout = true;
  bridge.call.mockImplementation(async (op,p)=>{
    const result=await original(op,p) as DocumentDto;
    if(op==="document_get" && writes.length && timeout) throw new Error("synthetic read timeout");
    return result;
  });
  render(<CanonicalContextSpace/>);await open();
  fireEvent.click(button("撤回上下文授权"));await screen.findByRole("alert");
  expect(screen.getByText(/^状态：/)).toHaveTextContent("撤回结果待核对");
  expect(screen.queryByText(/原授权仍有效|已撤回/)).toBeNull();
  expect(screen.queryByRole("button",{name:"重试原上下文保存"})).toBeNull();
  fireEvent.click(button("context_other · v1"));
  fireEvent.click(button("撤回上下文授权"));
  expect(bridge.call.mock.calls.some(([op,p])=>op==="document_get"&&p.document_id==="context_other")).toBe(false);
  expect(writes).toHaveLength(1);
  timeout=false;
  fireEvent.click(button("核对原保存结果"));
  await screen.findByText("原保存结果已核对。");
  expect(screen.getByText(/^状态：/)).toHaveTextContent("已撤回");
  expect(writes).toHaveLength(1);
});

it("keeps other views blocked across unknown saves, rechecking the exact grant only after settlement",async()=>{
 const channel=new BroadcastChannel("aaos-context-invalidation-v1");
 try {
 const id="context_saved";
 docs.set(id,dto(id,grant("granted")));
 const onUse=vi.fn();
 render(<CanonicalContextSpace onUse={onUse}/>);
 fireEvent.click(await screen.findByRole("button",{name:"context_saved · v1"}));
 await screen.findByText("上下文版本 1");
 const use=screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"});
 const send=(state:string,ticket:string,doc=id)=>channel.postMessage({id:doc,state,ticket});
 send("saving","a","unrelated");
 expect(use).toBeEnabled();
 send("saving","a");await waitFor(()=>expect(use).toBeDisabled());
 send("uncertain","a");send("saving","b");send("settled","b");
 await waitFor(()=>expect(screen.getByText(/^状态：/)).toHaveTextContent("授权待核对"));
 fireEvent.focus(window);expect(use).toBeDisabled();
 const get=vi.fn();
 bridge.call.mockImplementation(async(op,p)=>{if(op==="document_get")get(p);return original(op,p);});
 docs.set(id,dto(id,grant("revoked"),2));send("settled","a");
 await waitFor(()=>expect(screen.getByText(/^状态：/)).toHaveTextContent("已撤回（当前 v2）"));
 expect(get).toHaveBeenCalledWith({document_id:id});
 expect(use).toBeDisabled();fireEvent.click(use);expect(onUse).not.toHaveBeenCalled();
 expect(screen.queryByRole("button",{name:"撤回上下文授权"})).toBeNull();
 expect(writes).toHaveLength(0);
 } finally {channel.close();}
});

it("places knowledge, purpose, basis and expiry before the single explicit grant action group",async()=>{
 render(<CanonicalContextSpace/>);
 fireEvent.click(await screen.findByRole("button",{name:"context_saved · v1"}));
 await screen.findByText("上下文版本 1");
 const actions=screen.getByRole("group",{name:"保存与使用授权"});
 for(const name of ["用途","查找已保存知识","授权依据","到期时间（本地时间）"]){
  const field=screen.getByLabelText(name);
  expect(field.compareDocumentPosition(actions)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 }
 const confirm=screen.getByRole("button",{name:"明确授权并保存"});
 expect(actions.contains(confirm)).toBe(true);
 expect(confirm).toBeEnabled();
 expect(writes).toEqual([]);
});

it.each(["","  "])("revokes the fixed saved context despite a blank unsaved purpose (%j)",async(purpose)=>{
 const saved=dto("context_saved",grant("granted"));docs.set(saved.document_id,saved);
 const use=vi.fn();render(<CanonicalContextSpace onUse={use}/>);await open();
 fireEvent.change(screen.getByLabelText("用途"),{target:{value:purpose}});
 fireEvent.click(screen.getByRole("checkbox",{name:"允许本地复测"}));
 expect(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"})).toBeDisabled();
 const revoke=screen.getByRole("button",{name:"撤回上下文授权"});
 expect(revoke).toBeEnabled();fireEvent.click(revoke);
 await screen.findByText(/已撤回并核对原授权/);
 const exact=structuredClone(saved.editor_json) as J;exact.attrs.archeaxis_context_grant.state="revoked";
 expect(writes).toEqual([{document_id:saved.document_id,body:{expected_version:1,editor_json:exact}}]);
 expect(screen.getByLabelText("用途")).toHaveValue(purpose);
 expect(screen.getByRole("checkbox",{name:"允许本地复测"})).toBeChecked();
 expect(screen.getByText(/^状态：/)).toHaveTextContent("候选，尚未授权");
 expect(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"})).toBeDisabled();
 expect(screen.getByRole("button",{name:"明确授权并保存"})).toBeDisabled();
 expect(use).not.toHaveBeenCalled();expect(docs.size).toBe(1);
});

it("confirmed context discard cancels a new blank-purpose draft without creating an authorization",async()=>{
 render(<CanonicalContextSpace/>);
 const create=await screen.findByRole("button",{name:"新建上下文候选"});fireEvent.click(create);
 fireEvent.change(screen.getByLabelText("授权依据"),{target:{value:"未保存的依据"}});
 const discard=screen.getByRole("button",{name:"放弃上下文未保存修改"});
 discard.focus();fireEvent.click(discard);
 let dialog=await screen.findByRole("alertdialog",{name:"放弃上下文未保存修改？"});
 expect(within(dialog).getByRole("button",{name:"继续编辑"})).toHaveFocus();
 fireEvent.click(within(dialog).getByRole("button",{name:"继续编辑"}));
 await waitFor(()=>expect(discard).toHaveFocus());
 expect(screen.getByLabelText("授权依据")).toHaveValue("未保存的依据");
 expect(writes).toEqual([]);
 fireEvent.click(discard);dialog=await screen.findByRole("alertdialog");
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await waitFor(()=>expect(create).toHaveFocus());
 expect(screen.getByText("已放弃未保存的上下文候选。")).toBeVisible();
 expect(writes).toEqual([]);expect(docs.size).toBe(1);
 fireEvent.click(create);expect(screen.getByLabelText("用途")).toHaveValue("");expect(screen.getByLabelText("授权依据")).toHaveValue("");
});

it("confirmed context discard restores an exact saved grant and leaves all persisted fields untouched",async()=>{
 const saved=dto("context_saved",grant("granted"));docs.set(saved.document_id,saved);
 const use=vi.fn();render(<CanonicalContextSpace onUse={use}/>);await open();
 fireEvent.change(screen.getByLabelText("用途"),{target:{value:"不提交的变更"}});
 fireEvent.click(screen.getByRole("checkbox",{name:"允许本地复测"}));
 const discard=screen.getByRole("button",{name:"放弃上下文未保存修改"});fireEvent.click(discard);
 const dialog=await screen.findByRole("alertdialog");
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await waitFor(()=>expect(screen.getByRole("heading",{name:"上下文版本 1"})).toHaveFocus());
 expect(screen.getByLabelText("用途")).toHaveValue("学习资料");
 expect(screen.getByRole("checkbox",{name:"允许本地复测"})).not.toBeChecked();
 expect(docs.get(saved.document_id)).toEqual(saved);expect(writes).toEqual([]);expect(use).not.toHaveBeenCalled();
 expect(screen.getByRole("button",{name:"撤回上下文授权"})).toBeEnabled();
});

it("context discard never clears a submitted or uncertain original save",async()=>{
 const prior=original;bridge.call.mockImplementation(async(op,p)=>{const r=await prior(op,p);if(op==="document_create")throw Error("lost original context write");return r;});
 render(<CanonicalContextSpace/>);fireEvent.click(screen.getByRole("button",{name:"新建上下文候选"}));
 fireEvent.change(screen.getByLabelText("用途"),{target:{value:"待核对的原用途"}});
 fireEvent.click(screen.getByRole("button",{name:"保存上下文草稿"}));await screen.findByRole("alert");
 expect(screen.getByRole("button",{name:"核对原保存结果"})).toBeVisible();
 expect(screen.getByRole("button",{name:"放弃上下文未保存修改"})).toBeDisabled();
 expect(screen.queryByRole("alertdialog")).toBeNull();expect(writes).toHaveLength(1);
 expect(screen.getByLabelText("用途")).toHaveValue("待核对的原用途");
});

it("summarises the saved permission by default and exposes edit/revocation without doing any write",async()=>{
 const saved=dto("context_saved",grant("granted"));docs.set(saved.document_id,saved);
 render(<CanonicalContextSpace/>);
 fireEvent.click(await screen.findByRole("button",{name:"context_saved · v1"}));
 await screen.findByText("上下文版本 1");
 const fields=screen.getByLabelText("上下文授权设置") as HTMLDetailsElement;
 await waitFor(()=>expect(fields.open).toBe(false));
 const summary=screen.getByLabelText("上下文授权摘要");
 expect(summary).toHaveTextContent("本地回答");
 expect(summary).toHaveTextContent("下一步");
 expect(summary).toHaveTextContent("按需使用或撤回原授权");
 expect(screen.getByText(/^状态：/)).toHaveTextContent("已授权");
 expect(screen.getByRole("button",{name:"撤回上下文授权"})).toBeVisible();
 fireEvent.click(fields.querySelector("summary")!);
 await waitFor(()=>expect(fields.open).toBe(true));
 expect(screen.getByLabelText("授权依据")).toHaveValue("本人决定");
 expect(writes).toEqual([]);
 fireEvent.change(screen.getByLabelText("用途"),{target:{value:"另一个草稿"}});
 expect(summary).toHaveTextContent("使用范围（草稿）");
 expect(screen.getByText(/^状态：/)).toHaveTextContent("修改未生效");
 expect(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"})).toBeDisabled();
 expect(writes).toEqual([]);
});
