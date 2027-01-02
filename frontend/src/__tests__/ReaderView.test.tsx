// @vitest-environment jsdom
import {StrictMode, useEffect, useRef} from "react";
import {act, cleanup, render} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {copyReaderReference, explicitDocumentTarget, explicitReaderTarget, useDisplayedDocument, useOriginalView, viewedEvent} from "../presentation/readerView";
import type {SourceJourneyTarget} from "../presentation/sourceJourney";
import type {CoreReadingPlaceSession, ReadingScope} from "../presentation/coreReadingPlace";

const command=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:command}));
const sha="b".repeat(64);
const source={source_id:"src_book",source_revision:sha,sha256:sha,pdfPage:3};
const bytes=new Uint8Array([1,2,3]);
const pin={kind:"source",id:source.source_id,revision:sha};
let scope:ReadingScope;
const session={getScope:()=>scope} as CoreReadingPlaceSession;
const detail=()=>({...scope,revision:18,item:{pin,current:true,source_id:pin.id,source_revision:sha,
  library:"materials",status:"active",permissions:{read:true,organize:true}}});
const frames=new Map<number,FrameRequestCallback>();
let index=0;
beforeEach(()=>{
  scope={workspace_id:"one",restore_epoch:"initial"};
  command.mockReset().mockImplementation(async (name:string)=>{
    if(name==="personal_resources_preview")return detail();
    if(name==="personal_resources_organize")return {...scope,revision:19};
    throw Error("unexpected command "+name);
  });
  vi.spyOn(Element.prototype,"getClientRects").mockReturnValue([new DOMRect(0,0,80,100)] as unknown as DOMRectList);
  vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  vi.stubGlobal("requestAnimationFrame",(cb:FrameRequestCallback)=>{frames.set(++index,cb);return index;});
  vi.stubGlobal("cancelAnimationFrame",(id:number)=>frames.delete(id));
});
afterEach(()=>{cleanup();frames.clear();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function paint(){
  await act(async()=>{
    for(const [id,callback] of [...frames])if(frames.delete(id))callback(performance.now());
  });
}
function Surface({target,page=3,ok=true,active=true,raw=false,redraw=0,activation=0}:{
  target:SourceJourneyTarget;page?:number;ok?:boolean;active?:boolean;raw?:boolean;redraw?:number;activation?:number;
}){
  const view=useOriginalView(target,active,session,bytes,!raw,activation);
  useEffect(()=>{if(ok)view.confirmed(target,bytes);},[target,ok]);
  useEffect(()=>{if(page&&!raw)view.onRendered(bytes,page);},[page,raw,redraw,view.onRendered]);
  return <section ref={view.surface}>{raw?<pre data-context-native="">text</pre>:
    <div className="pdf-reader"><canvas hidden={!page}/></div>}{view.missed && <small>missed</small>}</section>;
}
it("ignores imports, restored route data, failed handoffs, parked readers and missing or wrong PDF draws",async()=>{
  const r=render(<Surface target={source}/>);
  await paint();
  const intent=explicitReaderTarget(source,session);
  for(const props of [{ok:false},{active:false},{page:0},{page:2}]){
    r.rerender(<Surface target={intent} {...props}/>);
    await paint();
  }
  expect(command).not.toHaveBeenCalled();
});
it("writes the exact organizer CAS once after paint, despite StrictMode, zoom and a retained remount",async()=>{
  const t=explicitReaderTarget(source,session);
  const change=vi.fn();
  window.addEventListener(viewedEvent,change);
  try {
    const r=render(<StrictMode><Surface target={t}/></StrictMode>);
    expect(command).not.toHaveBeenCalled();
    await paint();
    r.rerender(<StrictMode><Surface target={t} redraw={1}/></StrictMode>);
    await paint();r.unmount();render(<Surface target={t}/>);await paint();
    expect(command.mock.calls).toEqual([
      ["personal_resources_preview",{body:{...scope,pin}}],
      ["personal_resources_organize",{body:{...scope,expected_revision:18,pin,action:"viewed"}}],
    ]);
    expect(change).toHaveBeenCalledTimes(1);
  } finally {window.removeEventListener(viewedEvent,change);}
});
it("rejects a workspace or restore-epoch change before paint and during authorized preview",async()=>{
  const first=explicitReaderTarget(source,session);
  const r=render(<Surface target={first}/>);
  scope={...scope,workspace_id:"second"};
  await paint();expect(command).not.toHaveBeenCalled();
  const second=explicitReaderTarget(source,session);
  const old=detail();
  let finish!:(v:typeof old)=>void;
  command.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  r.rerender(<Surface target={second}/>);
  await paint();
  scope={...scope,restore_epoch:"restored"};
  await act(async()=>{finish(old);});
  expect(command.mock.calls.map(c=>c[0])).toEqual(["personal_resources_preview"]);
});
it("does not write an unauthorized, superseded or mismatched source",async()=>{
  const r=render(<Surface target={source}/>);
  const item=detail().item;
  for(const override of [{permissions:{read:true,organize:false}},{current:false},{source_revision:"a".repeat(64)}]){
    command.mockResolvedValueOnce({...detail(),item:{...item,...override}});
    r.rerender(<Surface target={explicitReaderTarget(source,session)}/>);await paint();
  }
  expect(command.mock.calls.map(c=>c[0])).toEqual(Array(3).fill("personal_resources_preview"));
});
it("only records a parked text reader when its dock becomes visible, once across activations",async()=>{
  const t=explicitReaderTarget({...source,pdfPage:undefined},session);
  const r=render(<div hidden><Surface target={t} raw/></div>);
  await paint();expect(command).not.toHaveBeenCalled();
  for(const activation of [1,2]){
    r.rerender(<div><Surface target={t} raw activation={activation}/></div>);
    await paint();
  }
  expect(command.mock.calls.map(c=>c[0])).toEqual(["personal_resources_preview","personal_resources_organize"]);
});
it("a second explicit open of the same original is a new visit, even after an unconfirmed receipt",async()=>{
  const raw={...source,pdfPage:undefined};
  command.mockResolvedValueOnce(detail()).mockRejectedValueOnce(Error("receipt lost"));
  const a=explicitReaderTarget(raw,session);
  const r=render(<Surface target={a} raw/>);
  await paint();await paint();
  expect(r.getByText("missed")).toBeTruthy();
  expect(command).toHaveBeenCalledTimes(2);
  r.rerender(<Surface target={explicitReaderTarget(raw,session)} raw/>);await paint();
  expect(command.mock.calls.map(c=>c[0])).toEqual(["personal_resources_preview","personal_resources_organize",
    "personal_resources_preview","personal_resources_organize"]);
});

const saved={document_id:"doc_book",version:2,content_sha256:"a".repeat(64)};
const docPin={kind:"document",id:saved.document_id,revision:"2:"+saved.content_sha256};
function Pair({original,request,shown=saved,mode="editor",loaded=true}:{
  original:SourceJourneyTarget;request:object;shown?:typeof saved;mode?:"editor"|"fixed"|"loading";loaded?:boolean
}){
  const body=useRef<HTMLElement>(null);
  const view=useOriginalView(original,loaded,session,bytes,false);
  useEffect(()=>{view.confirmed(original,bytes);},[original]);
  useDisplayedDocument(body,request,shown,session);
  return <><article ref={body}>{mode==="editor"?<div className="document-editor-input"><div className="ProseMirror">saved</div></div>
    :mode==="fixed"?<pre data-fixed-reading="">saved</pre>:<p>loading</p>}</article>
    <article ref={view.surface}>{loaded?<pre data-linked-original="">source</pre>:<h4>waiting</h4>}</article></>;
}
it("linked preview counts only the chosen original after its own visible draw",async()=>{
  const original=explicitReaderTarget({...source,pdfPage:undefined},session);
  const r=render(<Pair original={original} request={saved} loaded={false}/>);
  await paint();expect(command).not.toHaveBeenCalled();
  r.rerender(<Pair original={original} request={saved}/>);
  await paint();await paint();
  expect(command.mock.calls).toEqual([
    ["personal_resources_preview",{body:{...scope,pin}}],
    ["personal_resources_organize",{body:{...scope,expected_revision:18,pin,action:"viewed"}}],
  ]);
});
it("selected document counts only its exact saved editor or fixed read, never its automatic source",async()=>{
  const original={...source,pdfPage:undefined};
  const request=explicitDocumentTarget(saved,saved.content_sha256,session);
  const r=render(<Pair original={original} request={request} mode="loading"/>);
  await paint();
  r.rerender(<Pair original={original} request={request} shown={{...saved,version:3}}/>);
  await paint();expect(command).not.toHaveBeenCalled();
  const preview={...detail(),item:{...detail().item,pin:docPin,source_id:null,source_revision:null,page:"03",version:2}};
  command.mockResolvedValueOnce(preview);
  r.rerender(<Pair original={original} request={request}/>);
  await paint();await paint();
  const fixed=copyReaderReference(explicitDocumentTarget(saved,saved.content_sha256,session));
  command.mockResolvedValueOnce({...preview,revision:19}).mockResolvedValueOnce({...scope,revision:20});
  r.rerender(<Pair original={original} request={fixed} mode="fixed"/>);
  await paint();await paint();
  expect(command.mock.calls).toEqual([18,19].flatMap(expected_revision=>[
    ["personal_resources_preview",{body:{...scope,pin:docPin}}],
    ["personal_resources_organize",{body:{...scope,expected_revision,pin:docPin,action:"viewed"}}],
  ]));
});
