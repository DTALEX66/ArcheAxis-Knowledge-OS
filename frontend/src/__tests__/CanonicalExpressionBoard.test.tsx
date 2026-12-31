import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CanonicalExpressionBoard, layoutExpressionEdgeLabels, stepExpressionScale } from "../components/CanonicalExpressionBoard";
import { parseExpressionDocument, type ExpressionDocument, type ExpressionMedia } from "../presentation/expression";
const initial: ExpressionDocument = { schema: "archeaxis.expression/v1", nodes: [{ id: "one", type: "text", x: -80, y: -50, width: 240, height: 180, text: "起点\n中文" }, { id: "two", type: "text", x: 120, y: 100, width: 240, height: 180, text: "终点" }], edges: [{ id: "edge", fromNode: "one", toNode: "two", label: "引用关系" }], context: { knowledge_id: "actual-kid" }, capability_metadata: { future: { owner: "未知载荷", supported: false } } };
const media: ExpressionMedia = { source_id: "s_real-source", sha256: "a".repeat(64), media_type: "image/png" };
function Harness({ value = initial, onChange = vi.fn(), ...props }: Partial<React.ComponentProps<typeof CanonicalExpressionBoard>>) {
 const [state,setState]=useState(value);return <CanonicalExpressionBoard {...props} value={state} onChange={next=>{setState(next);onChange(next);}} />;
}
afterEach(()=>vi.restoreAllMocks());
describe("CanonicalExpressionBoard",()=>{
 it("emits changes through the owner and leaves incoming value untouched",()=>{
  const change=vi.fn();render(<CanonicalExpressionBoard value={initial} onChange={change}/>);
  fireEvent.change(screen.getByLabelText("节点文字 1"),{target:{value:"只改此节点"}});
  const next=change.mock.calls[0][0];expect(next.nodes[0].text).toBe("只改此节点");expect(initial.nodes[0].text).toBe("起点\n中文");expect(next.context).toEqual(initial.context);expect(next.capability_metadata).toEqual(initial.capability_metadata);expect(next.edges).toEqual(initial.edges);expect(screen.getByLabelText("节点文字 1")).toHaveValue(initial.nodes[0].text);
 });
 it("preserves full Chinese IME input and multiline Enter without committing or moving",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);const area=screen.getByLabelText("节点文字 1");
  fireEvent.compositionStart(area);fireEvent.change(area,{target:{value:"中文输入过程\n第二行"}});fireEvent.keyDown(area,{key:"Enter",isComposing:true});fireEvent.keyDown(area,{key:"ArrowLeft"});fireEvent.compositionEnd(area);fireEvent.change(area,{target:{value:"中文输入完成\n第二行\n"}});
  expect(area).toHaveValue("中文输入完成\n第二行\n");const last=change.mock.calls.at(-1)![0];expect(last.nodes[0].text).toBe("中文输入完成\n第二行\n");expect(last.nodes[0].x).toBe(-80);
 });
 it("adds a UUID text node without any dialog",()=>{
  const uuid=vi.spyOn(crypto,"randomUUID").mockReturnValue("12345678-1234-1234-1234-123456789012");const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.click(screen.getByRole("button",{name:"添加文本节点"}));expect(uuid).toHaveBeenCalledOnce();expect(screen.queryByRole("dialog")).not.toBeInTheDocument();expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();expect(change.mock.calls[0][0].nodes.at(-1)).toMatchObject({id:"12345678-1234-1234-1234-123456789012",type:"text",text:""});
 });
 it("keyboard movement retains negative coordinates and does not eat text editing keys",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);const node=screen.getByRole("article",{name:"节点 1"});fireEvent.keyDown(node,{key:"ArrowLeft"});fireEvent.keyDown(node,{key:"ArrowUp",shiftKey:true});expect(change.mock.calls.at(-1)![0].nodes[0]).toMatchObject({x:-81,y:-60});
  fireEvent.keyDown(screen.getByLabelText("节点文字 1"),{key:"ArrowRight"});expect(change).toHaveBeenCalledTimes(2);
 });
 it("edits negative positions and dimensions without normalizing context",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});
  fireEvent.change(screen.getByLabelText("X 坐标"),{target:{value:"-123.5"}});fireEvent.blur(screen.getByLabelText("X 坐标"));fireEvent.change(screen.getByLabelText("宽度"),{target:{value:"1"}});fireEvent.blur(screen.getByLabelText("宽度"));expect(change.mock.calls.at(-1)![0].nodes[0]).toMatchObject({x:-123.5,width:1});expect(change.mock.calls.at(-1)![0].context).toEqual(initial.context);
 });
 it("rejects oversized coordinates/dimensions without silently clamping",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});fireEvent.change(screen.getByLabelText("X 坐标"),{target:{value:"100001"}});fireEvent.blur(screen.getByLabelText("X 坐标"));expect(screen.getByRole("alert")).toHaveTextContent("坐标");fireEvent.change(screen.getByLabelText("高度"),{target:{value:"0"}});fireEvent.blur(screen.getByLabelText("高度"));expect(screen.getByRole("alert")).toHaveTextContent("尺寸");expect(change).not.toHaveBeenCalled();
 });
 it("rejects UTF8 byte overflow without truncation",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.change(screen.getByLabelText("节点文字 1"),{target:{value:"中".repeat(5462)}});expect(change).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("未截断");
 });
 it("adds, edits and removes a UUID edge through real endpoint selections",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.change(screen.getByLabelText("连线起点"),{target:{value:"two"}});fireEvent.change(screen.getByLabelText("连线终点"),{target:{value:"one"}});fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"反向\n关系"}});fireEvent.click(screen.getByRole("button",{name:"添加连线"}));expect(change.mock.calls.at(-1)![0].edges[1]).toMatchObject({fromNode:"two",toNode:"one",label:"反向\n关系"});
  fireEvent.change(screen.getByLabelText("连线文字 2"),{target:{value:"新关系"}});expect(change.mock.calls.at(-1)![0].edges[1].label).toBe("新关系");fireEvent.click(screen.getByLabelText("删除连线 2"));expect(change.mock.calls.at(-1)![0].edges).toEqual(initial.edges);
 });
 it("keeps the draft label editable but only offers endpoints after the first node",()=>{
  const change=vi.fn();
  render(<Harness value={{...initial,nodes:[],edges:[]}} onChange={change}/>);
  const controls=[screen.getByLabelText("当前节点"),screen.getByLabelText("连线起点"),screen.getByLabelText("连线终点"),screen.getByRole("button",{name:"添加连线"})];
  for(const control of controls) expect(control).toBeDisabled();
  expect(screen.getByText("先添加节点，再选择连线起点和终点。")).toBeVisible();
  fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"引用原文"}});
  expect(screen.getByRole("button",{name:"取消未提交连线"})).toBeEnabled();
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"添加文本节点"}));
  expect(change).toHaveBeenCalledOnce();
  for(const control of controls) expect(control).toBeEnabled();
  expect(screen.getByLabelText("新连线文字")).toHaveValue("引用原文");
  expect(screen.queryByText("先添加节点，再选择连线起点和终点。")).toBeNull();
 });
 it("rejects a missing endpoint instead of inventing a node",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.click(screen.getByRole("button",{name:"添加连线"}));expect(change).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("真实起点");
 });
 it("removes all incident edges together with a node",()=>{
  const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.click(screen.getByLabelText("删除节点 1"));expect(change.mock.calls[0][0].nodes.map((n:{id:string})=>n.id)).toEqual(["two"]);expect(change.mock.calls[0][0].edges).toEqual([]);
 });
 it("adds only validated actual media metadata and invokes host renderer",async()=>{
  const change=vi.fn();const renderer=vi.fn((m:ExpressionMedia)=><img src="blob:verified-core-fixture" alt={`来源 ${m.source_id}`}/>);render(<Harness onChange={change} onAddMedia={async()=>media} renderMedia={renderer}/>);fireEvent.click(screen.getByRole("button",{name:"添加媒体节点"}));await waitFor(()=>expect(screen.getByRole("img")).toHaveAttribute("src","blob:verified-core-fixture"));expect(change.mock.calls[0][0].nodes.at(-1)).toMatchObject({type:"media",media});expect(renderer).toHaveBeenCalledWith(media,expect.objectContaining({type:"media"}));
 });
 it("does not render active SVG/HTML or add unverified media",async()=>{
  const change=vi.fn();const renderer=vi.fn();render(<Harness onChange={change} onAddMedia={async()=>({...media,media_type:"image/svg+xml"} as unknown as ExpressionMedia)} renderMedia={renderer}/>);fireEvent.click(screen.getByRole("button",{name:"添加媒体节点"}));await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("无效"));expect(change).not.toHaveBeenCalled();expect(renderer).not.toHaveBeenCalled();
 });
 it("reports media read failure without inventing preview content",async()=>{
  const change=vi.fn();render(<Harness onChange={change} onAddMedia={async()=>{throw new Error("fixture failure");}}/>);fireEvent.click(screen.getByRole("button",{name:"添加媒体节点"}));await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("读取失败"));expect(change).not.toHaveBeenCalled();
 });
 it("does not let a late media request overwrite a changed controlled canvas",async()=>{
  let resolve!:(value:ExpressionMedia)=>void;const request=new Promise<ExpressionMedia>(r=>{resolve=r;});const change=vi.fn();const {rerender}=render(<CanonicalExpressionBoard value={initial} onChange={change} onAddMedia={()=>request}/>);fireEvent.click(screen.getByRole("button",{name:"添加媒体节点"}));rerender(<CanonicalExpressionBoard value={{...initial,nodes:[]}} onChange={change} onAddMedia={()=>request}/>);await act(async()=>{resolve(media);await request;});expect(change).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("画布已变更");
 });
 it("read-only does not emit text, geometry, deletion or creation writes",()=>{
  const change=vi.fn();render(<Harness readOnly onChange={change}/>);expect(screen.getByRole("button",{name:"添加文本节点"})).toBeDisabled();expect(screen.getByLabelText("节点文字 1")).toHaveAttribute("readonly");fireEvent.keyDown(screen.getByRole("article",{name:"节点 1"}),{key:"ArrowLeft"});fireEvent.click(screen.getByLabelText("删除节点 1"));expect(change).not.toHaveBeenCalled();
 });
});

describe("expression strict read contract",()=>{
 it("returns original complete payload without stripping inert capability metadata",()=>{expect(parseExpressionDocument(initial)).toBe(initial);expect(parseExpressionDocument({...initial,context:null,capability_metadata:null})).not.toBeNull();});
 it("rejects unknown fields at every executable/document envelope boundary",()=>{
  for (const patch of [{...initial,future:true},{...initial,nodes:[{...initial.nodes[0],future:true}]},{...initial,edges:[{...initial.edges[0],future:true}]},{...initial,context:{future:"unknown"}},{...initial,nodes:[{...initial.nodes[0],type:"media",media:{...media,future:true}}]}])expect(parseExpressionDocument(patch)).toBeNull();
 });
 it("rejects duplicate identifiers, dangling edges, nonfinite geometry, forbidden media and overbudget inert metadata",()=>{
  for(const bad of [{...initial,nodes:[initial.nodes[0],initial.nodes[0]]},{...initial,edges:[{...initial.edges[0],toNode:"missing"}]},{...initial,nodes:[{...initial.nodes[0],x:Infinity}]},{...initial,nodes:[{...initial.nodes[0],media}]},{...initial,nodes:[{...initial.nodes[0],type:"media",media:{...media,media_type:"text/html"}}]},{...initial,capability_metadata:{key:"中".repeat(2000)}}])expect(parseExpressionDocument(bad)).toBeNull();
 });
});

it("pointer drag retains negative stored coordinates independently of render origin",()=>{
 const change=vi.fn();render(<Harness onChange={change}/>);const handle=screen.getByLabelText("拖动节点 1");
 const capture=vi.fn();Object.defineProperty(handle,"setPointerCapture",{value:capture});
 fireEvent(handle,new MouseEvent("pointerdown",{bubbles:true,button:0,clientX:100,clientY:100}));
 fireEvent(handle,new MouseEvent("pointermove",{bubbles:true,clientX:80,clientY:70}));
 fireEvent(handle,new MouseEvent("pointerup",{bubbles:true}));expect(change.mock.calls.at(-1)![0].nodes[0]).toMatchObject({x:-100,y:-80});expect(capture).toHaveBeenCalled();
});

function syntheticPointer(handle: HTMLElement, type: string, id: number, x=100, y=100, primary=true) {
 const e = new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y});
 Object.defineProperties(e,{pointerId:{value:id},isPrimary:{value:primary}});
 fireEvent(handle,e);
}
function captureFixture(handle: HTMLElement) {
 const capture=vi.fn(), release=vi.fn();
 Object.defineProperties(handle,{setPointerCapture:{value:capture},hasPointerCapture:{value:()=>true},releasePointerCapture:{value:release}});
 return {capture,release};
}
it("renders only a local drag preview and publishes the exact final release once for its owning pointer",()=>{
 const change=vi.fn(), pending=vi.fn();render(<Harness onChange={change} onPendingEditChange={pending}/>);
 const handle=screen.getByLabelText("拖动节点 2"), node=screen.getByRole("article",{name:"节点 2"});
 const {capture,release}=captureFixture(handle);const left=node.style.left;
 syntheticPointer(handle,"pointerdown",7);expect(pending.mock.calls.at(-1)?.[0]).toBe(true);
 syntheticPointer(handle,"pointermove",7,110,120);
 syntheticPointer(handle,"pointermove",7,125,130);
 expect(node).toHaveAttribute("data-drag-preview","true");expect(node.style.left).not.toBe(left);
 expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(true);
 syntheticPointer(handle,"pointerup",8,500,500);expect(change).not.toHaveBeenCalled();
 syntheticPointer(handle,"pointermove",8,500,500);expect(node).toHaveAttribute("data-drag-preview","true");
 syntheticPointer(handle,"pointerup",7,128,132);
 expect(change).toHaveBeenCalledTimes(1);
 expect(change.mock.calls[0][0].nodes[1]).toMatchObject({x:148,y:132});
 expect(change.mock.calls[0][0].nodes[0]).toEqual(initial.nodes[0]);
 expect(change.mock.calls[0][0].edges).toEqual(initial.edges);
 expect(change.mock.calls[0][0].capability_metadata).toEqual(initial.capability_metadata);
 expect(pending.mock.calls.at(-1)?.[0]).toBe(false);expect(capture).toHaveBeenCalledWith(7);expect(release).toHaveBeenCalledWith(7);
 syntheticPointer(handle,"lostpointercapture",7);expect(change).toHaveBeenCalledTimes(1);
});
it.each(["pointercancel","lostpointercapture","Escape"] as const)("cancels %s with no owner change and the prior position",kind=>{
 const change=vi.fn(),pending=vi.fn();render(<Harness onChange={change} onPendingEditChange={pending}/>);
 const handle=screen.getByLabelText("拖动节点 2"),node=screen.getByRole("article",{name:"节点 2"});captureFixture(handle);
 const left=node.style.left,top=node.style.top;
 syntheticPointer(handle,"pointerdown",3);syntheticPointer(handle,"pointermove",3,160,140);
 expect(node).toHaveAttribute("data-drag-preview","true");
 if(kind==="Escape")fireEvent.keyDown(handle,{key:"Escape"});else syntheticPointer(handle,kind,3);
 expect(node.style.left).toBe(left);expect(node.style.top).toBe(top);expect(node).not.toHaveAttribute("data-drag-preview");
 expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
 syntheticPointer(handle,"pointerup",3,160,140);expect(change).not.toHaveBeenCalled();
});
it("does not publish on a read-only or changed-document transition, non-primary pointer or invalid final position",()=>{
 const change=vi.fn(),pending=vi.fn(); const view=render(<CanonicalExpressionBoard value={initial} onChange={change} onPendingEditChange={pending} documentKey="A"/>);
 let handle=screen.getByLabelText("拖动节点 2");captureFixture(handle);
 syntheticPointer(handle,"pointerdown",2,100,100,false);syntheticPointer(handle,"pointermove",2,120,120);syntheticPointer(handle,"pointerup",2,120,120);
 expect(change).not.toHaveBeenCalled();
 syntheticPointer(handle,"pointerdown",3);syntheticPointer(handle,"pointermove",3,120,120);
 syntheticPointer(handle,"pointerup",3,200000,120);expect(change).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("移动超出坐标边界");
 syntheticPointer(handle,"pointerdown",4);syntheticPointer(handle,"pointermove",4,120,120);
 view.rerender(<CanonicalExpressionBoard value={initial} onChange={change} onPendingEditChange={pending} documentKey="A" readOnly/>);
 syntheticPointer(handle,"pointerup",4,120,120);expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
 view.rerender(<CanonicalExpressionBoard value={initial} onChange={change} onPendingEditChange={pending} documentKey="B"/>);
 handle=screen.getByLabelText("拖动节点 2");
 syntheticPointer(handle,"pointerdown",5);syntheticPointer(handle,"pointermove",5,120,120);
 const changed={...initial,nodes:initial.nodes.map(n=>n.id==="two"?{...n,text:"新一版"}:n)};
 view.rerender(<CanonicalExpressionBoard value={changed} onChange={change} onPendingEditChange={pending} documentKey="B"/>);
 syntheticPointer(handle,"pointerup",5,120,120);expect(change).not.toHaveBeenCalled();expect(screen.getByLabelText("节点文字 2")).toHaveValue("新一版");expect(screen.getByRole("alert")).toHaveTextContent("当前拖动未提交");
});
it("adds successive non-overlapping nodes without altering previous coordinates or identities",()=>{
 const change=vi.fn();vi.spyOn(crypto,"randomUUID").mockReturnValueOnce("11111111-1111-4111-8111-111111111111").mockReturnValueOnce("22222222-2222-4222-8222-222222222222");
 render(<Harness onChange={change}/>);const add=screen.getByRole("button",{name:"添加文本节点"});
 fireEvent.click(add);fireEvent.click(add);const saved=change.mock.calls.at(-1)![0] as ExpressionDocument;
 expect(saved.nodes.slice(0,2)).toEqual(initial.nodes);expect(saved.nodes).toHaveLength(4);
 for(let i=2;i<saved.nodes.length;i++){const item=saved.nodes[i];expect(saved.nodes.slice(0,i).every(n=>item.x+item.width<=n.x||n.x+n.width<=item.x||item.y+item.height<=n.y||n.y+n.height<=item.y)).toBe(true);}
 expect(saved.edges).toEqual(initial.edges);expect(saved.context).toEqual(initial.context);expect(parseExpressionDocument(saved)).not.toBeNull();
});

it("allows intermediate minus and decimal geometry input before committing",()=>{
 const change=vi.fn();render(<Harness onChange={change}/>);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});const field=screen.getByLabelText("X 坐标");fireEvent.change(field,{target:{value:"-"}});expect(field).toHaveValue("-");expect(change).not.toHaveBeenCalled();fireEvent.change(field,{target:{value:"-12.5"}});fireEvent.blur(field);expect(change.mock.calls[0][0].nodes[0].x).toBe(-12.5);
});

describe("expression pending edit contract",()=>{
 it("marks intermediate geometry dirty, keeps it after invalid blur, and clears only after commit/cancel",()=>{
  const pending=vi.fn();const change=vi.fn();render(<Harness onChange={change} onPendingEditChange={pending}/>);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});const field=screen.getByLabelText("X 坐标");fireEvent.change(field,{target:{value:"-"}});expect(pending.mock.calls.at(-1)![0]).toBe(true);fireEvent.blur(field);expect(pending.mock.calls.at(-1)![0]).toBe(true);expect(field).toHaveValue("-");expect(change).not.toHaveBeenCalled();fireEvent.click(screen.getByLabelText("取消X 坐标修改"));expect(field).toHaveValue("-80");expect(pending.mock.calls.at(-1)![0]).toBe(false);
  fireEvent.change(field,{target:{value:"12."}});expect(pending.mock.calls.at(-1)![0]).toBe(true);fireEvent.blur(field);expect(change.mock.calls.at(-1)![0].nodes[0].x).toBe(12);expect(pending.mock.calls.at(-1)![0]).toBe(false);
 });
 it("preserves pending geometry across selected nodes and clears by Escape",()=>{
  const pending=vi.fn();render(<Harness onPendingEditChange={pending}/>);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});fireEvent.change(screen.getByLabelText("X 坐标"),{target:{value:"-"}});fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"two"}});expect(pending.mock.calls.at(-1)![0]).toBe(true);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});expect(screen.getByLabelText("X 坐标")).toHaveValue("-");fireEvent.keyDown(screen.getByLabelText("X 坐标"),{key:"Escape"});expect(pending.mock.calls.at(-1)![0]).toBe(false);
 });
 it("tracks endpoints and label drafts until explicit add or cancel",()=>{
  const pending=vi.fn();render(<Harness onPendingEditChange={pending}/>);fireEvent.change(screen.getByLabelText("连线起点"),{target:{value:"one"}});expect(pending.mock.calls.at(-1)![0]).toBe(true);fireEvent.click(screen.getByRole("button",{name:"取消未提交连线"}));expect(pending.mock.calls.at(-1)![0]).toBe(false);fireEvent.change(screen.getByLabelText("连线起点"),{target:{value:"one"}});fireEvent.change(screen.getByLabelText("连线终点"),{target:{value:"two"}});fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"草稿"}});fireEvent.click(screen.getByRole("button",{name:"添加连线"}));expect(pending.mock.calls.at(-1)![0]).toBe(false);expect(screen.getByLabelText("连线起点")).toHaveValue("");expect(screen.getByLabelText("新连线文字")).toHaveValue("");
 });
 it("aggregates geometry and connection drafts without one cancellation clearing the other",()=>{
  const pending=vi.fn();render(<Harness onPendingEditChange={pending}/>);fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"one"}});fireEvent.change(screen.getByLabelText("X 坐标"),{target:{value:"-"}});fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"尚未添加"}});fireEvent.click(screen.getByRole("button",{name:"取消未提交连线"}));expect(pending.mock.calls.at(-1)![0]).toBe(true);fireEvent.click(screen.getByLabelText("取消X 坐标修改"));expect(pending.mock.calls.at(-1)![0]).toBe(false);
 });
 it("marks media requests pending and cancels late material without creating nodes",async()=>{
  let resolve!:(value:ExpressionMedia)=>void;const request=new Promise<ExpressionMedia>(r=>{resolve=r;});const pending=vi.fn();const change=vi.fn();render(<Harness onChange={change} onPendingEditChange={pending} onAddMedia={()=>request}/>);fireEvent.click(screen.getByRole("button",{name:"添加媒体节点"}));expect(pending.mock.calls.at(-1)![0]).toBe(true);fireEvent.click(screen.getByRole("button",{name:"取消媒体添加"}));expect(pending.mock.calls.at(-1)![0]).toBe(false);await act(async()=>{resolve(media);await request;});expect(change).not.toHaveBeenCalled();
 });
 it("clears transient drafts for explicit new document or readonly transition",()=>{
  const pending=vi.fn();const props={value:initial,onChange:vi.fn(),onPendingEditChange:pending};const{rerender}=render(<CanonicalExpressionBoard {...props} documentKey="A"/>);fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"A草稿"}});expect(pending.mock.calls.at(-1)![0]).toBe(true);rerender(<CanonicalExpressionBoard {...props} documentKey="B"/>);expect(pending.mock.calls.at(-1)![0]).toBe(false);expect(screen.getByLabelText("新连线文字")).toHaveValue("");fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"B草稿"}});rerender(<CanonicalExpressionBoard {...props} documentKey="B" readOnly/>);expect(pending.mock.calls.at(-1)![0]).toBe(false);expect(screen.getByLabelText("新连线文字")).toHaveValue("");
 });
 it("clearing pending does not clear host content changes",()=>{
  function Owner(){const[state,setState]=useState(initial);const[changed,setChanged]=useState(false);const[pending,setPending]=useState(false);return <><output aria-label="工作区dirty">{String(changed||pending)}</output><CanonicalExpressionBoard value={state} onChange={next=>{setState(next);setChanged(true);}} onPendingEditChange={setPending}/></>;}
  render(<Owner/>);fireEvent.change(screen.getByLabelText("节点文字 1"),{target:{value:"已有内容修改"}});fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"临时草稿"}});fireEvent.click(screen.getByRole("button",{name:"取消未提交连线"}));expect(screen.getByLabelText("工作区dirty")).toHaveTextContent("true");
 });
});

// Exact pre-fix 1280px business fixture geometry: narrow 26px gap cannot hold the Chinese edge label.
describe("expression edge label placement",()=>{
 const pair: ExpressionDocument = {...initial,nodes:[{id:"observation",type:"text",x:-16,y:20,width:196,height:128,text:"复核：比较潮位读数"},{id:"trace",type:"media",x:206,y:46,width:212,height:152,text:"合成曲线",media}],edges:[{id:"evidence",fromNode:"observation",toNode:"trace",label:"观察对应曲线"}]};
 it("moves the colliding label off both real nodes and keeps a leader back to the original edge",()=>{
  const before=structuredClone(pair),place=layoutExpressionEdgeLabels(pair.nodes,pair.edges,-40,-24,600,400).get("evidence")!;
  expect(place).toBeDefined();expect(place.displaced).toBe(true);expect(place.anchorX).toBe(237);expect(place.anchorY).toBe(127);
  for(const n of pair.nodes)expect(place.rect.right<=n.x+40||place.rect.left>=n.x+40+n.width||place.rect.bottom<=n.y+24||place.rect.top>=n.y+24+n.height).toBe(true);
  expect(place.rect.left).toBeGreaterThanOrEqual(0);expect(place.rect.top).toBeGreaterThanOrEqual(0);expect(pair).toEqual(before);
  const change=vi.fn();const {container}=render(<CanonicalExpressionBoard value={pair} onChange={change}/>);
  expect(container.querySelectorAll(".expression-edges line")).toHaveLength(1);
  expect(container.querySelectorAll(".expression-edge-leader")).toHaveLength(1);
  expect(screen.getByLabelText("连线 1: 观察对应曲线")).toHaveAttribute("title","观察对应曲线");expect(change).not.toHaveBeenCalled();
 });
 it("keeps an unobstructed midpoint and gives coincident labels separate reserved boxes",()=>{
  const nodes=pair.nodes.map((n,i)=>({...n,x:i*420+30,y:150,width:100,height:100}));
  const a=pair.edges[0],b={...a,id:"other",label:"另一份证据"};
  const layouts=layoutExpressionEdgeLabels(nodes,[a,b],0,0,650,420),one=layouts.get(a.id)!,two=layouts.get(b.id)!;
  expect(one.displaced).toBe(false);expect(two.displaced).toBe(true);
  expect(one.rect.right<=two.rect.left||two.rect.right<=one.rect.left||one.rect.bottom<=two.rect.top||two.rect.bottom<=one.rect.top).toBe(true);
 });
 it("checks neighbouring unconnected rectangles, not just the two endpoint nodes",()=>{
  const nodes=[...pair.nodes,{id:"nearby",type:"text" as const,x:120,y:-20,width:220,height:30,text:"第三方资料"}];
  const side=layoutExpressionEdgeLabels(nodes,pair.edges,-40,-44,600,400).get("evidence")!;
  expect(side).toBeDefined();expect(side.displaced).toBe(true);
  for(const n of nodes)expect(side.rect.right<=n.x+40||side.rect.left>=n.x+40+n.width||side.rect.bottom<=n.y+44||side.rect.top>=n.y+44+n.height).toBe(true);
 });
 it("leaves an impossible label in its actual edge list and exposes a focusable explicit route",()=>{
  const dense:ExpressionDocument={...pair,nodes:pair.nodes.map(n=>({...n,x:0,y:0,width:600,height:400}))};
  expect(layoutExpressionEdgeLabels(dense.nodes,dense.edges,-24,-24,648,448).size).toBe(0);
  const change=vi.fn();const {container}=render(<CanonicalExpressionBoard value={dense} onChange={change}/>);
  expect(container.querySelectorAll(".expression-edges line")).toHaveLength(1);expect(container.querySelectorAll(".expression-edge-label")).toHaveLength(0);
  expect(screen.getByLabelText("连线文字 1")).toHaveValue("观察对应曲线");fireEvent.click(screen.getByRole("button",{name:"查看 1 条重叠标签（连线列表）"}));
  expect(screen.getByRole("list",{name:"连线列表"})).toHaveFocus();expect(change).not.toHaveBeenCalled();
 });
});

it.each([[.5,2],[2,8]] as const)("view %s zoom keeps drag coordinates exact and never writes during zoom", (target,delta)=>{
 const change=vi.fn(),pending=vi.fn();const {container}=render(<Harness onChange={change} onPendingEditChange={pending}/>);
 const control=screen.getByRole("button",{name:target<1?"缩小画布":"放大画布"});
 for(let i=0;i<Math.abs(target-1)/.25;i++)fireEvent.click(control);
 const region=screen.getByRole("region",{name:"画布滚动区域"});
 expect(screen.getByLabelText("画布缩放比例")).toHaveTextContent(`${target*100}%`);
 const plane=container.querySelector<HTMLElement>(".expression-plane")!,extent=container.querySelector<HTMLElement>(".expression-extent")!;
 expect(plane.style.transform).toBe(`scale(${target})`);expect(parseFloat(extent.style.width)).toBeCloseTo(parseFloat(plane.style.width)*target);
 expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
 const handle=screen.getByLabelText("拖动节点 2");captureFixture(handle);
 syntheticPointer(handle,"pointerdown",7,100,100);expect(screen.getByRole("button",{name:"适应全部"})).toBeDisabled();
 syntheticPointer(handle,"pointermove",7,100+delta,100+delta);
 expect(change).not.toHaveBeenCalled();
 syntheticPointer(handle,"pointerup",7,100+delta,100+delta);
 expect(change).toHaveBeenCalledTimes(1);expect(change.mock.calls[0][0].nodes[1]).toMatchObject({x:124,y:104});
 expect(change.mock.calls[0][0].nodes[0]).toEqual(initial.nodes[0]);expect(change.mock.calls[0][0].edges).toEqual(initial.edges);
 expect(screen.getByRole("region",{name:"画布滚动区域"})).toBe(region);
});
it("fit all measures the actual viewport, scales both extents and retains read-only history",()=>{
 const change=vi.fn();const {container}=render(<CanonicalExpressionBoard value={initial} onChange={change} readOnly/>);
 const region=screen.getByRole("region",{name:"画布滚动区域"});
 Object.defineProperties(region,{clientWidth:{value:300},clientHeight:{value:180}});
 fireEvent.click(screen.getByRole("button",{name:"适应全部"}));
 const extent=container.querySelector<HTMLElement>(".expression-extent")!;
 expect(parseFloat(extent.style.width)).toBeLessThanOrEqual(300);
 expect(parseFloat(extent.style.height)).toBeLessThanOrEqual(180);
 expect(screen.getByRole("button",{name:"适应全部"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByLabelText("节点文字 1")).toHaveValue(initial.nodes[0].text);expect(change).not.toHaveBeenCalled();
 // The live percentage is read once and the reset action has its own name.
 const toolbar=screen.getByRole("group",{name:"画布工具栏"});
 expect(within(toolbar).getAllByText(/^\d+%$/)).toHaveLength(1);
 const reset=screen.getByRole("button",{name:"重置缩放"});
 expect(reset).toBeEnabled(); // "适应全部" is active, so resetting to 100% is meaningful
 fireEvent.click(reset);
 expect(screen.getByLabelText("画布缩放比例")).toHaveTextContent("100%");
 expect(within(toolbar).getAllByText("100%")).toHaveLength(1);
 expect(within(toolbar).queryByRole("button",{name:"100%"})).toBeNull();
 expect(reset).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"放大画布"}));expect(screen.getByLabelText("画布缩放比例")).toHaveTextContent("125%");
 expect(reset).toBeEnabled();fireEvent.click(reset);expect(screen.getByLabelText("画布缩放比例")).toHaveTextContent("100%");
 expect(reset).toBeDisabled();
 expect(change).not.toHaveBeenCalled();
});
it("focus and return keep the same canvas and inspector DOM, preserve all node/edge data and do not mark a draft",()=>{
 const change=vi.fn(),pending=vi.fn();
 function Owner(){const [focused,setFocused]=useState(false);return <Harness onChange={change} onPendingEditChange={pending} focused={focused} onFocusViewChange={setFocused}/>;}
 render(<Owner/>);const viewport=screen.getByRole("region",{name:"画布滚动区域"}),inspector=screen.getByRole("complementary",{name:"当前节点属性与连线"});
 const first=screen.getByLabelText("节点文字 1");
 fireEvent.click(screen.getByRole("button",{name:"专注画布"}));expect(inspector).not.toBeVisible();
 expect(screen.getByRole("button",{name:"返回工具"})).toBeEnabled();expect(screen.getByLabelText("节点文字 1")).toBe(first);
 fireEvent.keyDown(viewport,{key:"Escape"});expect(inspector).toBeVisible();expect(screen.getByRole("complementary",{name:"当前节点属性与连线"})).toBe(inspector);
 expect(screen.getByRole("region",{name:"画布滚动区域"})).toBe(viewport);expect(screen.getByLabelText("节点文字 1")).toBe(first);
 expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
});

describe("DSH handoff P21 dense canvas view and source media",()=>{
  const crowded:ExpressionDocument={
    ...initial,
    nodes:Array.from({length:18},(_,i)=>({id:`node-${i}`,type:"text" as const,x:-240+(i%6)*360,y:-180+Math.floor(i/6)*260,width:196,height:128,text:`原件摘录 ${i}`})),
    edges:Array.from({length:27},(_,i)=>({id:`edge-${i}`,fromNode:`node-${i%17}`,toNode:`node-${(i+1)%18}`,label:`证据关系 ${i}：`+"足够长的中文连线文字，需要保留全文和原始端点。".repeat(4)}))
  };
  it("extends view-only small-scale fit in progressive steps, without altering any remote positive/negative nodes",()=>{
    const value:ExpressionDocument={...crowded,nodes:crowded.nodes.map((n,i)=>({...n,x:i===0?-40000:n.x+45000,y:i===17?38000:n.y}))};
    const original=structuredClone(value),change=vi.fn(),pending=vi.fn();
    const {container}=render(<CanonicalExpressionBoard value={value} onChange={change} onPendingEditChange={pending}/>);
    const region=screen.getByRole("region",{name:"画布滚动区域"});
    Object.defineProperties(region,{clientWidth:{value:600},clientHeight:{value:320}});
    const plane=container.querySelector<HTMLElement>(".expression-plane")!;
    const scale=()=>Number(plane.style.transform.match(/scale\((.+)\)/)![1]);
    fireEvent.click(screen.getByRole("button",{name:"适应全部"}));
    // CSSOM rounds scale() when serialized. Derive the ratio from the actual plane.
    const fitted = Math.min(1, (region.clientWidth - 2) / parseFloat(plane.style.width),
      (region.clientHeight - 2) / parseFloat(plane.style.height));
    expect(scale()).toBeCloseTo(fitted, 8);
    expect(fitted).toBeLessThan(.02);expect(fitted).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button",{name:"放大画布"}));
    expect(scale()).toBeCloseTo(fitted*Math.SQRT2,8);expect(scale()).toBeLessThan(.05);
    fireEvent.click(screen.getByRole("button",{name:"缩小画布"}));
    expect(scale()).toBeCloseTo(fitted,8);
    fireEvent.click(screen.getByRole("button",{name:"重置缩放"}));expect(scale()).toBe(1);
    expect(value).toEqual(original);expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
    expect(stepExpressionScale(1,1,.01)).toBe(1.25);expect(stepExpressionScale(.5,-1,.5)).toBe(.5);
  });
  it("preserves the viewport center when a selected node is elsewhere during manual zoom",()=>{
    const change=vi.fn();render(<Harness value={crowded} onChange={change}/>);
    const region=screen.getByRole("region",{name:"画布滚动区域"});
    Object.defineProperties(region,{clientWidth:{value:400},clientHeight:{value:240}});
    fireEvent.change(screen.getByLabelText("当前节点"),{target:{value:"node-0"}});
    region.scrollLeft=600;region.scrollTop=240;
    fireEvent.click(screen.getByRole("button",{name:"放大画布"}));
    expect(region.scrollLeft).toBe(800);expect(region.scrollTop).toBe(330);
    expect(screen.getByLabelText("当前节点")).toHaveValue("node-0");expect(change).not.toHaveBeenCalled();
  });
  it("keeps dense labels bounded, full text reachable, source nodes and edges retained",()=>{
    const original=structuredClone(crowded),left=-264,top=-204;
    const places=layoutExpressionEdgeLabels(crowded.nodes,crowded.edges,left,top,2300,800);
    expect(places.size).toBeGreaterThan(0);expect(places.size).toBeLessThanOrEqual(crowded.edges.length);
    const entries=[...places.values()];
    for(let i=0;i<entries.length;i++){
      const r=entries[i].rect;
      expect(r.left).toBeGreaterThanOrEqual(0);expect(r.top).toBeGreaterThanOrEqual(0);
      expect(entries.slice(0,i).every(({rect:o})=>r.right<=o.left||o.right<=r.left||r.bottom<=o.top||o.bottom<=r.top)).toBe(true);
    }
    const change=vi.fn();const {container}=render(<CanonicalExpressionBoard value={crowded} onChange={change} readOnly/>);
    expect(container.querySelectorAll(".expression-edges line")).toHaveLength(crowded.edges.length);
    for(let i=0;i<crowded.edges.length;i++)expect(screen.getByLabelText(`连线文字 ${i+1}`)).toHaveValue(crowded.edges[i].label);
    const first=container.querySelector<HTMLButtonElement>(".expression-edge-label")!;
    expect(first).not.toBeNull();const match=first.getAttribute("aria-label")!.match(/^连线 (\d+):/)!;const idx=Number(match[1]);
    fireEvent.click(first);const input=screen.getByLabelText(`连线文字 ${idx}`);
    expect(input).toHaveFocus();expect(input).toHaveAttribute("readonly");expect(input).toHaveValue(crowded.edges[idx-1].label);
    expect(crowded).toEqual(original);expect(change).not.toHaveBeenCalled();
  });
  it("opens a specific long label from focus mode and cannot discard pending edits",()=>{
    const change=vi.fn(),pending=vi.fn();
    function Owner(){const [focused,setFocused]=useState(false);return <Harness value={crowded} onChange={change} onPendingEditChange={pending} focused={focused} onFocusViewChange={setFocused}/>;}
    const {container}=render(<Owner/>);
    const label=container.querySelector<HTMLButtonElement>(".expression-edge-label")!;
    const idx=Number(label.getAttribute("aria-label")!.match(/^连线 (\d+):/)![1]);
    const inspector=screen.getByRole("complementary",{name:"当前节点属性与连线"});
    fireEvent.click(screen.getByRole("button",{name:"专注画布"}));expect(inspector).not.toBeVisible();
    fireEvent.click(label);expect(inspector).toBeVisible();expect(screen.getByLabelText(`连线文字 ${idx}`)).toHaveFocus();
    expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
    fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"未提交的文字"}});
    expect(screen.getByRole("button",{name:"专注画布"})).toBeDisabled();expect(screen.getByLabelText("新连线文字")).toHaveValue("未提交的文字");
  });
  it("gives a tall verified original its own media viewport and keeps caption edits independent of geometry or source identity",()=>{
    const value:ExpressionDocument={...initial,nodes:[...initial.nodes,{id:"tall-media",type:"media",x:500,y:-80,width:260,height:300,text:"图像说明",media}]};
    const change=vi.fn();const renderer=vi.fn((m:ExpressionMedia)=><img src="blob:verified-tall-source" alt={m.source_id} width={2400} height={6000}/>);
    const {container}=render(<Harness value={value} onChange={change} renderMedia={renderer}/>);
    const node=screen.getByRole("article",{name:"节点 3"}),caption=screen.getByLabelText("媒体说明 3"),image=screen.getByRole("img",{name:media.source_id}),preview=container.querySelector(".expression-media");
    expect(node).toHaveAttribute("data-node-type","media");expect(preview).toHaveAttribute("data-media-kind","image");expect(preview).toContainElement(image);
    expect(preview).not.toContainElement(caption);expect(node).toContainElement(caption);expect(image).toHaveAttribute("height","6000");
    expect(renderer).toHaveBeenCalledWith(media,value.nodes[2]);expect(change).not.toHaveBeenCalled();
    fireEvent.change(caption,{target:{value:"修订说明"}});
    const next=change.mock.calls[0][0];expect(next.nodes[2]).toEqual({...value.nodes[2],text:"修订说明"});expect(next.nodes.slice(0,2)).toEqual(value.nodes.slice(0,2));expect(next.edges).toEqual(value.edges);
  });
});

describe("P21 current-node semantics and deletion focus",()=>{
  it("exposes the actual selected overlapping node and read-only summary through focus view without moving data",()=>{
    const value={...initial,nodes:initial.nodes.map(n=>({...n,x:-80,y:-50}))};
    const change=vi.fn(),pending=vi.fn();
    function Owner(){const [focused,setFocused]=useState(false);return <Harness value={value} onChange={change} onPendingEditChange={pending} focused={focused} onFocusViewChange={setFocused}/>;}
    render(<Owner/>);
    const first=screen.getByRole("article",{name:"节点 1"}),second=screen.getByRole("article",{name:"节点 2"}),picker=screen.getByLabelText("当前节点");
    fireEvent.change(picker,{target:{value:"one"}});
    expect(first).toHaveAttribute("aria-current","true");expect(second).not.toHaveAttribute("aria-current");
    expect(Number(first.style.zIndex)).toBeGreaterThan(Number(second.style.zIndex));
    expect(screen.getByRole("status",{name:"当前画布状态"})).toHaveTextContent("已选节点 1");
    fireEvent.click(screen.getByRole("button",{name:"专注画布"}));
    expect(picker).not.toBeVisible();expect(screen.getByRole("status",{name:"当前画布状态"})).toHaveTextContent("已选节点 1 · 文字 · 240 × 180");
    fireEvent.click(screen.getByRole("button",{name:"返回工具"}));
    expect(picker).toBeVisible();expect(picker).toHaveValue("one");
    fireEvent.change(picker,{target:{value:"two"}});
    expect(second).toHaveAttribute("aria-current","true");expect(first).not.toHaveAttribute("aria-current");
    expect(Number(second.style.zIndex)).toBeGreaterThan(Number(first.style.zIndex));
    expect(change).not.toHaveBeenCalled();expect(pending.mock.calls.at(-1)?.[0]).toBe(false);
    expect(value.nodes.map(n=>[n.x,n.y])).toEqual([[-80,-50],[-80,-50]]);
  });
  it("returns focus to the adjacent surviving node and then the normal add action after deleting the last focused node",()=>{
    const change=vi.fn();render(<Harness onChange={change}/>);
    const firstDelete=screen.getByRole("button",{name:"删除节点 1"}),survivor=screen.getByRole("article",{name:"节点 2"});
    act(()=>firstDelete.focus());expect(firstDelete).toHaveFocus();
    fireEvent.click(firstDelete);
    expect(firstDelete).not.toBeInTheDocument();expect(survivor).toHaveFocus();expect(survivor).toHaveAttribute("aria-current","true");
    expect(screen.getByLabelText("当前节点")).toHaveValue("two");
    expect(change.mock.calls.at(-1)![0].nodes).toEqual([initial.nodes[1]]);
    expect(change.mock.calls.at(-1)![0].edges).toEqual([]);
    const lastDelete=screen.getByRole("button",{name:"删除节点 1"});
    act(()=>lastDelete.focus());fireEvent.click(lastDelete);
    expect(lastDelete).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"添加文本节点"})).toHaveFocus();
    expect(change.mock.calls.at(-1)![0].nodes).toEqual([]);expect(change).toHaveBeenCalledTimes(2);
  });
  it("does not steal an existing external focus when a different node is removed",()=>{
    const change=vi.fn();render(<><button>其他业务动作</button><Harness onChange={change}/></>);
    const external=screen.getByRole("button",{name:"其他业务动作"});
    act(()=>external.focus());
    fireEvent.click(screen.getByRole("button",{name:"删除节点 1"}));
    expect(external).toHaveFocus();expect(change).toHaveBeenCalledOnce();
  });
  it("returns a deleted edge's focus to the surviving edge, then its normal add action",()=>{
    const value={...initial,edges:[...initial.edges,{id:"edge2",fromNode:"two",toNode:"one",label:"另一引用"}]};
    const change=vi.fn();render(<Harness value={value} onChange={change}/>);
    const firstDelete=screen.getByRole("button",{name:"删除连线 1"}),survivor=screen.getByLabelText("连线文字 2");
    act(()=>firstDelete.focus());fireEvent.click(firstDelete);
    expect(firstDelete).not.toBeInTheDocument();expect(survivor).toHaveFocus();
    expect(survivor).toHaveValue("另一引用");expect(change.mock.calls.at(-1)![0].edges).toEqual([value.edges[1]]);
    const lastDelete=screen.getByRole("button",{name:"删除连线 1"});
    act(()=>lastDelete.focus());fireEvent.click(lastDelete);
    expect(screen.getByRole("button",{name:/^添加连线$/})).toHaveFocus();
    expect(change.mock.calls.at(-1)![0].edges).toEqual([]);expect(change).toHaveBeenCalledTimes(2);
  });
});
