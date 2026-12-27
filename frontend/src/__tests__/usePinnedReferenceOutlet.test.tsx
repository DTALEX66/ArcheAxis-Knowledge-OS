import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { usePinnedReferenceOutlet } from "../components/usePinnedReferenceOutlet";
import type {ObjectReference} from "../api/generated/research-contract";

const a:ObjectReference={kind:"document",document_id:"test-document-a",version:1,block_id:"test-block-a"};
const b:ObjectReference={kind:"source",source_id:"test-original-b",sha256:"b".repeat(64)};
const documentSha="a".repeat(64);

describe("single fixed-reference outlet",()=>{
 it("keeps the requested version and block even when another version exists",()=>{
  const {result}=renderHook(()=>usePinnedReferenceOutlet("work:epoch:view-a",true));
  act(()=>{expect(result.current.open(a,documentSha)).toBe(true);});
  expect(result.current.visible?.reference).toEqual(a);
  expect(result.current.visible?.expectedDocumentSha).toBe(documentSha);
  act(()=>result.current.dismiss());
  expect(result.current.visible).toBeNull();
 });
 it("rejects a retained view callback after navigation, including a visit back to its former scope",()=>{
  const {result,rerender}=renderHook(({scope})=>usePinnedReferenceOutlet(scope,true),{initialProps:{scope:"view-a"}});
  const fromA=result.current.open;
  act(()=>{fromA(a,documentSha);});
  rerender({scope:"view-b"});
  expect(result.current.visible).toBeNull();
  act(()=>{expect(fromA(a,documentSha)).toBe(false);});
  rerender({scope:"view-a"});
  act(()=>{expect(fromA(a,documentSha)).toBe(false);});
  expect(result.current.visible).toBeNull();
  act(()=>{expect(result.current.open(a,documentSha)).toBe(true);});
  expect(result.current.visible?.reference).toEqual(a);
 });
 it("does not let a late source read replace a more recent fixed reference",()=>{
  const {result}=renderHook(()=>usePinnedReferenceOutlet("work:epoch:view-a",true));
  act(()=>{result.current.open(a,documentSha);});
  const oldSequence=result.current.visible!.sequence;
  act(()=>{result.current.open(b);});
  act(()=>result.current.follow(oldSequence,a));
  expect(result.current.visible?.reference).toEqual(b);
  const sequence=result.current.visible!.sequence;
  act(()=>result.current.follow(sequence,a));
  expect(result.current.visible?.reference).toEqual(a);
  expect(result.current.visible?.expectedDocumentSha).toBeUndefined();
 });
 it("blocks reopening during restore and does not reuse an invalidated callback afterwards",()=>{
  const {result,rerender}=renderHook(({enabled})=>usePinnedReferenceOutlet("view-a",enabled),{initialProps:{enabled:true}});
  const oldOpen=result.current.open;
  act(()=>{oldOpen(a,documentSha);});
  rerender({enabled:false});
  expect(result.current.visible).toBeNull();
  act(()=>{expect(result.current.open(b)).toBe(false);});
  rerender({enabled:true});
  act(()=>{expect(oldOpen(a)).toBe(false);});
  expect(result.current.visible).toBeNull();
 });
 it("returns focus to the original business action, not the detached reader",()=>{
  const opener=document.createElement("button"),host=document.createElement("div"),close=document.createElement("button");
  host.dataset.pinnedReferenceHost="true";host.append(close);
  document.body.append(opener,host);
  try{
   const {result}=renderHook(()=>usePinnedReferenceOutlet("view-a",true));
   opener.focus();
   act(()=>{result.current.open(a,documentSha);});
   close.focus();
   act(()=>result.current.dismiss(true));
   expect(document.activeElement).toBe(opener);
  }finally{opener.remove();host.remove();}
 });
 it.each([false,true])("retains a real SVG opener across fixed reference hops; disabled=%s",disabled=>{
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),node=document.createElementNS("http://www.w3.org/2000/svg","g");
  node.setAttribute("role","button");node.setAttribute("tabindex","0");svg.append(node);
  const fallback=document.createElement("button"),host=document.createElement("div"),close=document.createElement("button");
  fallback.className="command-trigger";host.dataset.pinnedReferenceHost="true";host.append(close);
  document.body.append(svg,fallback,host);
  try{
   const {result}=renderHook(()=>usePinnedReferenceOutlet("view-a",true));
   node.focus();expect(document.activeElement).toBe(node);
   act(()=>{result.current.open(a,documentSha);});
   expect(result.current.visible?.opener).toBe(node);
   const version=result.current.visible!.sequence;close.focus();
   act(()=>result.current.follow(version,b));
   expect(result.current.visible?.opener).toBe(node);expect(result.current.visible?.reference).toEqual(b);
   if(disabled)node.setAttribute("aria-disabled","true");
   act(()=>result.current.dismiss(true));
   expect(document.activeElement).toBe(disabled?fallback:node);
  }finally{svg.remove();fallback.remove();host.remove();}
 });

});
