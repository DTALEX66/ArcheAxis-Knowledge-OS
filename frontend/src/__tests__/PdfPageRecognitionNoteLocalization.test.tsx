// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PdfPageRecognition } from "../components/PdfPageRecognition";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/DiagnosticConsole",()=>({RawReceiptButton:()=>null}));
vi.mock("../components/JobContent",()=>({JobContent:()=>null}));
vi.mock("../components/OcrImageReader",()=>({OcrImageReader:()=>null}));
vi.mock("../presentation/exchangeProof",()=>({sha256:vi.fn()}));

const productionNote="only the pages this source was rendered into are listed: a PDF whose own text layer was readable chains nothing, and recognised means the OCR route produced text for that page, not that the reading is correct";
const chineseNote="这里只列出此来源实际渲染生成的页图。原 PDF 自带文字层可读时，不会生成 OCR 页图链；“已识别”仅表示 OCR 流程已为该页生成文本，不代表识别结果正确。";
const page={
  page:1,source_id:"page-1",origin_ref:"pdf-source#page-1",original_name:"page-1.png",
  sha256:"a".repeat(64),recognised:true,text:"识别文本",job_id:"job-1",
};
function response(note:string,rendered:boolean){
  return {pdf_source_id:"pdf-source",page_count:rendered?1:0,recognised_count:rendered?1:0,pages:rendered?[page]:[],note};
}
async function open(note:string,rendered:boolean){
  bridge.call.mockResolvedValue(response(note,rendered));
  render(<PdfPageRecognition sourceId="pdf-source"/>);
  fireEvent.click(screen.getByRole("button",{name:"读取页面与识别文本"}));
  await screen.findByText(rendered?"页面 1 · 已识别 1 · 未识别 0":"页面 0 · 已识别 0 · 未识别 0");
}

describe("PDF page recognition standard source-pages note localization",()=>{
  beforeEach(()=>bridge.call.mockReset());
  afterEach(cleanup);
  it.each([true,false])("localizes the exact production note without changing page counts (rendered=%s)",async rendered=>{
    await open(productionNote,rendered);
    expect(await screen.findByText(chineseNote)).toBeTruthy();
    expect(screen.queryByText(productionNote)).toBeNull();
    expect(bridge.call.mock.calls).toEqual([["source_pages",{source_id:"pdf-source"}]]);
    if(rendered)expect(screen.getByRole("button",{name:/第 1 页/})).toBeTruthy();
    else expect(screen.queryByRole("list")).toBeNull();
  });
  it("does not replace unknown source notes, even an extension of the known literal",async()=>{
    const unknown=productionNote+"; provider-specific warning";
    await open(unknown,true);
    expect(await screen.findByText(unknown)).toBeTruthy();
    expect(screen.queryByText(chineseNote)).toBeNull();
    expect(bridge.call.mock.calls).toEqual([["source_pages",{source_id:"pdf-source"}]]);
  });
});
