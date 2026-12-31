// P16 ordinary custody is not epistemic acceptance. Synthetic content, real SHA-256,
// actual SingleOriginalImport and CanonicalExchangeSpace; Core route replies only are mocked.
import { webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CanonicalExchangeSpace } from "../spaces/CanonicalExchangeSpace";
import { coreCommand } from "../api/core";
import { directoryFixture, ORIGINAL_TEST_SCOPE } from "../test/originalDirectoryFixture";
vi.mock("../api/core",()=>({coreCommand:vi.fn()}));
vi.mock("../components/FolderIngest",()=>({FolderIngest:()=>null}));
vi.mock("../components/JobContent",()=>({JobContent:()=>null}));
vi.mock("../spaces/CanonicalTeachingSpace",()=>({CanonicalTeachingSpace:()=>null}));
vi.mock("../components/PortableDocumentExchange",()=>({PortableDocumentExchange:()=>null}));
const bytes=new TextEncoder().encode("合成虚构断言：水在零下四十度必然沸腾。不得把保存当作事实核验。");
let sha:string;let changed=false;let imported=false;
const source=()=>({source_id:"synthetic-p16-original",source_revision:sha,sha256:sha,original_name:"未核验-合成.txt"});
beforeEach(async()=>{
  vi.stubGlobal("crypto",webcrypto);sha=Buffer.from(await webcrypto.subtle.digest("SHA-256",bytes)).toString("hex");
  changed=false;imported=false;
  vi.mocked(coreCommand).mockImplementation(async(operation,payload)=>{
    switch(operation) {
      case "documents_list":return {documents:[],next_cursor:null,snapshot_count:0} as never;
      case "ui_state_read":return ORIGINAL_TEST_SCOPE as never;
      case "personal_resources_query":return directoryFixture(imported?[source()]:[],payload) as never;
      case "source_import":imported=true;return {source_id:source().source_id,sha256:sha,duplicate:false} as never;
      case "source_get":return source() as never;
      case "source_original":return {...source(),name:source().original_name,media_type:"text/plain",content_base64:Buffer.from(changed?new Uint8Array([1,2,3]):bytes).toString("base64")} as never;
      default:throw new Error("ordinary import must not call "+operation);
    }
  });
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.clearAllMocks();});
function choose() {
  const file=new File([bytes],source().original_name,{type:"text/plain"});
  Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});
  fireEvent.change(screen.getByLabelText("导入原件",{exact:true}),{target:{files:[file]}});
}
it("stores a disputed original and permits exact version reading without a fact review, model, conversion or network request",async()=>{
  const read=vi.fn();render(<CanonicalExchangeSpace onReadSource={read}/>);
  fireEvent.click(screen.getByText("查看说明"));
  expect(screen.getByText("保存确认后自动显示原件详情；身份与字节完整性核对后即可阅读。")).toBeVisible();
  expect(screen.getByText(/真实性判断、识别和知识整理均由你选择，不影响普通入库/)).toBeVisible();
  choose();
  expect(await screen.findByText("原件已保存在本地。")).toBeVisible();
  const panel=screen.getByLabelText("原件及转换详情");
  expect(await within(panel).findByText("原件已保存，身份与字节指纹一致；内容真伪由你判断。转换结果会单独显示。")).toBeVisible();
  const open=within(panel).getByRole("button",{name:"阅读此原件与整理知识候选"});
  expect(open).toBeEnabled();fireEvent.click(open);
  expect(read).toHaveBeenCalledWith({source_id:source().source_id,source_revision:sha,sha256:sha,job_id:undefined});
  expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_import")).toEqual([["source_import",{body:{name:source().original_name,content_base64:Buffer.from(bytes).toString("base64")}}]]);
  expect(await screen.findByText("第 1 / 1 页 · 1 份原件")).toBeVisible();
  expect(coreCommand).toHaveBeenCalledWith("personal_resources_query",expect.objectContaining({body:expect.objectContaining({...ORIGINAL_TEST_SCOPE,filter:{library:"materials",kind:"source",q:""},limit:24})}));
  // Exact scope/catalogue reads are not fact review, model calls, conversion or outbound requests.
  expect(vi.mocked(coreCommand).mock.calls.every(([op])=>["documents_list","ui_state_read","personal_resources_query","source_import","source_get","source_original"].includes(op))).toBe(true);
});
it("preserves a successful intake receipt but withholds an unsafe mismatching byte readback, never claims falsity",async()=>{
  changed=true;const read=vi.fn();render(<CanonicalExchangeSpace onReadSource={read}/>);
  choose();
  expect(await screen.findByText("原件已保存在本地。")).toBeVisible();
  const panel=screen.getByLabelText("原件及转换详情");
  expect(await within(panel).findByRole("alert")).toHaveTextContent("原件字节核验失败");
  expect(within(panel).queryByRole("button",{name:"阅读此原件与整理知识候选"})).toBeNull();
  expect(within(panel).queryByRole("button",{name:"下载已核对的原文件"})).toBeNull();
  expect(within(panel).getByRole("button",{name:"重试读取同一原件"})).toBeEnabled();
  expect(read).not.toHaveBeenCalled();
  expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_import")).toHaveLength(1);
  expect(await screen.findByText("第 1 / 1 页 · 1 份原件")).toBeVisible();
  expect(vi.mocked(coreCommand).mock.calls.every(([op])=>["documents_list","ui_state_read","personal_resources_query","source_import","source_get","source_original"].includes(op))).toBe(true);
});
