import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GuidePractice } from "../components/GuidePractice";
import { observeGuideReceipts } from "../presentation/guideReceipts";
import type { PracticeStep } from "../presentation/guideProgress";

// These DOM tests use the production editor. The spotlight has its own
// tests and requires a real viewport for positioning.
vi.mock("../presentation/firstUseTour",()=>({beginFirstUseTour:()=>()=>{}}));

const key="archeaxis.first-use-guide.practice.v1";
const note="路面反光使边界更清晰。";
const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
const report=vi.fn();
const progress=vi.fn();
function mount(start:PracticeStep="new"){
  return render(<GuidePractice active visit={{start,onProgress:progress}} exit={vi.fn()} openImport={vi.fn()}/>);
}
async function edit(){
  const draft=await screen.findByRole("textbox",{name:"文档草稿"});
  const editor=(draft as HTMLElement&{editor:Editor}).editor;
  act(()=>{editor.commands.setTextSelection(editor.state.doc.content.size-1);editor.commands.insertContent(note);});
  await waitFor(()=>expect(draft).toHaveTextContent(note));
  return draft;
}
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();vi.clearAllMocks();});

describe("isolated example, real editor in a simulated DOM",()=>{
  it("never autosaves or emits a business receipt, and reads the stored copy on a fresh visit",async()=>{
    localStorage.setItem("personal-record","keep");
    const dirty=vi.fn();
    const track=(event:Event)=>dirty((event as CustomEvent).detail.dirty);
    window.addEventListener("archeaxis-draft-dirty",track);
    const unsubscribe=observeGuideReceipts(report);
    try {
      const view=mount();
      click("新建演示笔记");click("打开演示资料");click("原件");
      await edit();
      await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1100));});
      expect(dirty).toHaveBeenLastCalledWith(true);
      expect(localStorage.getItem(key)).toBeNull();
      expect(screen.getByLabelText("并排原件正文")).not.toHaveTextContent(note);
      click("保存草稿");
      await screen.findByRole("button",{name:"查看保存版"});
      expect(dirty).toHaveBeenLastCalledWith(false);
      expect(progress).toHaveBeenLastCalledWith("verify");
      expect(localStorage.getItem(key)).toContain(note);
      expect(localStorage.getItem("personal-record")).toBe("keep");
      view.unmount();
      mount("verify");
      click("查看保存版");
      await screen.findByText(new RegExp(note));
      expect(progress).toHaveBeenLastCalledWith("result");
      expect(report).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("archeaxis-draft-dirty",track);
      unsubscribe();
    }
  });
  it("retains unsaved text on storage denial, then retries only when requested",async()=>{
    mount("edit");
    const draft=await edit();
    const write=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("synthetic quota","QuotaExceededError");});
    click("保存草稿");
    await screen.findByText(/未能核对演示存储/);
    expect(draft).toHaveTextContent(note);
    expect(localStorage.getItem(key)).toBeNull();
    expect(screen.queryByRole("button",{name:"查看保存版"})).toBeNull();
    write.mockRestore();
    click("保存草稿");
    await screen.findByRole("button",{name:"查看保存版"});
    expect(localStorage.getItem(key)).toContain(note);
  });
  it("does not overwrite a different window's save or infer success from a malformed copy",async()=>{
    mount("edit");
    const draft=await edit();
    const other=JSON.stringify({version:3,content:{type:"doc",content:[null]}});
    localStorage.setItem(key,other);
    click("保存草稿");
    await screen.findByText(/未能核对演示存储/);
    expect(draft).toHaveTextContent(note);
    expect(localStorage.getItem(key)).toBe(other);
    cleanup();mount("result");
    expect(screen.getByText(/没有找到上次的演示保存版/)).toBeVisible();
    expect(screen.getByRole("button",{name:"新建演示笔记"})).toBeVisible();
    expect(progress).toHaveBeenLastCalledWith("new");
  });
});
