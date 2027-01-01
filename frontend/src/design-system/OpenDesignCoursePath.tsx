import { type Ref } from "react";
import { ArrowLeft } from "lucide-react";
import { ContentMeta, InlineTaskContext } from "./ContentContext";
import "./OpenDesignCoursePath.css";

type CoursePathProps = { parent: string; current: string; detail?: string; onReturn: () => void; disabled?: boolean; parentRef?: Ref<HTMLButtonElement>; parentLabel?: string; returnToLibrary?: () => void; returnToResources?: () => void };
/** A classroom already has an object title and a retained navigation rail.
 * Keep its distinct real return destinations, not a third-level breadcrumb.
 * Existing host callbacks remain authoritative; no browser history or guard here. */
export function OpenDesignCoursePath({parent,current,detail,onReturn,disabled,parentRef,parentLabel,returnToLibrary,returnToResources}:CoursePathProps) {
  return <div className="aaos-course-path" role="group" aria-label="课堂位置" data-root-action={returnToLibrary?"true":undefined}>
    <InlineTaskContext returnAction={<>
      <button type="button" className="aaos-course-path-parent tide-parent-return" ref={parentRef} aria-label={parentLabel}
        onClick={onReturn} disabled={disabled}><ArrowLeft size={15} aria-hidden="true"/>{parentLabel??parent}</button>
      {returnToResources || returnToLibrary ? <button type="button" className="aaos-course-path-parent tide-parent-return"
        onClick={returnToResources ?? returnToLibrary} disabled={returnToResources ? disabled : undefined}>
        <ArrowLeft size={15} aria-hidden="true"/>{returnToResources ? "返回我的资源" : "返回学习库"}
      </button>:null}
    </>} context={<div className="aaos-course-current" data-course-current>
      <ContentMeta>{current}</ContentMeta>{detail?<span className="aaos-course-fixed-detail">{detail}</span>:null}
    </div>}/>
  </div>;
}
