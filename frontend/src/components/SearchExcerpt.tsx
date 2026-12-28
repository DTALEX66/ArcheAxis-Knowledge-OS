import { useId, useLayoutEffect, useRef, useState } from "react";

/** Display only the excerpt actually returned by Core. Measure wrapping rather
 * than guessing the length of Chinese, Latin and mixed-script lines. */
export function SearchExcerpt({text, term, title, expanded, toggle}:{
  text:string; term:string; title:string; expanded:boolean; toggle:()=>void;
}) {
  const id=useId();
  const line=useRef<HTMLParagraphElement>(null);
  const [clipped,setClipped]=useState(false);
  useLayoutEffect(()=>{
    const el=line.current;
    if (!el || expanded) return;
    const check=()=>setClipped(el.scrollHeight>el.clientHeight+1);
    check();
    if (typeof ResizeObserver==="undefined") return;
    const observer=new ResizeObserver(check);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[expanded,text]);
  const start=term ? text.indexOf(term) : -1;
  return <div className="home-excerpt">
    <p id={id} ref={line} data-expanded={expanded}>{start<0 ? text :
      <>{text.slice(0,start)}<mark>{term}</mark>{text.slice(start+term.length)}</>}</p>
    {(clipped || expanded) && <button type="button" aria-expanded={expanded} aria-controls={id}
      aria-label={(expanded ? "收起摘要 · " : "展开摘要 · ")+title} onClick={toggle}>
      {expanded ? "收起摘要" : "展开摘要"}
    </button>}
  </div>;
}
