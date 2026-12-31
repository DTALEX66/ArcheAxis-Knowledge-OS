import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
import { CanonicalKnowledgeSpace } from "../spaces/CanonicalKnowledgeSpace";

const api=vi.hoisted(()=>({coreCommand:vi.fn(),listKnowledgeLedger:vi.fn()}));
vi.mock("../api/core",()=>api);

it.each([false,true])("SIMULATED missing library purpose stays on P02 after the list settles, failed=%s", async failed=>{
  api.coreCommand.mockImplementation(async(operation:string)=>{
    if(operation==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
    if(operation==="sources_list"&&!failed)return {sources:[]};
    throw new Error(operation);
  });
  const {container}=render(<CanonicalLibrarySpace/>);
  const library=screen.getByRole("region",{name:"知识库文档视图"});
  expect(library).toHaveAttribute("data-stitch-library","library");
  expect(within(library).getByRole("searchbox",{name:"筛选已加载文档标题与来源"})).toBeInTheDocument();
  if(failed)expect(await within(library).findByText("读取未确认")).toBeVisible();
  else expect(await within(library).findByText("已加载 0 篇")).toBeVisible();
  expect(container.querySelector('.canonical-library, .content-import, input[type="file"]')).toBeNull();
  expect(screen.queryByRole("navigation",{name:"保留原件"})).toBeNull();
});

it("SIMULATED standalone knowledge opens the real ledger without the archived reader", async()=>{
  api.listKnowledgeLedger.mockResolvedValue({items:[],next_cursor:null,snapshot_count:0});
  const {container}=render(<CanonicalKnowledgeSpace/>);
  const ledger=screen.getByRole("region",{name:"知识账本"});
  expect(await within(ledger).findByText("已读取 0 / 0 个知识版本")).toBeVisible();
  expect(ledger.querySelector('[data-section="knowledge-ledger"]')).toHaveAttribute("data-total-rows","0");
  expect(screen.queryByRole("button",{name:"浏览知识账本"})).toBeNull();
  expect(container.querySelector('.canonical-library,[data-stitch-library="reader"]')).toBeNull();
});
