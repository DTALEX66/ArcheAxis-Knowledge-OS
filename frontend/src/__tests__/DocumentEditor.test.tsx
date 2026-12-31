import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Editor, JSONContent } from "@tiptap/core";
import { DocumentEditor, decodeEditorContent, encodeEditorContent } from "../components/DocumentEditor";

describe("versioned content editor", () => {
  const content = { type: "doc", content: [{ type: "paragraph", attrs: { block_id: "p1" }, content: [{ type: "text", text: "原文" }] }] };
  it("does not create a draft from a selection-only transaction that appends a trailing paragraph",async()=>{
    const save=vi.fn(async (body:JSONContent,version:number)=>({content:body,version:version+1}));
    const dirty=vi.fn(),draft=vi.fn();
    const preserved={type:"doc",content:[{type:"heading",attrs:{block_id:"h1",level:2},content:[{type:"text",text:"原始标题"}]}]};
    render(<DocumentEditor content={preserved} version={1} onSave={save} onDirtyChange={dirty} onDraftChange={draft}/>);
    const box=await screen.findByRole("textbox",{name:"文档草稿"});const editor=(box as HTMLElement&{editor:Editor}).editor;
    act(()=>{editor.commands.setTextSelection(2);});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1000));});
    expect(draft).not.toHaveBeenCalled();expect(dirty).not.toHaveBeenCalledWith(true);expect(save).not.toHaveBeenCalled();
    act(()=>editor.commands.insertContent("主动输入"));
    await waitFor(()=>expect(draft).toHaveBeenCalled());expect(dirty).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(save.mock.calls[0][0])).toContain("主动输入");expect(save.mock.calls[0][1]).toBe(1);
  });
  it.each([false,true])("preserves the live selection across an autosave receipt (normalized IDs %s)",async normalized=>{
    const text={type:"doc",content:[...content.content,{type:"paragraph",attrs:{block_id:"p2"},content:[{type:"text",text:"最后一段"}]}]};
    let release!:()=>void;
    const save=vi.fn(async(body:JSONContent,version:number)=>{
      await new Promise<void>(resolve=>{release=resolve;});
      const accepted=structuredClone(body);
      if(normalized)accepted.content![0].attrs!.block_id="core-p1";
      return {content:accepted,version:version+1};
    });
    render(<DocumentEditor content={text} version={1} onSave={save}/>);
    const field=await screen.findByRole("textbox",{name:"文档草稿"});
    const editor=(field as HTMLElement&{editor:Editor}).editor;
    act(()=>{editor.commands.setTextSelection(2);editor.commands.insertContent("标注");});
    const button=screen.getByRole("button",{name:"保存草稿"});
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy","true");
    act(()=>{editor.commands.setTextSelection({from:1,to:3});});
    await act(async()=>{release();});
    await waitFor(()=>expect(button.querySelector("[data-cue]")).toHaveAttribute("data-state","confirmed"));
    expect(editor.state.selection.from).toBe(1);
    expect(editor.state.selection.to).toBe(3);
    expect(editor.getJSON().content![0].attrs?.block_id).toBe(normalized?"core-p1":"p1");
    if(!normalized){
      act(()=>{editor.commands.undo();});
      expect(editor.getText()).toContain("原文");
      expect(editor.getText()).not.toContain("标注");
    }
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("preserves unknown nodes through the editor codec", () => {
    const original = { type: "doc", content: [{ type: "futureSpatialNode", attrs: { block_id: "future", private_property: 42 }, content: [{ type: "text", text: "未来节点正文" }] }] };
    expect(encodeEditorContent(decodeEditorContent(original))).toEqual(original);
  });
  it("gives a split paragraph a new ID and saves both paragraphs with the original identity intact", async () => {
    const save=vi.fn(async (body:JSONContent,version:number)=>({content:body,version:version+1}));
    render(<DocumentEditor content={content} version={1} onSave={save}/>);
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    const editor=(textbox as HTMLElement&{editor:Editor}).editor;
    act(()=>{editor.commands.setTextSelection(2);editor.commands.splitBlock();});
    fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));
    await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
    const paragraphs=save.mock.calls[0][0].content!;
    expect(paragraphs.map(node=>node.content?.[0]?.text)).toEqual(["原","文"]);
    expect(paragraphs[0].attrs?.block_id).toBe("p1");
    expect(paragraphs[1].attrs?.block_id).toBeTruthy();
    expect(paragraphs[1].attrs?.block_id).not.toBe("p1");
    expect(await screen.findByRole("status")).toHaveTextContent("已保存版本 2");
  });
  it("repairs IDs copied by a multi-paragraph paste without dropping the pasted text", async () => {
    const save=vi.fn(async (body:JSONContent,version:number)=>({content:body,version:version+1}));
    render(<DocumentEditor content={content} version={1} onSave={save}/>);
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    const editor=(textbox as HTMLElement&{editor:Editor}).editor;
    act(()=>editor.commands.insertContentAt({from:0,to:editor.state.doc.content.size},[
      {type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text:"第一段"}]},
      {type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text:"第二段"}]},
      {type:"paragraph",content:[{type:"text",text:"第三段"}]},
    ]));
    fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));
    await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
    const paragraphs=save.mock.calls[0][0].content!;
    expect(paragraphs.map(node=>node.content?.[0]?.text)).toEqual(["第一段","第二段","第三段"]);
    const ids=paragraphs.map(node=>node.attrs?.block_id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(3);
  });
  it("keeps an existing block ID when a copy is pasted before it and preserves unknown content", async () => {
    const unknown={type:"futureSpatialNode",attrs:{block_id:"future",private_property:42},content:[{type:"text",text:"未来节点正文"}]};
    const original={...content,content:[...content.content,unknown]};
    const save=vi.fn(async (body:JSONContent,version:number)=>({content:body,version:version+1}));
    render(<DocumentEditor content={original} version={1} onSave={save}/>);
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    const editor=(textbox as HTMLElement&{editor:Editor}).editor;
    act(()=>editor.commands.insertContentAt(0,[
      {type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text:"复制到前面"}]},
      {type:"paragraph",attrs:{block_id:"future"},content:[{type:"text",text:"不能占用未知节点身份"}]},
    ]));
    fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));
    await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
    const nodes=save.mock.calls[0][0].content!;
    expect(nodes.find(node=>node.content?.[0]?.text==="原文")?.attrs?.block_id).toBe("p1");
    expect(nodes.find(node=>node.content?.[0]?.text==="复制到前面")?.attrs?.block_id).not.toBe("p1");
    expect(nodes.find(node=>node.content?.[0]?.text==="不能占用未知节点身份")?.attrs?.block_id).not.toBe("future");
    expect(nodes.find(node=>node.type==="futureSpatialNode")).toEqual(unknown);
  });
  it("does not save during Chinese composition, then saves committed text and reports failures without clearing it", async () => {
    const save = vi.fn().mockRejectedValue(new Error("conflict"));
    render(<DocumentEditor content={content} version={1} onSave={save} />);
    const editor = await screen.findByRole("textbox", { name: "文档草稿" });
    fireEvent.compositionStart(editor);
    editor.querySelector("p")!.textContent = "中文写作";
    fireEvent.input(editor);
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.compositionEnd(editor);
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(await screen.findByRole("alert")).toHaveTextContent("草稿尚未保存");
    expect(editor).toHaveTextContent("中文写作");
  });
  it("keeps the version it was given and the dirty state when a save is refused", async () => {
    // A refused save must not move the editor's idea of the current version: the retry has to
    // present the same baseline or the Core can no longer see that it is writing over a version
    // it has already rejected. The dirty flag is the other half - clearing it would tell the
    // user the text is safe when nothing was accepted.
    const save = vi.fn().mockRejectedValue(new Error("409 version conflict"));
    const onDirtyChange = vi.fn();
    render(<DocumentEditor content={content} version={1} onSave={save} onDirtyChange={onDirtyChange} />);
    const editor = await screen.findByRole("textbox", { name: "文档草稿" });
    editor.querySelector("p")!.textContent = "未送达的修改";
    fireEvent.input(editor);
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1]).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1]).toBe(1);
    expect(editor).toHaveTextContent("未送达的修改");
    expect(onDirtyChange).not.toHaveBeenCalledWith(false);
  });
  it("keeps an acknowledged body version when working-state cleanup fails and retries only the journal", async()=>{
    const save=vi.fn().mockResolvedValue({content,version:2,workingStateConfirmed:false});
    const dirty=vi.fn();
    const retry=vi.fn().mockRejectedValueOnce(new Error("403 journal refused")).mockResolvedValueOnce(true);
    render(<DocumentEditor content={content} version={1} onSave={save} onDirtyChange={dirty} onRetryWorkingState={retry}/>);
    fireEvent.click(await screen.findByRole("button",{name:"保存草稿"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("正文已保存");
    expect(screen.getByRole("button",{name:"保存草稿"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"仅核对工作草稿保全"}));
    await waitFor(()=>expect(retry).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("alert")).toHaveTextContent("正文版本不会重复写入");
    expect(save).toHaveBeenCalledTimes(1);
    expect(dirty).not.toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button",{name:"仅核对工作草稿保全"}));
    await waitFor(()=>expect(dirty).toHaveBeenCalledWith(false));
    fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("当前已保存版本 2");
  });
});
