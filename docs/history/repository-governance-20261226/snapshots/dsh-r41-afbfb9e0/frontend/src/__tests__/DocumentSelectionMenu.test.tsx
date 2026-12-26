import {expect,it,vi} from "vitest";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import type {Editor,JSONContent} from "@tiptap/core";
import {DocumentEditor} from "../components/DocumentEditor";
const content:JSONContent={type:"doc",content:[{type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text:"原文知识"}]}]};
async function select(){
 const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
 const editor=(textbox as HTMLElement&{editor:Editor}).editor;
 act(()=>{editor.view.focus();editor.commands.setTextSelection({from:1,to:3});});
 return {editor,textbox};
}
it("selection popover reuses actual editor formatting and saved block/version identity",async()=>{
 const save=vi.fn(async(body:JSONContent,v:number)=>({content:body,version:v+1}));const dirty=vi.fn();
 render(<DocumentEditor content={content} version={1} onSave={save} onDirtyChange={dirty}/>);
 const {editor}=await select();
 const italic=await screen.findByRole("button",{name:"斜体所选文字"});
 expect(save).not.toHaveBeenCalled();expect(dirty).not.toHaveBeenCalled();
 fireEvent.mouseDown(italic);fireEvent.click(italic);
 expect(editor.state.doc.textContent).toBe("原文知识");
 expect(dirty).toHaveBeenCalledWith(true);
 fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));
 await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
 const [body,v]=save.mock.calls[0];expect(v).toBe(1);
 expect(body.content?.[0].attrs?.block_id).toBe("p1");
 expect(body.content?.[0].content?.[0]).toMatchObject({text:"原文",marks:[{type:"italic"}]});
 expect(body.content?.[0].content?.[1]).toMatchObject({text:"知识"});
});
it("selection actions hide during IME or write pause and must not format stale selection",async()=>{
 const save=vi.fn();const view=render(<DocumentEditor content={content} version={1} onSave={save}/>);
 const {editor,textbox}=await select();const button=await screen.findByRole("button",{name:"加粗所选文字"});
 const before=editor.getJSON();
 fireEvent.compositionStart(textbox);
 // A retained DOM node or queued activation cannot format during composition.
 fireEvent.click(button);expect(editor.getJSON()).toEqual(before);expect(save).not.toHaveBeenCalled();
 await waitFor(()=>expect(screen.queryByRole("button",{name:"加粗所选文字"})).not.toBeInTheDocument());
 view.rerender(<DocumentEditor content={content} version={1} onSave={save} writePaused/>);
 expect(screen.queryByRole("button",{name:"加粗所选文字"})).not.toBeInTheDocument();
 expect(editor.getJSON()).toEqual(before);
});
