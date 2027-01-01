import { createHash, webcrypto } from "node:crypto";
import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";

const core = vi.hoisted(() => vi.fn());
const load = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({coreCommand:core}));
vi.mock("pdfjs-dist", () => ({GlobalWorkerOptions:{}, getDocument:load}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({default:"local-worker.mjs"}));

it("SIMULATED: clears drawing feedback when the verified fixed PDF page is visible", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const data = Buffer.from("%PDF-1.7\nfixture");
  const sha256 = createHash("sha256").update(data).digest("hex");
  const pin = {source_id:"src_fixed", source_revision:sha256};
  const original = {...pin, sha256, original_name:"固定页.pdf", imported_at:"2026-10-05"};
  core.mockImplementation(async (op:string) => {
    switch (op) {
      case "sources_list": return {sources:[original]};
      case "documents_list": return {documents:[]};
      case "source_get": return original;
      case "source_original": return {...pin, sha256, media_type:"application/pdf",
        name:original.original_name, content_base64:data.toString("base64")};
      case "reading_place_read": return {...pin, page_count:3};
      case "anchors_list": return {anchors:[]};
      default: throw Error(op);
    }
  });
  let finish!:()=>void;
  const promise = new Promise<void>(resolve => {finish=resolve;});
  const getPage = vi.fn().mockResolvedValue({getViewport:()=>({width:612,height:792}),
    render:()=>({promise,cancel:vi.fn()})});
  load.mockReturnValue({promise:Promise.resolve({numPages:3,getPage}), destroy:vi.fn()});
  const drawImage = vi.fn();
  const spy = vi.spyOn(HTMLCanvasElement.prototype,"getContext")
    .mockReturnValue({drawImage} as unknown as CanvasRenderingContext2D);
  try {
    render(<CanonicalLibrarySpace purpose="reader"
      initialSourceTarget={{...original,pdfPage:3,pdfPageCount:3}}/>);
    expect(await screen.findByText("正在绘制指定页…")).toBeVisible();
    expect(screen.getByLabelText("PDF 第 3 页")).not.toBeVisible();
    await act(async()=>finish());
    expect(await screen.findByText("已核对固定 PDF 第 3 页。")).toBeVisible();
    expect(screen.getByLabelText("PDF 第 3 页")).toBeVisible();
    expect(getPage).toHaveBeenCalledWith(3);
    expect(drawImage).toHaveBeenCalled();
    expect(screen.queryByText(/正在绘制指定页/)).not.toBeInTheDocument();
    expect(screen.getByText("已核对固定 PDF 原件。")).toBeVisible();
  } finally {
    spy.mockRestore();
    vi.unstubAllGlobals();
  }
});
