import {useState} from "react";
import {render,screen,fireEvent,waitFor,within} from "@testing-library/react";
import {expect,it} from "vitest";
import {SecondaryRail,RailBranch} from "../design-system/shell";
import {SidebarRailTransportContext} from "../design-system/SidebarRailTransport";
import {useSideglassDock} from "../design-system/useSideglassDock";
function Fixture(){
 const [outlet,setOutlet]=useState<HTMLDivElement|null>(null);
 const [collapsed,setCollapsed]=useState(false),[active,setActive]=useState("a"),[entry,setEntry]=useState("原值");
 const dock=useSideglassDock("peek",collapsed?null:outlet);
 return <SidebarRailTransportContext.Provider value={true}><div ref={dock.bind}>
  <button onClick={()=>setCollapsed(x=>!x)}>切换侧栏</button><button onClick={()=>setActive(x=>x==="a"?"b":"a")}>切换页面</button>
  <button ref={dock.trigger} hidden={!collapsed||!dock.available} aria-controls={dock.controls} onClick={dock.toggle}>目录</button>
  <div data-testid="directory" hidden={collapsed} ref={setOutlet}/>
  <main className="app-center" ref={el=>{if(el)Object.defineProperty(el,"clientWidth",{configurable:true,value:1000});}}>
   {["a","b"].map(key=><div key={key} className="space-view" data-sideglass-active-view={key===active?"true":"false"} hidden={key!==active}>
    <div className="aaos-page-shell" ref={el=>{if(el)Object.defineProperty(el,"clientWidth",{configurable:true,value:1000});}}>
     <div className="aaos-page-rail"><SecondaryRail title={"真目录"+key} items={[{key:"item",label:"业务选择"+key,onSelect:()=>setEntry(key)}]}><RailBranch label={"三级"+key}><button onClick={()=>setEntry("深层"+key)}>打开三级内容{key}</button></RailBranch></SecondaryRail></div>
     <section className="aaos-page-content">实际业务{key}</section>
    </div>
   </div>)}
   <output>{entry}</output>
  </main></div></SidebarRailTransportContext.Provider>;
}
it("moves the one real rail carrier; no second action; routes and drill state belong to source",async()=>{
 render(<Fixture/>);
 const directory=screen.getByTestId("directory");
 const action=await within(directory).findByRole("button",{name:"业务选择a"});
 fireEvent.click(action);expect(screen.getByText("a")).toBeInTheDocument();
 expect(screen.getAllByText("业务选择a")).toHaveLength(1);
 fireEvent.click(within(directory).getByRole("button",{name:"三级a"}));
 const deeper=await within(directory).findByRole("button",{name:"打开三级内容a"});fireEvent.click(deeper);expect(screen.getByText("深层a")).toBeInTheDocument();
 fireEvent.keyDown(deeper,{key:"Escape"});await waitFor(()=>expect(within(directory).getByRole("button",{name:"三级a"})).toHaveFocus());
 fireEvent.click(screen.getByRole("button",{name:"切换侧栏"}));
 await waitFor(()=>expect(directory.contains(action)).toBe(false));
 fireEvent.click(screen.getByRole("button",{name:"目录"}));await waitFor(()=>expect(screen.getByRole("button",{name:"业务选择a"})).toBe(action));
 fireEvent.click(screen.getByRole("button",{name:"切换侧栏"}));await waitFor(()=>expect(directory.contains(action)).toBe(true));
 fireEvent.click(screen.getByRole("button",{name:"切换页面"}));expect(await within(directory).findByRole("button",{name:"业务选择b"})).toBeInTheDocument();expect(directory.contains(action)).toBe(false);
});
