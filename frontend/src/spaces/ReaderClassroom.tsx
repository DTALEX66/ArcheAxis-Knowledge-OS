import { Presentation } from "lucide-react";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DocumentDto } from "../api/generated/core-contract";
import { useAaosConfirm } from "../design-system/AaosPrimitives";
import { OpenDesignCoursePath } from "../design-system/OpenDesignCoursePath";

const ScenePanel = lazy(() => import("../components/OpenMaicScenePanel").then(module => ({ default: module.OpenMaicScenePanel })));

// The classroom belongs to Learning. Keep the actual reader route, selection
// and editor mounted until the user returns to this exact document.
export const ClassroomLocation = createContext<((active:boolean)=>void) | null>(null);

export function useReaderClassroom(host:string) {
  const [opened,setOpened] = useState<{host:string; source:DocumentDto} | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const returning = useRef(false);
  const source = opened?.host === host ? opened.source : null;
  useEffect(() => {
    if (opened && opened.host !== host) setOpened(null);
  },[host,opened]);
  useLayoutEffect(() => {
    if (source || !returning.current) return;
    returning.current = false;
    const target = opener.current;
    if (target?.isConnected && !target.closest("[hidden],[inert],[aria-hidden=true]")) target.focus({preventScroll:true});
  },[source]);
  return {
    active: !!source,
    trigger: (doc:DocumentDto,disabled:boolean) => <button type="button" disabled={disabled}
      onClick={event=>{opener.current=event.currentTarget;setOpened({host,source:doc});}}><Presentation size={16} aria-hidden/>此材料的课堂</button>,
    page: source && <ReaderClassroom key={host} source={source} onReturn={()=>{returning.current=true;setOpened(null);}}/>,
  };
}

function ReaderClassroom({source,onReturn}:{source:DocumentDto;onReturn:()=>void}) {
  const [leave,setLeave] = useState<"ready"|"busy"|"dirty">("ready");
  const materialTitle = documentDisplayTitle(source.title);
  const notify = useContext(ClassroomLocation);
  const back = useRef<HTMLButtonElement>(null);
  const confirm = useAaosConfirm();
  useLayoutEffect(()=>{
    notify?.(true);
    back.current?.focus({preventScroll:true});
    return ()=>notify?.(false);
  },[notify]);
  async function close() {
    if (leave==="busy") return;
    if (leave==="dirty" && !await confirm.request({
      title:"离开有未保存内容的课堂？",description:"未保存的手写课件、课件目标、讲解位置、作答和伴学草稿可能丢失。",
      confirmLabel:"离开课堂",cancelLabel:"继续学习",tone:"danger",
    })) return;
    onReturn();
  }
  return <section className="tide-lesson-page" aria-label="此材料的课堂" onKeyDown={event=>{
    if (event.key!=="Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode===229 ||
      !event.currentTarget.contains(event.target as Node) ||
      (event.target as HTMLElement).closest("input,textarea,select,[contenteditable],dialog,[role=dialog],[role=alertdialog]")) return;
    event.stopPropagation();event.preventDefault();void close();
  }}>
    <div className="tide-lesson-origin">
      <OpenDesignCoursePath parent={materialTitle} parentLabel="返回阅读" parentRef={back} current="课堂" detail={`材料 V${source.version} · ${materialTitle}`} onReturn={()=>void close()} disabled={leave==="busy"}/>
    </div>
    <Suspense fallback={<p role="status">正在打开课堂…</p>}>
      <ScenePanel readerSource={source} onLeaveState={setLeave}/>
    </Suspense>
    {confirm.dialog}
  </section>;
}
