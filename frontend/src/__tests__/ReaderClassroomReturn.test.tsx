import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useReaderClassroom } from "../spaces/ReaderClassroom";
import type { DocumentDto } from "../api/generated/core-contract";

// The child scene is authored test data. The real classroom return hook,
// Radix confirmation, callback, and focus restoration are not mocked.
// Decorative optics do not participate in the guard.
vi.mock("../components/OpenMaicScenePanel",()=>({OpenMaicScenePanel:({onLeaveState}:{onLeaveState:(value:"ready"|"dirty"|"busy")=>void})=>
 <><button onClick={()=>onLeaveState("dirty")}>模拟修改</button><button onClick={()=>onLeaveState("busy")}>模拟写入</button>
 <button onClick={()=>onLeaveState("ready")}>模拟已处理</button></>}));
vi.mock("../design-system/OpticalLayer",()=>({OpticalLayer:()=>null,useLiveNavBackdropSettings:()=>({enabled:false,strength:0})}));
vi.mock("../design-system/NavigationLens",()=>({NavigationLens:()=>null}));
const fixed={document_id:"test-classroom",version:2,title:"物理材料"} as DocumentDto;
function Harness(){
 const room=useReaderClassroom("same-material");
 return <><div hidden={room.active}>{room.trigger(fixed,false)}</div>{room.page}</>;
}
async function open(){
 render(<Harness/>);
 const opener=screen.getByRole("button",{name:"此材料的课堂"});
 fireEvent.click(opener);
 const room=await screen.findByRole("region",{name:"此材料的课堂"});
 const back=within(room).getByRole("button",{name:"返回阅读"});
 await within(room).findByRole("button",{name:"模拟修改"});
 expect(back).toHaveFocus();
 expect(within(room).getByText("材料 V2 · 物理材料")).toBeVisible();
 expect(within(room).queryByRole("navigation",{name:"课堂位置"})).toBeNull();
 return {room,back,opener};
}
it("SYNTHETIC child, real clean return: no false unsaved prompt and focus returns to exact opener",async()=>{
 const {back,opener}=await open();
 fireEvent.click(back);
 await waitFor(()=>expect(screen.queryByRole("region",{name:"此材料的课堂"})).toBeNull());
 expect(screen.queryByRole("alertdialog")).toBeNull();
 expect(opener).toHaveFocus();
});
it("SYNTHETIC child, real dirty return: Cancel preserves classroom; a resolved draft then returns without a false prompt",async()=>{
 const {room,back,opener}=await open();
 fireEvent.click(within(room).getByRole("button",{name:"模拟修改"}));
 fireEvent.click(back);
 const warning=await screen.findByRole("alertdialog");
 fireEvent.click(within(warning).getByRole("button",{name:"继续学习"}));
 await waitFor(()=>expect(screen.queryByRole("alertdialog")).toBeNull());
 expect(screen.getByRole("region",{name:"此材料的课堂"})).toBe(room);
 fireEvent.click(within(room).getByRole("button",{name:"模拟已处理"}));fireEvent.click(back);
 await waitFor(()=>expect(screen.queryByRole("region",{name:"此材料的课堂"})).toBeNull());
 expect(screen.queryByRole("alertdialog")).toBeNull();expect(opener).toHaveFocus();
});
it("SYNTHETIC child, real busy return: cannot bypass pending work",async()=>{
 const {room,back,opener}=await open();
 fireEvent.click(within(room).getByRole("button",{name:"模拟写入"}));
 expect(back).toBeDisabled();fireEvent.click(back);
 expect(screen.getByRole("region",{name:"此材料的课堂"})).toBe(room);
 expect(screen.queryByRole("alertdialog")).toBeNull();
 fireEvent.click(within(room).getByRole("button",{name:"模拟已处理"}));
 expect(back).toBeEnabled();fireEvent.click(back);
 await waitFor(()=>expect(screen.queryByRole("region",{name:"此材料的课堂"})).toBeNull());
 expect(opener).toHaveFocus();
});
