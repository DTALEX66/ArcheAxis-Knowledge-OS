import {beforeEach,describe,expect,it,vi} from "vitest";
import {act,render,screen,waitFor,fireEvent} from "@testing-library/react";
import {CanonicalLibrarySpace} from "../spaces/CanonicalLibrarySpace";
import {CanonicalRelationSpace} from "../spaces/CanonicalRelationSpace";
import {DocumentBusinessProvider,DocumentBusinessSessions} from "../workspace/documentSessions";
const bridge=vi.hoisted(()=>({call:vi.fn(),saves:0}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/CheckPanel",()=>({CheckPanel:()=>null}));
vi.mock("../components/DocumentEditor",()=>({DocumentEditor:({content,version,onDirtyChange,onSave}:{content:unknown;version:number;onDirtyChange:(dirty:boolean)=>void;onSave:(content:any,version:number)=>Promise<unknown>})=><div aria-label="实际写入消费者"><button onClick={()=>onDirtyChange(true)}>标记阅读草稿</button><button onClick={()=>void onSave(content,version)}>保存测试文档</button></div>}));
const doc=(id:string)=>({document_id:id,source_id:null,source_revision:null,title:id,version:1,editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:id}]}]},text_projection:id,content_sha256:"b".repeat(64),blocks:[]});
beforeEach(()=>{bridge.call.mockReset();bridge.saves=0;bridge.call.mockImplementation(async(operation:string,payload:Record<string,any>={})=>{if(operation==="sources_list")return {sources:[]};if(operation==="documents_list")return {documents:[doc("doc-a"),doc("doc-b")],next_cursor:null};if(operation==="document_get")return doc(payload.document_id);if(operation==="document_draft"){bridge.saves++;return {...doc(payload.document_id),version:payload.body.expected_version+1,editor_json:payload.body.editor_json};}throw new Error(operation);});});
describe("integrated library lease consumers with synthetic Core receipts",()=>{
 it("does not release a closed editor with an unsaved local draft",async()=>{
  const sessions=new DocumentBusinessSessions("workspace","initial");
  const tree=(closed:boolean)=><DocumentBusinessProvider sessions={sessions} viewId="reader" closed={closed}>
   <CanonicalLibrarySpace purpose="reader" initialDocumentId="doc-a"/>
  </DocumentBusinessProvider>;
  const view=render(tree(false));
  const editor=await screen.findByLabelText("实际写入消费者");
  fireEvent.click(screen.getByRole("button",{name:"标记阅读草稿"}));
  view.rerender(tree(true));
  expect(sessions.acquire("doc-a","research")).toBe(false);
  expect(sessions.session("doc-a").owner).toBe("reader");
  view.rerender(tree(false));
  expect(screen.getByLabelText("实际写入消费者")).toBe(editor);
  expect(bridge.saves).toBe(0);
 });
 it("does not hand off during a write, then parked readers cannot claim a free lease",async()=>{
  const sessions=new DocumentBusinessSessions("workspace","initial");
  const tree=(closed:boolean)=><DocumentBusinessProvider sessions={sessions} viewId="reader" closed={closed}>
   <CanonicalLibrarySpace purpose="reader" initialDocumentId="doc-a"/>
  </DocumentBusinessProvider>;
  const view=render(tree(false));
  await screen.findByLabelText("实际写入消费者");
  let finish!:()=>void;
  let work!:Promise<void>;
  act(()=>{work=sessions.write("doc-a","reader",()=>new Promise<void>(done=>{finish=done;}));});
  view.rerender(tree(true));
  expect(sessions.session("doc-a").inFlight).toBe(true);
  expect(sessions.acquire("doc-a","research")).toBe(false);
  await act(async()=>{finish();await work;});
  await waitFor(()=>expect(sessions.session("doc-a").owner).toBeNull());
  act(()=>{expect(sessions.acquire("doc-a","research")).toBe(true);});
  act(()=>sessions.release("doc-a","research"));
  expect(sessions.session("doc-a").owner).toBeNull();
  view.rerender(tree(false));
  await waitFor(()=>expect(sessions.session("doc-a").owner).toBe("reader"));
  expect(bridge.saves).toBe(0);
 });
 it("mounts only one editor for duplicate object views and independently writes another object",async()=>{const sessions=new DocumentBusinessSessions("workspace","initial");render(<><DocumentBusinessProvider sessions={sessions} viewId="primary"><CanonicalLibrarySpace purpose="reader" initialDocumentId="doc-a"/></DocumentBusinessProvider><DocumentBusinessProvider sessions={sessions} viewId="parallel-a"><CanonicalLibrarySpace purpose="reader" initialDocumentId="doc-a"/></DocumentBusinessProvider><DocumentBusinessProvider sessions={sessions} viewId="parallel-b"><CanonicalLibrarySpace purpose="reader" initialDocumentId="doc-b"/></DocumentBusinessProvider></>);await waitFor(()=>expect(screen.getAllByLabelText("实际写入消费者")).toHaveLength(2));expect(screen.getByLabelText("共享文档只读视图")).toHaveAttribute("data-business-session-key","workspace:initial:document:doc-a");for(const button of screen.getAllByRole("button",{name:"保存测试文档"}))fireEvent.click(button);await waitFor(()=>expect(bridge.saves).toBe(2));expect(bridge.call.mock.calls.filter(([operation])=>operation==="document_draft").map(([,payload])=>payload.document_id).sort()).toEqual(["doc-a","doc-b"]);});
 it("applies the same object lease to an actual relation/collection write consumer",async()=>{const sessions=new DocumentBusinessSessions("workspace","initial");sessions.acquire("doc-a","reader-owner");render(<DocumentBusinessProvider sessions={sessions} viewId="relations"><CanonicalRelationSpace/></DocumentBusinessProvider>);fireEvent.click(await screen.findByRole("button",{name:"doc-a · v1"}));await waitFor(()=>expect(screen.getByRole("group",{name:"关系编辑"})).toBeDisabled());expect(screen.getByText(/此文档正在其他视图编辑；当前只读/)).toBeInTheDocument();expect(bridge.saves).toBe(0);});
});
