import {describe,expect,it} from "vitest";
import {originalTextSelection,textareaOriginalRange} from "../presentation/originalTextSelection";
describe("immutable UTF-8 original selection",()=>{
 it("maps each displayed span across consecutive mixed newlines and rejects out-of-bounds offsets",()=>{
  const units=["甲","\r\n","\r\n","\r","乙","\n","\r\n","末"],text=units.join("");
  for(let start=0;start<units.length;start++)for(let end=start+1;end<=units.length;end++){
   const range=textareaOriginalRange(text,start,end);
   expect(text.slice(range.start,range.end)).toBe(units.slice(start,end).join(""));
  }
  expect(()=>textareaOriginalRange(text,0,units.length+1)).toThrow();
 });
 it("maps Chinese and non-BMP characters to exact bytes without normalizing CRLF or BOM",()=>{
  const text="\uFEFF甲\r\n😀乙",bytes=new TextEncoder().encode(text),start=text.indexOf("😀");
  const selected=originalTextSelection(bytes,start,start+2);
  expect(selected.start).toBe(8);expect(selected.end).toBe(12);expect(selected.quote).toBe("😀");expect(Array.from(selected.bytes)).toEqual(Array.from(new TextEncoder().encode("😀")));
 });
 it("rejects partial surrogate, empty range and invalid UTF-8",()=>{
  const bytes=new TextEncoder().encode("甲😀乙");
  for(const [start,end] of [[1,2],[2,3],[0,0],[-1,2],[0,99]])expect(()=>originalTextSelection(bytes,start,end)).toThrow();
  expect(()=>originalTextSelection(new Uint8Array([255]),0,1)).toThrow();
 });
});
