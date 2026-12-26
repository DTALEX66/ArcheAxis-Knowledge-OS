import type {KeyboardEvent} from "react";

// Edge may scroll a read-only textarea instead of moving its caret. Keep it
// read-only and move by grapheme, leaving copy, select-all and IME keys native.
const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined,{granularity:"grapheme"}) : null;
export function selectReadOnlyText(event:KeyboardEvent<HTMLTextAreaElement>) {
 const area=event.currentTarget;
 if(!area.readOnly || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.metaKey) return;
 const {selectionStart:start,selectionEnd:end,value}=area;
 const backwards=area.selectionDirection==="backward";
 const caret=backwards?start:end;
 let next:number;
 if(event.key==="Home" || event.key==="End"){
  const home=event.key==="Home";
  if(event.ctrlKey) next=home?0:value.length;
  else if(home) next=caret===0?0:value.lastIndexOf("\n",caret-1)+1;
  else {const lineEnd=value.indexOf("\n",caret);next=lineEnd<0?value.length:lineEnd;}
 }else if((event.key==="ArrowLeft" || event.key==="ArrowRight") && !event.ctrlKey && graphemes){
  const left=event.key==="ArrowLeft";
  if(!event.shiftKey && start!==end) next=left?start:end;
  else {
   const g=graphemes.segment(value).containing(left?caret-1:caret);
   next=g?g.index+(left?0:g.segment.length):caret;
  }
 }else return;
 event.preventDefault();
 const anchor=event.shiftKey?(backwards?end:start):next;
 area.setSelectionRange(Math.min(anchor,next),Math.max(anchor,next),next<anchor?"backward":"forward");
 if(next===0)area.scrollTop=0;
 else if(next===value.length)area.scrollTop=area.scrollHeight;
}

export function textareaOriginalRange(text:string,start:number,end:number){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>text.length)throw new Error("invalid displayed selection");
 // Textareas collapse each CRLF pair to one displayed code unit. Don't build
 // an offset table for the entire document on every Shift + Arrow press.
 let from=start,to=end;
 for(let at=text.indexOf("\r\n");at>=0 && at<to;at=text.indexOf("\r\n",at+2)){
  if(at<from)from++;
  to++;
 }
 if(to>text.length)throw new Error("invalid displayed selection");
 const splitsCharacter=(index:number)=>index>0&&index<text.length&&/[\uD800-\uDBFF]/.test(text[index-1])&&/[\uDC00-\uDFFF]/.test(text[index]);
 if(splitsCharacter(from)||splitsCharacter(to))throw new Error("split Unicode character");
 return {start:from,end:to};
}

export function originalTextSelection(bytes:Uint8Array,start:number,end:number){
 const text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
 const encoded=new TextEncoder().encode(text);
 if(encoded.length!==bytes.length||encoded.some((byte,index)=>byte!==bytes[index]))throw new Error("original encoding mismatch");
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>text.length)throw new Error("invalid selection");
 const splits=(at:number)=>at>0&&at<text.length&&/[\uD800-\uDBFF]/.test(text[at-1])&&/[\uDC00-\uDFFF]/.test(text[at]);
 if(splits(start)||splits(end))throw new Error("split Unicode character");
 const begin=new TextEncoder().encode(text.slice(0,start)).length,finish=new TextEncoder().encode(text.slice(0,end)).length;
 return {text,quote:text.slice(start,end),start:begin,end:finish,bytes:bytes.slice(begin,finish)};
}
