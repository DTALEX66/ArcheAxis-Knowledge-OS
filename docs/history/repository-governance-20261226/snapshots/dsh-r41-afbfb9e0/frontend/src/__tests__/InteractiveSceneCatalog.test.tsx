import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { DocumentSummaryDto } from "../api/generated/core-contract";
import { listInteractiveSceneCandidates } from "../presentation/openMaicSceneReader";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";
import { LearningInteractiveCatalog } from "../spaces/LearningInteractiveCatalog";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
const workspace=vi.hoisted(()=>({status:"ready",server:{workspace_id:"a".repeat(32),restore_epoch:"initial",recovery_requires_confirmation:false}}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>workspace}));
const source={document_id:"material_a",version:1,content_sha256:"c".repeat(64)};
const summary=(id:string):DocumentSummaryDto=>({document_id:id,title:"OpenMAIC candidate · "+id,source_id:null,source_revision:null,version:2,content_sha256:"a".repeat(64)});
const report=(row:DocumentSummaryDto,override:Record<string,unknown>={})=>({document_id:row.document_id,document_version:row.version,document_content_sha256:row.content_sha256,status:"recorded",scene_type:"interactive",source_snapshot:source,...override});
const pack=(rows:unknown[])=>({schema:"archeaxis.openmaic-course-package-projection/v1",document_count:rows.length,renderer_executed:false,rendering_authorized:false,human_review_required:true,scenes:rows});
beforeEach(()=>{bridge.call.mockReset();});
it("lists only exact recorded interactive scene/source pins, not slides, missing sources or changed versions",async()=>{
 const a=summary("diagram"),b=summary("slide"),c=summary("stale"),d=summary("missing_source");
 bridge.call.mockResolvedValue(pack([report(a),report(b,{scene_type:"slide"}),report(c,{document_version:3}),report(d,{source_snapshot:null})]));
 expect(await listInteractiveSceneCandidates([a,b,c,d])).toEqual({scenes:[{scene:{document_id:a.document_id,version:a.version,content_sha256:a.content_sha256},source,title:a.title}],unverified:2});
 expect(bridge.call).toHaveBeenCalledWith("course_openmaic_package_projection",{body:{document_ids:[a.document_id,b.document_id,c.document_id,d.document_id]}});
});
it("rejects batch identity drift instead of displaying other documents",async()=>{
 const a=summary("diagram"),b=summary("other");bridge.call.mockResolvedValue(pack([report(b)]));
 await expect(listInteractiveSceneCandidates([a])).rejects.toThrow();
});
it("preserves the actual candidate after paging fails and opens only the selected fixed scene",async()=>{
 const a=summary("diagram"),onOpen=vi.fn();
 bridge.call.mockImplementation(async(op,p)=>{if(op==="documents_list"){if(p.cursor)throw Error("offline");return {documents:[a],next_cursor:"next",snapshot_count:2};}if(op==="course_openmaic_package_projection")return pack([report(a)]);throw Error(op);});
 render(<LearningInteractiveCatalog onOpen={onOpen}/>);
 const entry=await screen.findByRole("button",{name:"diagram"});
 expect(screen.queryByRole("region",{name:"单摆互动样课"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"查找更多互动课件"}));
 await screen.findByText("课件目录读取失败，保留已读取的记录。");
 await waitFor(()=>expect(entry).not.toBeDisabled());fireEvent.click(entry);
 expect(onOpen).toHaveBeenCalledWith({scene:{document_id:a.document_id,version:a.version,content_sha256:a.content_sha256},source,title:a.title},expect.any(Function));
 expect(bridge.call.mock.calls.every(([op])=>["documents_list","course_openmaic_package_projection"].includes(op))).toBe(true);
});

it("keeps the existing course mounted while an interactive route is pending and invalidates late acceptance",async()=>{
 const a=summary("diagram");bridge.call.mockImplementation(async(op)=>op==="documents_list"?{documents:[a],next_cursor:null,snapshot_count:1}:pack([report(a)]));
 let accepted:()=>void=()=>{},stillCurrent:()=>boolean=()=>false;
 const request=vi.fn((_target:unknown,commit:()=>void,valid:()=>boolean)=>{accepted=commit;stillCurrent=valid;return "pending" as const;});
 render(<LearningLibraryTabs page="07" active onOpenInteractiveScene={request}><textarea aria-label="当前课程草稿" defaultValue="未保存"/></LearningLibraryTabs>);
 const draft=screen.getByRole("textbox",{name:"当前课程草稿"});fireEvent.click(screen.getByRole("tab",{name:"互动课件"}));
 fireEvent.click(await screen.findByRole("button",{name:"diagram"}));expect(stillCurrent()).toBe(true);expect(draft).not.toBeVisible();
 expect(screen.getByRole("tab",{name:"互动课件"})).toHaveAttribute("aria-selected","true");
 fireEvent.click(screen.getByRole("tab",{name:"课程"}));expect(stillCurrent()).toBe(false);accepted();expect(screen.getByRole("textbox",{name:"当前课程草稿"})).toBe(draft);expect(draft).toHaveValue("未保存");
});

it("rejects a repeated document on a later page and keeps the verified first page",async()=>{
 const a=summary("diagram");bridge.call.mockImplementation(async(op,p)=>op==="documents_list"?{documents:[a],next_cursor:p.cursor?null:"next",snapshot_count:2}:pack([report(a)]));
 render(<LearningInteractiveCatalog onOpen={vi.fn()}/>);await screen.findByRole("button",{name:"diagram"});fireEvent.click(screen.getByRole("button",{name:"查找更多互动课件"}));
 await screen.findByText("课件目录读取失败，保留已读取的记录。");expect(screen.getAllByRole("button",{name:"diagram"})).toHaveLength(1);
});
it("revokes a pending selection when paging refreshes the snapshot",async()=>{
 const a=summary("diagram"),onOpen=vi.fn();bridge.call.mockImplementation(async(op)=>op==="documents_list"?{documents:[a],next_cursor:null,snapshot_count:1}:pack([report(a)]));
 render(<LearningInteractiveCatalog onOpen={onOpen}/>);fireEvent.click(await screen.findByRole("button",{name:"diagram"}));const stillCurrent=onOpen.mock.calls[0][1];expect(stillCurrent()).toBe(true);fireEvent.click(screen.getByRole("button",{name:"刷新课件"}));expect(stillCurrent()).toBe(false);
});
