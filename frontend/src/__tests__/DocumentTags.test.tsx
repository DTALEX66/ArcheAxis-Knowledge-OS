import {beforeEach,expect,it,vi} from "vitest";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {chooseRadix} from "../test/chooseRadix";
import {CanonicalLibrarySpace} from "../spaces/CanonicalLibrarySpace";
import {SavedDocumentMetadata,TagNavigation} from "../components/DocumentTags";
import {assertCoreDto,type DocumentDto} from "../api/generated/core-contract";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const summary={document_id:"first",title:"第一篇",version:1,source_id:null,source_revision:null,content_sha256:"a".repeat(64),tags:[{name:"Read/Next",key:"read/next"}],metadata_status:"COMPLETE" as const};
const other={...summary,document_id:"second",title:"第二篇",tags:[{name:"read",key:"read"}]};
beforeEach(()=>{
 bridge.call.mockReset();bridge.call.mockImplementation(async(op:string)=>{
  if(op==="sources_list")return {sources:[]};
  if(op==="documents_list")return {documents:[summary,other,{...summary,document_id:"empty",title:"无标签",tags:[]}],snapshot_count:3,next_cursor:null};
  throw new Error("Unexpected "+op);
 });
});
it("SYNTHETIC typed saved properties remain inert and partial metadata is visible",()=>{
 const onTag=vi.fn();
 const document={...summary,editor_json:{type:"doc",content:[]},text_projection:"",blocks:[],properties:{done:false,count:2,comment:"<script>never()</script>",nested:{keep:true}},metadata_status:"PARTIAL",metadata_issues:["INVALID_TAG"]} as DocumentDto;
 render(<SavedDocumentMetadata document={document} onTag={onTag}/>);
 expect(screen.getByRole("status")).toHaveTextContent("原文保持不变");
 fireEvent.click(screen.getByText("保存版属性（4项）"));
 expect(screen.getByText("false")).toBeVisible();expect(screen.getByText("<script>never()</script>")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"查看标签 Read/Next 的文档"}));expect(onTag).toHaveBeenCalledWith("read/next");
 expect(window.document.querySelector("script")).toBeNull();
});
it("SYNTHETIC metadata contract accepts older producers but rejects malformed tag assertions",()=>{
 expect(()=>assertCoreDto("DocumentSummaryDto",summary)).not.toThrow();
 for(const value of [null,["tag"],[{name:"tag",key:7}]])expect(()=>assertCoreDto("DocumentSummaryDto",{...summary,tags:value})).toThrow();
 expect(()=>assertCoreDto("DocumentSummaryDto",{...summary,metadata_status:"PASS"})).toThrow();
});
it("SYNTHETIC tag semantics include child tags, use Core keys and open the saved document ID",async()=>{
 const open=vi.fn();render(<CanonicalLibrarySpace purpose="library" onOpenDocument={open}/>);
 await screen.findByRole("button",{name:"打开文档 无标签"});
 fireEvent.change(screen.getByRole("searchbox",{name:"按标签筛选，包含下级标签"}),{target:{value:"#READ"}});
 expect(screen.getByRole("button",{name:"打开文档 第一篇"})).toBeVisible();
 expect(screen.getByRole("button",{name:"打开文档 第二篇"})).toBeVisible();
 expect(screen.queryByRole("button",{name:"打开文档 无标签"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"筛选标签 Read/Next，1篇已加载文档"}));
 expect(screen.queryByRole("button",{name:"打开文档 第二篇"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"打开文档 第一篇"}));expect(open).toHaveBeenCalledWith("first");
 expect(bridge.call.mock.calls.every(([op])=>["documents_list","sources_list"].includes(op))).toBe(true);
});
it("SYNTHETIC missing or partial metadata stays unknown and does not assert an empty tag library",async()=>{
 bridge.call.mockImplementation(async(op:string)=>op==="sources_list"?{sources:[]}:{documents:[{document_id:"old",title:"旧文档",version:1,source_id:null,source_revision:null,content_sha256:"b".repeat(64)}],snapshot_count:1,next_cursor:null});
 render(<CanonicalLibrarySpace purpose="library"/>);await screen.findByRole("button",{name:"打开文档 旧文档"});
 fireEvent.change(screen.getByRole("searchbox",{name:"按标签筛选，包含下级标签"}),{target:{value:"missing"}});
 expect(screen.getByText("部分已加载文档的标签信息未知或不完整；当前结果不能证明全库没有此标签。")).toBeVisible();
 expect(screen.queryByText("已加载文档中没有匹配标签。")).toBeNull();
});
it("SYNTHETIC combined title and tag filters do not claim an existing tag is missing",async()=>{
 render(<CanonicalLibrarySpace purpose="library"/>);await screen.findByRole("button",{name:"打开文档 第一篇"});
 fireEvent.change(screen.getByRole("searchbox",{name:"按标签筛选，包含下级标签"}),{target:{value:"read"}});
 fireEvent.change(screen.getByRole("searchbox",{name:"筛选已加载文档标题与来源"}),{target:{value:"无此标题"}});
 expect(screen.getByText("已加载文档中没有同时匹配当前筛选的内容。")).toBeVisible();
 expect(screen.queryByText("已加载文档中没有匹配标签。")).toBeNull();
});
it("SYNTHETIC cursor pagination and refresh use the saved version metadata",async()=>{
 bridge.call.mockImplementation(async(op:string,p?:{cursor?:string})=>op==="sources_list"?{sources:[]}:p?.cursor?{documents:[other],snapshot_count:2,next_cursor:null}:{documents:[summary],snapshot_count:2,next_cursor:"two"});
 render(<CanonicalLibrarySpace purpose="library"/>);await screen.findByRole("button",{name:"打开文档 第一篇"});
 fireEvent.change(screen.getByRole("searchbox",{name:"按标签筛选，包含下级标签"}),{target:{value:"read"}});
 fireEvent.click(screen.getByRole("button",{name:"加载更多文档"}));await screen.findByRole("button",{name:"打开文档 第二篇"});
 bridge.call.mockImplementation(async(op:string)=>op==="sources_list"?{sources:[]}:{documents:[{...summary,version:2,tags:[]}],snapshot_count:1,next_cursor:null});
 fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));
 await waitFor(()=>expect(screen.queryByRole("button",{name:"打开文档 第一篇"})).toBeNull());
 expect(screen.getByText("已加载文档中没有匹配标签。")).toBeVisible();
});
it("SYNTHETIC tag navigation sorts by distinct document count and preserves the selected Core key",async()=>{
 const onChange=vi.fn();
 render(<TagNavigation documents={[summary,{...other,tags:[{name:"Work",key:"work"},{name:"Work/Next",key:"work/next"}]},{...other,document_id:"third",tags:[{name:"Work/Next",key:"work/next"}]}]} value="" onChange={onChange}/>);
 await chooseRadix(screen.getByRole("combobox",{name:"标签排序方式"}),"按文档数量");
 const buttons=screen.getAllByRole("button",{name:/^筛选标签 /});
 expect(buttons[0]).toHaveAccessibleName("筛选标签 Work，2篇已加载文档");
 expect(buttons[1]).toHaveAccessibleName("筛选标签 Work/Next，2篇已加载文档");
 fireEvent.click(buttons[0]);expect(onChange).toHaveBeenCalledWith("work");
 expect(screen.getByText(/父级计数包含下级/)).toBeVisible();
});
it("SYNTHETIC hierarchical tag branches collapse independently of filtering and can return to flat view",async()=>{
 const onChange=vi.fn();
 const {rerender}=render(<TagNavigation documents={[summary,other]} value="read/next" onChange={onChange}/>);
 await chooseRadix(screen.getByRole("combobox",{name:"标签显示方式"}),"层级显示");
 const branch=screen.getByRole("button",{name:"收起 Read 的下级标签"});
 expect(branch).toHaveAttribute("aria-expanded","true");
 expect(screen.getByRole("button",{name:"筛选标签 Read/Next，1篇已加载文档"})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(branch);expect(screen.queryByRole("button",{name:"筛选标签 Read/Next，1篇已加载文档"})).toBeNull();
 expect(onChange).not.toHaveBeenCalled();
 await chooseRadix(screen.getByRole("combobox",{name:"标签显示方式"}),"平面显示");
 expect(screen.getByRole("button",{name:"筛选标签 Read/Next，1篇已加载文档"})).toBeVisible();
 rerender(<TagNavigation documents={[{...summary,tags:[],metadata_status:"PARTIAL"}]} value="read/next" onChange={onChange}/>);
 expect(screen.queryByRole("button",{name:/^筛选标签 /})).toBeNull();
 expect(screen.getByText(/当前结果不能证明全库没有此标签/)).toBeVisible();
});

it("does not infer authorship for saved course records or show empty tag settings",async()=>{
 const course={...summary,title:"地质勘探 · 课堂位置",tags:[]};
 bridge.call.mockImplementation(async(op:string)=>op==="sources_list"?{sources:[]}:{documents:[course],snapshot_count:1,next_cursor:null});
 render(<CanonicalLibrarySpace purpose="library"/>);
 await screen.findByRole("button",{name:"打开文档 地质勘探 · 课堂位置"});
 expect(screen.queryByText("原创笔记")).toBeNull();
 expect(screen.queryByRole("combobox",{name:"标签排序方式"})).toBeNull();
 const independent=screen.getByRole("button",{name:"独立文档"});
 expect(independent).toBeVisible();
 fireEvent.click(independent);
 expect(independent).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("button",{name:"打开文档 地质勘探 · 课堂位置"})).toBeVisible();
 expect(screen.queryByText("原创笔记")).toBeNull();
});

it("can clear title, source and tag together without refreshing or moving to a new page",async()=>{
 render(<CanonicalLibrarySpace purpose="library"/>);
 await screen.findByRole("button",{name:"打开文档 第一篇"});
 const search=screen.getByRole("searchbox",{name:"筛选已加载文档标题与来源"});
 fireEvent.change(search,{target:{value:"第二"}});
 fireEvent.click(screen.getByRole("button",{name:"筛选标签 Read/Next，1篇已加载文档"}));
 fireEvent.click(screen.getByRole("button",{name:"关联原件"}));
 expect(screen.getByText("匹配 0 / 已加载 3 篇")).toBeVisible();
 const requests=bridge.call.mock.calls.length;
 fireEvent.click(screen.getByRole("button",{name:"清除全部筛选"}));
 expect(search).toHaveValue("");
 expect(search).toHaveFocus();
 expect(screen.getByRole("button",{name:"全部内容"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("searchbox",{name:"按标签筛选，包含下级标签"})).toHaveValue("");
 expect(screen.getAllByRole("button",{name:/^打开文档 /})).toHaveLength(3);
 expect(bridge.call).toHaveBeenCalledTimes(requests);
});

it("SYNTHETIC library review filter uses real Radix options without rereading or writing and keeps search",async()=>{
 const first={source_id:"source-first",source_revision:"1".repeat(64),sha256:"1".repeat(64),original_name:"第一原件.srt",imported_at:"2026-12-25"};
 const second={...first,source_id:"source-second",source_revision:"2".repeat(64),sha256:"2".repeat(64),original_name:"第二原件.srt"};
 const baseline=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation((op:string,...args:unknown[])=>op==="sources_list"?Promise.resolve({sources:[first,second]}):baseline(op,...args));
 const readSource=vi.fn(()=>true);
 render(<CanonicalLibrarySpace purpose="library" onReadSource={readSource}/>);
 await screen.findByRole("button",{name:"打开文档 第一篇"});
 const search=screen.getByRole("searchbox",{name:"筛选已加载文档标题与来源"});
 const trigger=screen.getByRole("combobox",{name:"原件核对状态"});
 expect(trigger).toHaveTextContent("全部状态");
 fireEvent.change(search,{target:{value:"第一"}});
 fireEvent.click(screen.getByRole("button",{name:"筛选标签 Read/Next，1篇已加载文档"}));
 fireEvent.click(screen.getByRole("button",{name:"关联原件"}));
 const requests=bridge.call.mock.calls.length;
 trigger.focus();fireEvent.keyDown(trigger,{key:"ArrowDown"});
 const list=await screen.findByRole("listbox");
 expect(within(list).getAllByRole("option")).toHaveLength(4);
 expect(within(list).getByRole("option",{name:"待核对"})).toBeVisible();
 expect(within(list).getByRole("option",{name:"对比中"})).toBeVisible();
 expect(within(list).getByRole("option",{name:"已核对"})).toBeVisible();
 fireEvent.keyDown(within(list).getByRole("option",{name:"全部状态"}),{key:"Escape"});
 await waitFor(()=>expect(trigger).toHaveFocus());expect(trigger).toHaveTextContent("全部状态");
 await chooseRadix(trigger,"待核对");
 expect(search).toHaveValue("第一");
 expect(screen.getByRole("button",{name:"全部内容"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("searchbox",{name:"按标签筛选，包含下级标签"})).toHaveValue("");
 expect(screen.queryByRole("button",{name:"打开文档 第一篇"})).toBeNull();
 expect(screen.getByRole("button",{name:"打开原件 第一原件.srt · 111111111111"})).toBeVisible();
 expect(screen.queryByRole("button",{name:"打开原件 第二原件.srt · 222222222222"})).toBeNull();
 await chooseRadix(trigger,"已核对");
 expect(screen.queryByRole("button",{name:"打开原件 第一原件.srt · 111111111111"})).toBeNull();
 expect(readSource).not.toHaveBeenCalled();
 await chooseRadix(trigger,"全部状态");
 expect(screen.getByRole("button",{name:"打开文档 第一篇"})).toBeVisible();
 expect(screen.queryByRole("button",{name:"打开文档 第二篇"})).toBeNull();
 expect(bridge.call).toHaveBeenCalledTimes(requests);
 fireEvent.click(screen.getByRole("button",{name:"打开原件 第一原件.srt · 111111111111"}));
 expect(readSource).toHaveBeenCalledWith({source_id:first.source_id,source_revision:first.source_revision,sha256:first.sha256});
});

it("independent capture and knowledge lookup do not require a course",async()=>{
 const toggle=vi.fn();render(<CanonicalLibrarySpace purpose="library" knowledgeLedger={{expanded:false,onToggle:toggle,panel:null}}/>);
 await screen.findByRole("button",{name:"打开文档 第一篇"});
 expect(screen.getByRole("button",{name:"新建笔记"})).toBeEnabled();
 expect(screen.getByText(/灵感、经验或阶段成果可直接新建笔记，不要求导入原件或创建课程/)).toBeVisible();
 expect(screen.queryByText(/建课用的已接纳知识/)).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"浏览知识账本"}));expect(toggle).toHaveBeenCalledOnce();
 expect(bridge.call.mock.calls.every(([op])=>["documents_list","sources_list"].includes(op))).toBe(true);
});
