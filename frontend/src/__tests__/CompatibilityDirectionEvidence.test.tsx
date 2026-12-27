import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {afterEach,expect,it} from "vitest";
import {CompatibilityDirectionDirectory} from "../spaces/CompatibilityDirectionDirectory";
import {directionTasks} from "../spaces/capabilityTaskGroups";
import {compatibilityHistoryFor} from "../api/generated/compatibility-history";
afterEach(cleanup);
it("projects every existing direction once with the exact historical state and no invented samples",()=>{
 expect(directionTasks).toHaveLength(185);expect(new Set(directionTasks.map(row=>row.id)).size).toBe(185);
 for(const row of directionTasks){const data=compatibilityHistoryFor(row.id);expect(data?.direction.state).toBe(row.state);if(row.state==="NOT_EXECUTED")expect(data?.direction.samples).toHaveLength(0);}
 expect(directionTasks.reduce((n,row)=>n+(compatibilityHistoryFor(row.id)?.direction.samples.length??0),0)).toBe(152);
});
it("expands one real historical direction, distinguishes versions/loss/sample, and never offers execution",async()=>{
 render(<CompatibilityDirectionDirectory/>);fireEvent.change(screen.getByLabelText("查找软件兼容方向"),{target:{value:"markdown/import"}});
 const row=document.querySelector('[data-direction-id="markdown/import"]') as HTMLElement;
 expect(row).not.toHaveTextContent(/markdown\/import|PARTIAL/);expect(row).toHaveTextContent("历史部分验证 · 当前待核");
 const disclosure=within(row).getByText("查看历史依据与限制");fireEvent.click(disclosure);
 expect(await within(row).findByText("markdown/import",{exact:true})).toBeVisible();expect(within(row).getByText("PARTIAL",{exact:true})).toBeVisible();
 const details=await within(row).findByText("CommonMark 0.31.2");expect(details).toBeVisible();expect(within(row).getAllByText(/Nine selected official examples/).filter(element=>!element.closest("details:not([open])"))).toHaveLength(1);expect(within(row).getByText("历史样本 1")).toBeVisible();
 fireEvent.click(within(row).getByText("历史样本 1"));expect(within(row).getByText(/AAOS release Core, the text.extract worker/)).toBeVisible();expect(within(row).queryByRole("button",{name:/执行|同步|安装/})).toBeNull();
 fireEvent.change(screen.getByLabelText("查找软件兼容方向"),{target:{value:"markdown/incremental_sync"}});const none=document.querySelector('[data-direction-id="markdown/incremental_sync"]') as HTMLElement;expect(none).not.toHaveTextContent(/markdown\/incremental_sync|NOT_EXECUTED/);expect(none).toHaveTextContent("历史未执行");fireEvent.click(within(none).getByText("查看历史依据与限制"));
 expect(await within(none).findByText("markdown/incremental_sync",{exact:true})).toBeVisible();expect(within(none).getByText("NOT_EXECUTED",{exact:true})).toBeVisible();
 expect(await within(none).findByText("未知，尚无运行验证。")).toBeVisible();expect(within(none).queryByText("历史样本 1")).toBeNull();
});
