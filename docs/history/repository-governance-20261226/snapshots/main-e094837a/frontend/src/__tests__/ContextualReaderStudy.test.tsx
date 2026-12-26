/** Integration of the reader shell with the DeepTutor slot. Provider transport is covered separately. */
import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { webcrypto } from "node:crypto";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DocumentDto } from "../api/generated/core-contract";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";

const mocks = vi.hoisted(() => ({core: vi.fn(), mounts: vi.fn()}));
vi.mock("../api/core", () => ({coreCommand:mocks.core}));
vi.mock("../components/DeepTutorLearningPanel", () => ({
  DeepTutorLearningPanel: ({document, onDirtyChange}: {document: DocumentDto;onDirtyChange:(dirty:boolean)=>void}) => {
    const [input, setInput] = useState("");
    useEffect(() => { mocks.mounts(document.version); return () => onDirtyChange(false); }, []);
    return <section aria-label="测试学伴"><p>绑定第 {document.version} 版</p>
      <label>学习目标<input value={input} onChange={event=>{
        setInput(event.target.value);onDirtyChange(Boolean(event.target.value));
      }}/></label>
    </section>;
  },
}));

const saved: DocumentDto = {
  document_id:"doc_saved_reader_study", title:"合成阅读材料", version:1,
  source_id:null, source_revision:null, content_sha256:"a".repeat(64),
  text_projection:"持久化的第 1 版", blocks:[], revision_basis:null,
  editor_json:{type:"doc",content:[{type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text:"持久化的第 1 版"}]}]},
};

beforeEach(() => {
  vi.stubGlobal("crypto",webcrypto);
  mocks.mounts.mockClear();
  mocks.core.mockReset().mockImplementation(async (op:string) => {
    if (op === "documents_list") return {documents:[saved], next_cursor:null, snapshot_count:1};
    if(op === "sources_list") return {sources:[]};
    if(op === "document_get") return saved;
    if(op === "document_checks") return {document_id:saved.document_id, version:1, content_sha256:saved.content_sha256, historical:false, default_status:"unverified", checks:[], checks_capped:false, next_offset:null};
    if(op === "document_draft") return {...saved,version:2,content_sha256:"b".repeat(64),text_projection:"新正文"};
    throw new Error(op);
  });
});
afterEach(() => {cleanup();vi.unstubAllGlobals();});

it("only mounts the learning tool on request and preserves the draft when switching the same sidebar", async () => {
  const user=userEvent.setup();
  render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={saved.document_id}/>);
  const body=await screen.findByRole("textbox",{name:"文档草稿"});
  expect(mocks.mounts).not.toHaveBeenCalled();
  const trigger=screen.getByRole("button",{name:"围绕此材料学习与练习"});
  await user.click(trigger);
  const aside=screen.getByRole("complementary",{name:"内容详情"});
  const field=within(aside).getByRole("textbox",{name:"学习目标"});
  await user.type(field,"继续我的目标");
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  expect(aside).not.toBeVisible();
  expect(trigger).toHaveAttribute("aria-expanded","false");
  await user.click(screen.getByRole("button",{name:"属性与引用"}));
  expect(aside).toBeVisible();
  expect(screen.queryByRole("textbox",{name:"学习目标"})).not.toBeInTheDocument();
  await user.click(trigger);
  expect(screen.getByRole("textbox",{name:"学习目标"})).toBe(field);
  expect(field).toHaveValue("继续我的目标");
  expect(screen.getByRole("textbox",{name:"文档草稿"})).toBe(body);
  expect(mocks.mounts.mock.calls).toEqual([[1]]);
  expect(mocks.core.mock.calls.some(([op])=>op.startsWith("learning_")||op==="document_draft")).toBe(false);
});

it("does not silently rebind ongoing practice after the reader saves a new document version", async () => {
  const user=userEvent.setup();
  render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={saved.document_id}/>);
  const body=await screen.findByRole("textbox",{name:"文档草稿"});
  await user.click(screen.getByRole("button",{name:"围绕此材料学习与练习"}));
  const field=screen.getByRole("textbox",{name:"学习目标"});
  await user.type(field,"正在编辑目标");
  act(() => { (body as HTMLElement & {editor:Editor}).editor.commands.insertContent("内容有修订"); });
  await user.click(screen.getByRole("button",{name:"保存草稿"}));
  const action=await screen.findByRole("button",{name:"改用当前保存版"});
  expect(action).toBeDisabled();
  expect(screen.getByText("绑定第 1 版")).toBeVisible();
  await user.clear(field);
  await waitFor(()=>expect(action).toBeEnabled());
  await user.click(action);
  expect(await screen.findByText("绑定第 2 版")).toBeVisible();
  expect(mocks.mounts.mock.calls).toEqual([[1],[2]]);
});
