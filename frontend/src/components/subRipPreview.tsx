import { useMemo, useState, type Ref, type ReactNode } from "react";
import { timeLabel } from "../presentation/subtitleLocation";

// The Core serves SubRip as application/x-subrip. Show the complete verified
// original as inert text. Conversion and time anchors remain separate actions.
export function readSubRip(bytes: Uint8Array): {text:string} | {error:string} {
  if (bytes.byteLength > 1024 * 1024) return {error:"字幕超过 1 MiB，无法直接预览。原件已保留。"};
  let text: string;
  try {
    text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
  } catch {
    return {error:"无法按 UTF-8 读取字幕。原件已保留，请将副本另存为 UTF-8 后导入。"};
  }
  for (const char of text) {
    const code = char.charCodeAt(0);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) {
      return {error:"字幕中包含二进制控制字符，无法直接预览。原件已保留。"};
    }
  }
  return {text};
}

export function subRipPreview(bytes: Uint8Array, ref: Ref<HTMLPreElement> | undefined, alongside: boolean) {
  const decoded = readSubRip(bytes);
  if ("error" in decoded) return <p>{decoded.error}</p>;
  return <pre ref={ref} data-subtitles tabIndex={alongside ? 0 : -1} aria-label={alongside ? "并排原件正文" : "原件正文"}>{decoded.text}</pre>;
}

type Cue = { start:number; end:number; label:string; text:string };
type Selection = {index:number; label:string; quote:string};

// A read-only projection. Never use parsed line numbers or text to create a Core locator.
function milliseconds(stamp:string) {
  const [hours,minutes,seconds,ms]=stamp.split(/[:,.]/).map(Number);
  return ((hours*60+minutes)*60+seconds)*1000+ms;
}

export function subRipRows(text:string):Cue[] | null {
  const lines=text.replace(/\r\n?/g,"\n").split("\n");
  while (lines.at(-1)==="") lines.pop();
  const blocks=lines.join("\n").split(/\n[ \t]*\n+/);
  const cues:Cue[]=[];
  for (const block of blocks) {
    const [number,range,...body]=block.split("\n");
    const timing=/^(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})[ \t]+-->[ \t]+(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})$/.exec(range?.trim());
    if (!timing || number.trim()!==String(cues.length+1) || !body.join("").trim() || body.some(line=>line.includes("-->"))) return null;
    const start=milliseconds(timing[1]),end=milliseconds(timing[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end<=start) return null;
    cues.push({start,end,label:timeLabel(start)+" – "+timeLabel(end),text:body.join("\n")});
  }
  return cues;
}

function CueDistribution({cues}:{cues:Cue[]}) {
  const duration=cues.reduce((max,cue)=>Math.max(max,cue.end),1);
  // Pack overlapping intervals into one visual track. Exact timestamps stay in the rows.
  const segments:{start:number;end:number}[]=[];
  for (const {start,end} of [...cues].sort((a,b)=>a.start-b.start)) {
    const previous=segments.at(-1);
    if (previous && start<=previous.end) previous.end=Math.max(previous.end,end);
    else segments.push({start,end});
  }
  // Clamp centres at both edges before testing label spacing (minimum track width 784px).
  const points=cues.map(cue=>Math.min(93,Math.max(7,(cue.start+cue.end)*50/duration)));
  const labels=cues.length<=5 && cues.every((cue,i)=>
    cue.start%1000===0 && cue.end%1000===0 && cue.end<3600000 &&
    (!i || points[i]-points[i-1]>=15));
  return <div className="cue-distribution" aria-hidden="true">
    <div className={labels?"cue-stamps":undefined}>
      {labels && cues.map((cue,i)=><span key={i} style={{left:points[i]+"%"}}>
        {shortTime(cue.start)}–{shortTime(cue.end)}
      </span>)}
      <span>00:00</span><span>{shortTime(duration)}</span>
    </div>
    <div>{segments.map(({start,end})=><i key={start} style={{left:100*start/duration+"%",width:100*(end-start)/duration+"%"}}/>)}</div>
  </div>;
}

export function shortTime(ms:number) {
  return timeLabel(ms).replace(/^00:/,"").replace(/\.000$/,"");
}

export function SubRipReader({bytes,selected,target,original,actions,fallback}:{
  bytes:Uint8Array; selected:Selection|null; target:Ref<HTMLElement>; original:ReactNode;
  actions:ReactNode; fallback:ReactNode;
}) {
  const rows=useMemo(()=>{
    const decoded=readSubRip(bytes);
    return "text" in decoded?subRipRows(decoded.text):null;
  },[bytes]);
  // A new verified selection always returns from the raw view to its marked text.
  const [rawFor,setRawFor]=useState<Selection|null|undefined>(undefined);
  const raw=rawFor===selected;
  const current=selected && rows?.[selected.index];
  if (!rows || (selected && (current?.label!==selected.label || current.text!==selected.quote))) {
    return <>{fallback}{original}</>;
  }
  return <div className="cue-reader">
    <div className="cue-views" role="group" aria-label="字幕显示方式">
      <button type="button" aria-pressed={!raw} onClick={()=>setRawFor(undefined)}>字幕阅读</button>
      <button type="button" aria-pressed={raw} onClick={()=>setRawFor(selected)}>原始文本</button>
    </div>
    <div hidden={!raw}>{original}</div>
    {!raw && <>
      <CueDistribution cues={rows}/>
      <div aria-label="字幕正文" role="list">
        {rows.map((cue,i)=>{
          const active=i===selected?.index;
          const stamp=shortTime(cue.start)+" – "+shortTime(cue.end);
          return <div role="listitem" key={i}>
            <section className="cue-line" ref={active?target:undefined} tabIndex={active?-1:undefined}
              aria-label={active?"已定位字幕段":undefined}>
              <span className="cue-number">{i+1}</span>
              <span className="cue-time" title={cue.label}>
                <span className="cue-exact">字幕 {i+1} · {cue.label}</span>
                <span aria-hidden="true">{stamp}</span>
              </span>
              {active?<mark>{cue.text}</mark>:<span className="cue-text">{cue.text}</span>}
              {active && actions}
            </section>
          </div>;
        })}
      </div>
    </>}
  </div>;
}
