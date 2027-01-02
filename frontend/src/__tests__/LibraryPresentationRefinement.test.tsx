import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { futureHostFixture, HOST_FIXTURE_SCOPE } from "../test/futureHostFixture";
import { describe, expect, it, vi } from "vitest";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
import { Organization } from "../spaces/ResourceInspector";
import { orderLoadedLibrary } from "../presentation/libraryTitleOrder";
import { coreCommand } from "../api/core";
import type { ResourceItem } from "../api/personalResources";

vi.mock("../api/core", () => ({ coreCommand: vi.fn() }));
vi.mock("../templates/TemplateWorkspace", () => ({ TemplateLauncher: () => null }));
vi.mock("../components/FolderIngest", () => ({ FolderIngest: () => null }));

const digest = "a".repeat(64);
const scope={workspace_id:HOST_FIXTURE_SCOPE.workspaceId,restore_epoch:HOST_FIXTURE_SCOPE.restoreEpoch};
const doc = (id: string, title: string) => ({
  document_id: id, source_id: null, source_revision: null, title, version: 1,
  content_sha256: digest, tags: [{name:"调研",key:"调研"}], metadata_status:"COMPLETE"
});

describe("P02 production business controls", () => {
  it("puts the existing scope and graph in the business area and opens the exact inspected version", async () => {
    const host=await futureHostFixture();
    vi.mocked(coreCommand).mockImplementation(async operation => {
      if (operation === "ui_state_read") return scope as never;
      if (operation === "sources_list") return {sources: []} as never;
      return {documents:[doc("actual-a","Alpha"),doc("actual-b","Beta")],next_cursor:null,snapshot_count:2} as never;
    });
    const inspect=vi.fn(), visit=vi.fn(), open=vi.fn();
    const {container}=render(host.wrap(<CanonicalLibrarySpace purpose="library" onInspect={inspect} onLibraryView={visit} onOpenListedDocument={open} />));
    const business=container.querySelector(".sideglass-library-body")!;
    const filters=within(business as HTMLElement).getByRole("group",{name:"内容筛选"});
    expect(container.querySelector(".stitch-library-browser > .tide-section-rail")).toBeNull();
    const navigation=screen.getByRole("navigation",{name:"资料导航"});
    expect(navigation).not.toContainElement(filters);
    expect(within(navigation).queryByText("保存版标签")).not.toBeInTheDocument();
    expect(within(filters).getByRole("button",{name:"全部原件"})).toBeInTheDocument();
    const two=await screen.findByRole("button",{name:"查看文档详情 Beta"});
    expect(within(filters).getByText("保存版标签")).toBeInTheDocument();
    fireEvent.click(two);
    await waitFor(()=>expect(inspect).toHaveBeenLastCalledWith(expect.objectContaining({
      title:"Beta",material:expect.objectContaining({documentId:"actual-b",version:1,digest}),
      identityDetails:expect.objectContaining({document_id:"actual-b",version:1,content_sha256:digest})
    }),{reveal:true}));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(within(filters).getByRole("button",{name:"关系图谱"}));
    fireEvent.click(within(filters).getByRole("button",{name:"我的资源（收藏与排序）"}));
    expect(visit.mock.calls).toEqual([["04"],["23"]]);
    fireEvent.click(screen.getByRole("button",{name:"打开文档 Alpha"}));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({document_id:"actual-a",version:1,content_sha256:digest}),undefined);
  });

  it("inspects an explicitly selected fixed original without opening it or changing the reading position", async () => {
    const host=await futureHostFixture();
    const source={source_id:"src_fixture_original",source_revision:digest,sha256:digest,original_name:"原件.txt",imported_at:"2026-12-31T00:00:00Z"};
    vi.mocked(coreCommand).mockImplementation(async operation => {
      if (operation === "ui_state_read") return scope as never;
      if (operation === "sources_list") return {sources:[source]} as never;
      return {documents:[],next_cursor:null,snapshot_count:0} as never;
    });
    const inspect=vi.fn(), read=vi.fn(()=>true);
    render(host.wrap(<CanonicalLibrarySpace purpose="library" onInspect={inspect} onReadSource={read}/>));
    fireEvent.click(await screen.findByRole("button",{name:/查看原件详情 原件.txt/}));
    await waitFor(()=>expect(inspect).toHaveBeenLastCalledWith(expect.objectContaining({
      title:"原件.txt", rawSha256:digest,
      identityDetails:{source_id:source.source_id,source_revision:digest,raw_sha256:digest}
    }),{reveal:true}));
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["scope","unavailable","version","digest","source"] as const)("rejects %s changes before opening title details", async kind=>{
    const host=await futureHostFixture();
    const inspect=vi.fn(),open=vi.fn(),read=vi.fn(()=>true);
    const row={...doc("fixed","已保存"),...(kind==="version"?{version:0}:kind==="digest"?{content_sha256:""}:{})};
    const original={source_id:"src_fixture",original_name:"旧原件.txt",source_revision:digest,sha256:"b".repeat(64)};
    vi.mocked(coreCommand).mockImplementation(async op=>{
      if (op==="ui_state_read") {
        if(kind==="unavailable")throw new Error("unavailable");
        return {...scope,restore_epoch:kind==="scope"?"restored":scope.restore_epoch} as never;
      }
      if (op==="sources_list")return {sources:[original]} as never;
      if (op==="documents_list")return {documents:[row],next_cursor:null,snapshot_count:1} as never;
      throw new Error("unexpected operation "+op);
    });
    render(host.wrap(<CanonicalLibrarySpace purpose="library" onInspect={inspect} onReadSource={read} onOpenListedDocument={open}/>));
    fireEvent.click(await screen.findByRole("button",{name:kind==="source"?/查看原件详情 旧原件/:/查看文档详情 已保存/}));
    expect(await screen.findByText(/未打开详情/)).toBeVisible();
    expect(inspect).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("sorts only the loaded row titles without mutating them, changing identities or reversing equal-title rows", () => {
    const items=[doc("b","Beta"),doc("z","Alpha 10"),doc("a","Alpha 2"),doc("same","Alpha 2")];
    expect(orderLoadedLibrary(items,"listed",item=>item.title)).toBe(items);
    expect(orderLoadedLibrary(items,"title_asc",item=>item.title).map(item=>item.document_id)).toEqual(["a","same","z","b"]);
    expect(orderLoadedLibrary(items,"title_desc",item=>item.title).map(item=>item.document_id)).toEqual(["b","z","a","same"]);
    expect(items.map(item=>item.document_id)).toEqual(["b","z","a","same"]);
  });

  it("makes removal from a collection an explicit secondary operation on a fixed reference, not a deletion or property value", () => {
    const pin={kind:"document",id:"actual-a",revision:"1:"+digest};
    const item={pin,collections:["研究"],permissions:{read:true,organize:true}} as ResourceItem;
    const save=vi.fn(async()=>true);
    render(<Organization item={item} collections={[]} writing={false} save={save}/>);
    const remove=screen.getByRole("button",{name:"移出集合“研究”"});
    expect(remove).toHaveTextContent("移出集合");
    expect(screen.getByText("研究")).not.toBe(remove);
    fireEvent.click(remove);
    expect(save).toHaveBeenCalledWith({action:"collection_remove",name:"研究",pin});
  });

  it("keeps a readable, non-organizable reference in its collection, including on form submit", () => {
    const item={pin:{kind:"document",id:"readonly",revision:"1:"+digest},collections:["研究"],permissions:{read:true,organize:false}} as ResourceItem;
    const save=vi.fn(async()=>true);
    const {container}=render(<Organization item={item} collections={[]} writing={false} save={save}/>);
    const remove=screen.getByRole("button",{name:"移出集合“研究”"});
    expect(remove).toBeDisabled();
    fireEvent.click(remove);
    fireEvent.change(screen.getByPlaceholderText("例如，品牌研究"),{target:{value:"新集合"}});
    expect(screen.getByRole("button",{name:"加入集合"})).toBeDisabled();
    fireEvent.submit(container.querySelector("form")!);
    expect(save).not.toHaveBeenCalled();
  });
});
