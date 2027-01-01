import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import "./content-context.css";

const join=(...parts:(string|undefined)[])=>parts.filter(Boolean).join(" ");

/** Passive explanation stays discoverable without competing with work.
 * Never place errors, needed confirmation, or required action exclusively here. */
export function ContextDisclosure({summary,children,className,announce=false}:{
  summary:string;children:ReactNode;className?:string;announce?:boolean;
}){
  return <details className={join("aaos-content-context",className)}>
    <summary><span role={announce?"status":undefined}>{summary}</span><ChevronDown size={14} aria-hidden/></summary>
    <div className="aaos-content-context-body">{children}</div>
  </details>;
}

/** Use only when the object or task already owns its heading.
 * No duplicate page title, extra landmark, or separate navigation surface. */
export function InlineTaskContext({returnAction,context}:{
  returnAction?:ReactNode;context?:ReactNode;
}){
  return <div className="aaos-inline-task-context">
    {returnAction?<div className="aaos-inline-task-return">{returnAction}</div>:null}
    {context?<div className="aaos-inline-task-content">{context}</div>:null}
  </div>;
}

/** A quiet, text-bearing status or fixed version. Not a dot or color-only code. */
export function ContentMeta({children,className}:{children:ReactNode;className?:string}){
  return <span className={join("aaos-content-meta",className)}>{children}</span>;
}

/** The actual question/content is the primary row; metadata never replaces it.
 * Keep fixed version in the visible and accessible action name. */
export function ContentSummaryRow({primary,secondary,meta,metaLabel,onOpen,className}:{
  primary:string;secondary?:string;meta:string;metaLabel:string;onOpen:()=>void;className?:string;
}){
  const distinctSecondary=secondary?.trim() && secondary.trim()!==primary.trim()?secondary:undefined;
  return <button type="button" className={join("aaos-content-summary-row",className)}
    aria-label={[primary,distinctSecondary,metaLabel].filter(Boolean).join(" · ")} onClick={onOpen}>
    <span className="aaos-content-summary-copy"><strong>{primary}</strong>
      {distinctSecondary?<span className="aaos-content-summary-secondary">{distinctSecondary}</span>:null}
    </span>
    <ContentMeta>{meta}</ContentMeta>
  </button>;
}
