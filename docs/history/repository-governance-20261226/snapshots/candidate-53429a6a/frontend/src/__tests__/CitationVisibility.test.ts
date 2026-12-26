import { expect, it, onTestFinished, vi } from "vitest";
import { revealCitation, visibleCitation } from "../presentation/citationVisibility";

// Explicit jsdom scroll model only. Native geometry must be checked on the actual candidate.
function article(nested:boolean) {
  const app=document.createElement("main"),panel=document.createElement("div"),inner=document.createElement("div");
  const host=document.createElement(nested?"mark":"pre"), quote="中文e\u0301\n第二行";
  app.className="app-center";
  panel.className=nested?"fusion-reference":"dock-business-host";
  document.body.append(app);app.append(panel);panel.append(inner);inner.append(host);
  const text=document.createTextNode(quote+" / "+quote);
  host.append(text);
  const range=document.createRange();
  range.setStart(text,quote.length+3);range.setEnd(text,text.length);
  const property=Object.getOwnPropertyDescriptor(document,"elementFromPoint");
  onTestFinished(()=>{
    window.getSelection()?.removeAllRanges();
    app.remove();
    if(property)Object.defineProperty(document,"elementFromPoint",property);
    else Reflect.deleteProperty(document,"elementFromPoint");
  });
  for(const n of [app,panel,...(nested?[inner]:[])]){
    n.style.overflowY="auto";
    Object.defineProperties(n,{clientHeight:{value:n===inner?80:140},scrollHeight:{value:1000}});
    n.getBoundingClientRect=()=>new DOMRect(0,n===inner?400-panel.scrollTop:10,180,n.clientHeight);
  }
  const top=()=>400-panel.scrollTop+(nested?250-inner.scrollTop:0);
  range.getClientRects=()=>[new DOMRect(20,top(),0,12),new DOMRect(20,top(),64,18),
    new DOMRect(20,top()+22,45,18)] as unknown as DOMRectList;
  const hit=vi.fn((x:number,y:number)=>x>=20&&x<84&&y>=10&&y<150&&y>=top()&&y<top()+40?host:null);
  Object.defineProperty(document,"elementFromPoint",{configurable:true,value:hit});
  return {app,panel,inner,host,quote,range,text};
}

it.each([false,true])("reveals the exact later occurrence inside only its own pane (nested %s)",nested=>{
  const {app,panel,inner,host,quote,range,text}=article(nested);
  expect(visibleCitation(host,range,quote)).toBe(false);
  revealCitation(host,range);
  expect(panel.scrollTop).toBeGreaterThan(0);
  expect(inner.scrollTop>0).toBe(nested);
  expect(app.scrollTop).toBe(0);
  expect(visibleCitation(host,range,quote)).toBe(true);
  const wrong=document.createRange();wrong.setStart(text,0);wrong.setEnd(text,quote.length);
  const selection=window.getSelection()!;
  selection.removeAllRanges();selection.addRange(wrong);
  expect(selection.toString()).toBe(quote);
  expect(visibleCitation(host,range,quote,selection)).toBe(false);
  selection.removeAllRanges();selection.addRange(range);
  expect(visibleCitation(host,range,quote,selection)).toBe(true);
});

it("never moves a hidden retained pane or its ancestors",()=>{
  const {app,panel,inner,host,range,quote}=article(true);
  panel.hidden=true;
  revealCitation(host,range);
  expect([app.scrollTop,panel.scrollTop,inner.scrollTop]).toEqual([0,0,0]);
  expect(visibleCitation(host,range,quote)).toBe(false);
});
