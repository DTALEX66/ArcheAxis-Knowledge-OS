import { type Ref } from "react";
import { ArrowLeft } from "lucide-react";
import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbPage, BreadcrumbSeparator } from "./vendor/open-design-ui/Breadcrumb";
import "./OpenDesignCoursePath.css";

type CoursePathProps = { parent: string; current: string; detail?: string; onReturn: () => void; disabled?: boolean; parentRef?: Ref<HTMLButtonElement>; parentLabel?: string; returnToLibrary?: () => void; returnToResources?: () => void };
/** Real existing return callbacks remain authoritative; no hash or state mutation here. */
export function OpenDesignCoursePath({parent,current,detail,onReturn,disabled,parentRef,parentLabel,returnToLibrary,returnToResources}:CoursePathProps) {
  return <Breadcrumb className="aaos-course-path" aria-label="课堂位置" data-root-action={returnToLibrary?"true":undefined}>
    <BreadcrumbList>
      <BreadcrumbItem>{returnToResources || returnToLibrary
        ? <button type="button" className="aaos-course-path-parent" onClick={returnToResources ?? returnToLibrary}
            disabled={returnToResources ? disabled : undefined}>
            <ArrowLeft size={15} aria-hidden="true"/>{returnToResources ? "返回我的资源" : "返回学习库"}
          </button>
        : <span>学习库</span>}</BreadcrumbItem>
      <BreadcrumbSeparator/>
      <BreadcrumbItem><button type="button" className="aaos-course-path-parent" ref={parentRef} aria-label={parentLabel} onClick={onReturn} disabled={disabled}>{parentLabel?<ArrowLeft size={15} aria-hidden="true"/>:null}{parentLabel??parent}</button></BreadcrumbItem>
      <BreadcrumbSeparator/>
      <BreadcrumbItem><BreadcrumbPage title={detail}>{current}{detail?<small>{detail}</small>:null}</BreadcrumbPage></BreadcrumbItem>
    </BreadcrumbList>
  </Breadcrumb>;
}
