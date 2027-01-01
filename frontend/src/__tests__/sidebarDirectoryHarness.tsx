import {useState,type ReactNode} from "react";
import {SidebarRailTransportContext} from "../design-system/SidebarRailTransport";
import {useSideglassDock} from "../design-system/useSideglassDock";
/** JSDOM geometry fixture only: real page components and controls are mounted. */
export function SidebarDirectoryHarness({children}:{children:ReactNode}){
 const [outlet,setOutlet]=useState<HTMLDivElement|null>(null),[collapsed,setCollapsed]=useState(false);
 const dock=useSideglassDock("peek",collapsed?null:outlet);
 return <SidebarRailTransportContext.Provider value={true}><div ref={dock.bind}>
 <button onClick={()=>setCollapsed(value=>!value)}>切换主栏</button>
 <button ref={dock.trigger} hidden={!collapsed||!dock.available} aria-controls={dock.controls} onClick={dock.toggle}>真实目录抽屉</button>
 <div data-testid="actual-sidebar-directory" ref={setOutlet} hidden={collapsed}/>
 <main className="app-center" ref={el=>{if(el){Object.defineProperty(el,"clientWidth",{configurable:true,value:1000});for(const frame of el.querySelectorAll(".space-view .aaos-learning-library-tabs,.space-view .stitch-settings-layout"))Object.defineProperty(frame,"clientWidth",{configurable:true,value:1000});}}}>
 <div className="space-view" data-sideglass-active-view="true">{children}</div>
 </main></div></SidebarRailTransportContext.Provider>;
}
