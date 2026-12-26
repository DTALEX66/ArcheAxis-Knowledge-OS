import {beforeEach, expect, it, vi} from "vitest";
import {act, render, screen, fireEvent, waitFor} from "@testing-library/react";
import {CanonicalExpressionSpace} from "../spaces/CanonicalExpressionSpace";
import {CanonicalResearchSpace} from "../spaces/CanonicalResearchSpace";
import {DocumentBusinessProvider, DocumentBusinessSessions} from "../workspace/documentSessions";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const doc={document_id:"shared_doc",title:"shared_doc",version:1,source_id:null,source_revision:null,content_sha256:"a".repeat(64),text_projection:"original",blocks:[],editor_json:{type:"doc",attrs:{archeaxis_expression:{schema:"archeaxis.expression/v1",nodes:[],edges:[]},archeaxis_research:{schema:"archeaxis.research/v1",question:"original",materials:[],hypotheses:[],methods:[],experiments:[],counterevidence:[],conclusions:[],unresolved:[]}},content:[]}};
beforeEach(()=>{bridge.call.mockReset();bridge.call.mockImplementation(async(op:string)=>{if(op==="documents_list")return {documents:[doc],next_cursor:null,snapshot_count:1};if(op==="document_get")return structuredClone(doc);if(op==="sources_list")return {sources:[]};throw new Error(op);});});
it("actual Canvas consumer refuses edits and writes while reader holds the shared object lease",async()=>{const sessions=new DocumentBusinessSessions("workspace","epoch");sessions.acquire("shared_doc","reader");render(<DocumentBusinessProvider sessions={sessions} viewId="canvas"><CanonicalExpressionSpace/></DocumentBusinessProvider>);fireEvent.click(await screen.findByRole("button",{name:"shared_doc · v1"}));await screen.findByText("此文档已有写入视图；画布只读，草稿保留。");expect(screen.getByRole("button",{name:"保存表达草稿"})).toBeDisabled();expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);});
it("reveals the retained writer without taking over its draft or saving the research record",async()=>{
 const sessions=new DocumentBusinessSessions("workspace","epoch");
 sessions.acquire("shared_doc","reader");
 const reveal=vi.fn();
 render(<DocumentBusinessProvider sessions={sessions} viewId="research" revealOwner={reveal}>
  <CanonicalResearchSpace/>
 </DocumentBusinessProvider>);
 fireEvent.click(await screen.findByRole("button",{name:"shared_doc · 版本 1"}));
 fireEvent.click(await screen.findByRole("button",{name:"打开文档写入视图"}));
 expect(reveal).toHaveBeenCalledTimes(1);
 expect(reveal).toHaveBeenCalledWith("reader");
 expect(screen.getByLabelText("研究问题")).toBeDisabled();
 expect(screen.getByRole("button",{name:"保存研究草稿"})).toBeDisabled();
 expect(sessions.session("shared_doc").owner).toBe("reader");
 act(()=>sessions.release("shared_doc","reader"));
 await waitFor(()=>expect(screen.getByLabelText("研究问题")).toBeEnabled());
 expect(sessions.session("shared_doc").owner).toBe("research");
 expect(screen.queryByRole("button",{name:"打开文档写入视图"})).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);
});
it("actual Research consumer refuses editing the same document held by another view",async()=>{const sessions=new DocumentBusinessSessions("workspace","epoch");sessions.acquire("shared_doc","reader");render(<DocumentBusinessProvider sessions={sessions} viewId="research"><CanonicalResearchSpace/></DocumentBusinessProvider>);fireEvent.click(await screen.findByRole("button",{name:"shared_doc · 版本 1"}));await waitFor(()=>expect(screen.getByLabelText("研究问题")).toHaveValue("original"));expect(screen.getByLabelText("研究问题")).toBeDisabled();fireEvent.change(screen.getByLabelText("研究问题"),{target:{value:"forbidden"}});expect(screen.getByLabelText("研究问题")).toHaveValue("original");expect(screen.getByRole("button",{name:"保存研究草稿"})).toBeDisabled();expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);});
