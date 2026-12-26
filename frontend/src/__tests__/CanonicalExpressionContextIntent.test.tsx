import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {webcrypto} from "node:crypto";
import {CanonicalExpressionSpace} from "../spaces/CanonicalExpressionSpace";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../design-system/AaosPrimitives",async importOriginal=>({...await importOriginal<typeof import("../design-system/AaosPrimitives")>(),AaosDialog:({open,children}:any)=>open?<div role="dialog">{children}</div>:null}));
type J=Record<string,any>;
function deferred<T>(){let resolve!:(x:T)=>void,reject!:(x:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
const result=(...ids:string[])=>({items:ids.map(id=>({knowledge_id:id,head:id,status:"accepted",active:true}))});
const fixed=(id:string)=>({knowledge_id:id,version:id,status:"accepted"});
function dto(id:string,knowledge:string|null=null){
  return {document_id:id,title:id,version:1,source_id:null,source_revision:null,content_sha256:"a".repeat(64),text_projection:"A",blocks:[],
    editor_json:{type:"doc",attrs:{retained:"inert",archeaxis_expression:{schema:"archeaxis.expression/v1",nodes:[{id:"n1",type:"text",x:0,y:0,width:240,height:160,text:"A"}],edges:[],context:{knowledge_id:knowledge,course_id:null,teaching_record_id:null},capability_metadata:{qualification:"NOT_EXECUTED"}}},content:[{type:"paragraph",attrs:{block_id:"stable",preserved_body_field:"original"}}]}};
}
let docs:Map<string,J>,writes:J[];
beforeEach(()=>{
  vi.stubGlobal("crypto",webcrypto);
  docs=new Map([["doc_a",dto("doc_a")]]);writes=[];
  bridge.call.mockReset();
  bridge.call.mockImplementation(async(op:string,p:J={})=>{
    if(op==="documents_list")return {documents:[...docs.values()],snapshot_count:docs.size,next_cursor:null};
    if(op==="document_get")return structuredClone(docs.get(p.document_id));
    if(op==="document_version")return structuredClone(docs.get(p.document_id));
    if(op==="document_draft"){const old=docs.get(p.document_id)!;expect(p.body.expected_version).toBe(old.version);writes.push(structuredClone(p));const next={...old,version:old.version+1,editor_json:structuredClone(p.body.editor_json)};docs.set(p.document_id,next);return structuredClone(next);}
    if(op==="search")return result("A","B");
    if(op==="knowledge_get")return fixed(p.id);
    throw Error(op);
  });
});
afterEach(()=>vi.unstubAllGlobals());
async function openBoard(){
  render(<CanonicalExpressionSpace/>);
  fireEvent.click(await screen.findByRole("button",{name:"doc_a · v1"}));
  await screen.findByLabelText("节点文字 1");
  fireEvent.click(screen.getByText("上下文与来源"));
}
function submit(q:string){fireEvent.change(screen.getByLabelText("知识搜索"),{target:{value:q}});fireEvent.click(screen.getByRole("button",{name:"查找实际知识"}));}
function select(id:string){fireEvent.change(screen.getByLabelText("知识版本"),{target:{value:id}});}
async function both(){submit("fixture");await screen.findByText("B · 已接受");}
it.each(["success","rejection"] as const)("keeps newer query results and never displays an older %s after B",async ending=>{
  const A=deferred<J>(),B=deferred<J>(),fallback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op:string,p:J)=>op==="search"?(p.q==="alpha"?A.promise:B.promise):fallback(op,p));
  await openBoard();submit("alpha");submit("beta");
  expect(bridge.call.mock.calls.filter(([op])=>op==="search").map(([,p])=>p.q)).toEqual(["alpha","beta"]);
  await act(async()=>{B.resolve(result("B"));});await screen.findByText("B · 已接受");
  await act(async()=>{ending==="success"?A.resolve(result("A")):A.reject(Error("old search"));});
  expect(screen.getByText("B · 已接受")).toBeVisible();expect(screen.queryByText("A · 已接受")).toBeNull();
  expect(screen.queryByText("知识搜索失败。")).toBeNull();expect(writes).toHaveLength(0);
});
it("clears older results when the user changes the query before submitting a new one",async()=>{
  const A=deferred<J>(),fallback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op:string,p:J)=>op==="search"?A.promise:fallback(op,p));
  await openBoard();submit("alpha");fireEvent.change(screen.getByLabelText("知识搜索"),{target:{value:"beta"}});
  await act(async()=>{A.resolve(result("A"));});
  expect(screen.queryByText("A · 已接受")).toBeNull();
  expect(screen.getByLabelText("知识搜索")).toHaveValue("beta");expect(writes).toHaveLength(0);
});
it.each(["A-first","B-first"] as const)("binds only latest fixed B with deferred results in %s order, then saves that exact object",async order=>{
  const A=deferred<J>(),B=deferred<J>(),fallback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op:string,p:J)=>op==="knowledge_get"?(p.id==="A"?A.promise:B.promise):fallback(op,p));
  await openBoard();await both();
  fireEvent.change(screen.getByLabelText("节点文字 1"),{target:{value:"保留当前编辑"}});
  select("A");select("B");
  expect(bridge.call.mock.calls.filter(([op])=>op==="knowledge_get").map(([,p])=>p.id)).toEqual(["A","B"]);
  expect(screen.getByRole("button",{name:"保存表达草稿"})).toBeDisabled();
  if(order==="A-first"){await act(async()=>A.resolve(fixed("A")));expect(screen.getByLabelText("知识版本")).toHaveValue("");await act(async()=>B.resolve(fixed("B")));}
  else{await act(async()=>B.resolve(fixed("B")));await act(async()=>A.resolve(fixed("A")));}
  await waitFor(()=>expect(screen.getByLabelText("知识版本")).toHaveValue("B"));
  expect(screen.getByLabelText("节点文字 1")).toHaveValue("保留当前编辑");
  expect(writes).toHaveLength(0);
  bridge.call.mockImplementation((op:string,p:J)=>op==="knowledge_get"?Promise.resolve(fixed(p.id)):fallback(op,p));
  fireEvent.click(screen.getByRole("button",{name:"保存表达草稿"}));
  await screen.findByText("表达草稿已保存并读回核对。");
  expect(writes).toHaveLength(1);expect(writes[0].document_id).toBe("doc_a");
  expect(writes[0].body.editor_json.attrs.archeaxis_expression.context.knowledge_id).toBe("B");
  expect(writes[0].body.editor_json.attrs.archeaxis_expression.nodes[0].text).toBe("保留当前编辑");
  expect(writes[0].body.editor_json.attrs.archeaxis_expression.capability_metadata.qualification).toBe("NOT_EXECUTED");
});
it("wrong latest B never replaces prior fixed K0 or allows older A to win",async()=>{
  docs.set("doc_a",dto("doc_a","K0"));
  const A=deferred<J>(),B=deferred<J>(),fallback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op:string,p:J)=>op==="knowledge_get"?(p.id==="A"?A.promise:B.promise):fallback(op,p));
  await openBoard();await both();expect(screen.getByLabelText("知识版本")).toHaveValue("K0");
  select("A");select("B");await act(async()=>B.resolve(fixed("not-B")));
  expect(await screen.findByRole("alert")).toHaveTextContent("上下文不匹配或读取失败");
  await act(async()=>A.resolve(fixed("A")));
  expect(screen.getByLabelText("知识版本")).toHaveValue("K0");
  expect(writes).toHaveLength(0);
});
it("cancels a pending selection explicitly without reading or changing a new binding",async()=>{
  const A=deferred<J>(),fallback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op:string,p:J)=>op==="knowledge_get"?A.promise:fallback(op,p));
  await openBoard();await both();select("A");
  fireEvent.click(screen.getByRole("button",{name:"取消本次上下文核对"}));
  await act(async()=>A.resolve(fixed("A")));
  expect(screen.getByLabelText("知识版本")).toHaveValue("");
  expect(screen.getByText("已取消上下文选择；原绑定保留。")).toBeVisible();expect(writes).toHaveLength(0);
});

it("keeps the latest explicit course/teaching catalog read when two replies overlap",async()=>{
  const c1=deferred<J>(),c2=deferred<J>(),t1=deferred<J>(),t2=deferred<J>(),fallback=bridge.call.getMockImplementation()!;
  const courses=[c1,c2],teachings=[t1,t2];
  bridge.call.mockImplementation((op:string,p:J)=>op==="course_list"?courses.shift()!.promise:op==="teaching_list"?teachings.shift()!.promise:fallback(op,p));
  await openBoard();
  const load=screen.getByRole("button",{name:"读取实际课程与方案"});fireEvent.click(load);fireEvent.click(load);
  await act(async()=>{c2.resolve({items:[{manifest_id:"B",title:"课程 B",stale:false}]});t2.resolve({items:[],next_cursor:null});});
  expect(await screen.findByText("课程 B")).toBeVisible();
  await act(async()=>{c1.resolve({items:[{manifest_id:"A",title:"课程 A",stale:false}]});t1.resolve({items:[],next_cursor:null});});
  expect(screen.getByText("课程 B")).toBeVisible();expect(screen.queryByText("课程 A")).toBeNull();expect(writes).toHaveLength(0);
});
