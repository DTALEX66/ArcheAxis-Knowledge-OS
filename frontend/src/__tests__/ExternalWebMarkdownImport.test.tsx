import { webcrypto, createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen, within, fireEvent, waitFor, act } from "@testing-library/react";
import { coreCommand } from "../api/core";
import { SingleOriginalImport } from "../components/SingleOriginalImport";
import { prepareExternalWebMarkdown } from "../presentation/externalWebMarkdown";

vi.mock("../api/core",()=>({coreCommand:vi.fn()}));
const fixture={
 sourceUrl:"https://example.invalid/article?section=one",
 capturedAt:"2027-01-01T09:30:00+08:00",
 originalSha256:"A".repeat(64),
 markdown:"# 合成示例\n正文  \r\n<img src='https://example.invalid/image'>\n[远程](https://example.invalid)\n",
};
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);vi.mocked(coreCommand).mockReset()});
afterEach(()=>vi.unstubAllGlobals());
const digest=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
async function preview(){
 fireEvent.click(screen.getByText("导入已清洗网页整理稿",{selector:"summary"}));
 fireEvent.change(screen.getByLabelText("来源网址（HTTP/HTTPS）"),{target:{value:fixture.sourceUrl}});
 fireEvent.change(screen.getByLabelText("采集时间（含时区）"),{target:{value:fixture.capturedAt}});
 fireEvent.change(screen.getByLabelText("原网页 SHA-256（外方声明）"),{target:{value:fixture.originalSha256}});
 fireEvent.change(screen.getByLabelText("已清洗 Markdown 正文"),{target:{value:fixture.markdown}});
 fireEvent.click(screen.getByRole("button",{name:"预览本次整理稿"}));
 return screen.findByRole("region",{name:"网页整理稿预览"});
}
it("preserves exact provided text, distinguishes reported original SHA from actual body/envelope SHA",async()=>{
 const prepared=await prepareExternalWebMarkdown(fixture);
 expect(prepared.text.endsWith(fixture.markdown)).toBe(true);
 expect(prepared.text).toContain("原网页 SHA-256（声明，未独立核验）："+fixture.originalSha256.toLowerCase());
 expect(prepared.text).toContain(fixture.sourceUrl);
 expect(prepared.text).toContain(fixture.capturedAt);
 expect(prepared.markdownSha256).toBe(digest(fixture.markdown));
 expect(prepared.envelopeSha256).toBe(digest(prepared.text));
 expect(prepared.envelopeSha256).not.toBe(prepared.reportedOriginalSha256);
 expect(prepared.name).toBe("external-web-"+prepared.envelopeSha256.slice(0,16)+".md");
 expect(prepared.bytes).toBe(Buffer.byteLength(prepared.text,"utf8"));
});
it.each([
 ["sourceUrl","file:///private/a"],["sourceUrl","javascript:alert(1)"],["sourceUrl","https://user:pw@example.invalid/"],
 ["sourceUrl","https://example.invalid/\nmetadata"],["capturedAt","2027-02-30T09:30:00+08:00"],
 ["capturedAt","2027-01-01T09:30:00"],["originalSha256","unknown"],["markdown"," "],
] as const)("refuses invalid declared metadata or unavailable content without a network action: %s",async(key,value)=>{
 await expect(prepareExternalWebMarkdown({...fixture,[key]:value})).rejects.toThrow();
 expect(coreCommand).not.toHaveBeenCalled();
});
it("shows inert preview, performs no command until explicit import and accepts only real matching Core custody receipt",async()=>{
 const imported=vi.fn(),network=vi.fn();vi.stubGlobal("fetch",network);render(<SingleOriginalImport onImported={imported}/>);
 const view=await preview();
 expect(coreCommand).not.toHaveBeenCalled();
 expect(view.querySelector("img")).toBeNull();expect(view.querySelector("a[href]")).toBeNull();
 const text=within(view).getByLabelText("整理稿纯文本预览").textContent!;
 expect(text).toContain(fixture.sourceUrl);expect(text).toContain("AAOS 没有抓取、打开或验证原网页");
 const envelopeSha=digest(text);
 let resolve!:(value:unknown)=>void;
 vi.mocked(coreCommand).mockImplementationOnce(()=>new Promise(r=>resolve=r) as never);
 fireEvent.click(within(view).getByRole("button",{name:"确认导入本整理稿"}));
 await waitFor(()=>expect(coreCommand).toHaveBeenCalledTimes(1));
 const [op,payload]=vi.mocked(coreCommand).mock.calls[0];
 expect(op).toBe("source_import");expect(Object.keys((payload as {body:Record<string,unknown>}).body).sort()).toEqual(["content_base64","name"]);
 const body=(payload as {body:{name:string;content_base64:string}}).body;
 expect(Buffer.from(body.content_base64,"base64").toString("utf8")).toBe(text);
 expect(body.name).toBe("external-web-"+envelopeSha.slice(0,16)+".md");
 expect(imported).not.toHaveBeenCalled();
 expect(screen.queryByText(/已确认整理稿：/)).toBeNull();
 await act(async()=>resolve({source_id:"src-envelope",sha256:envelopeSha,duplicate:false}));
 await screen.findByText(/已确认整理稿：/);
 expect(imported).toHaveBeenCalledOnce();
 expect(screen.getByText("网页整理稿已保存在本地；原网页未核验。")).toBeVisible();
 expect(within(view).getByRole("button",{name:"本整理稿已确认保存"})).toBeDisabled();
 expect(network).not.toHaveBeenCalled();
});
it("invalidates preview on change and retries identical prepared bytes when the receipt is lost",async()=>{
 const imported=vi.fn();render(<SingleOriginalImport onImported={imported}/>);
 await preview();fireEvent.change(screen.getByLabelText("原网页 SHA-256（外方声明）"),{target:{value:"b".repeat(64)}});
 expect(screen.queryByRole("region",{name:"网页整理稿预览"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"预览本次整理稿"}));
 const view=await screen.findByRole("region",{name:"网页整理稿预览"});
 const envelope=within(view).getByLabelText("整理稿纯文本预览").textContent!;
 vi.mocked(coreCommand).mockRejectedValueOnce(new Error("lost ACK"));
 fireEvent.click(within(view).getByRole("button",{name:"确认导入本整理稿"}));
 await screen.findByText(/整理稿保存结果待核对/);
 expect(imported).not.toHaveBeenCalled();expect(screen.getByLabelText("来源网址（HTTP/HTTPS）")).toBeDisabled();
 vi.mocked(coreCommand).mockResolvedValueOnce({source_id:"src-envelope",sha256:digest(envelope),duplicate:true});
 fireEvent.click(screen.getByRole("button",{name:"重试这一次原件导入"}));
 await screen.findByText(/已确认整理稿：/);
 expect(vi.mocked(coreCommand).mock.calls[0]).toEqual(vi.mocked(coreCommand).mock.calls[1]);
 expect(imported).toHaveBeenCalledOnce();
});
