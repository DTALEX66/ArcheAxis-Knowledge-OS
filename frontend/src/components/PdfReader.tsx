/// <reference types="vite/client" />
import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { focusVisibleTarget } from "../presentation/focus";

// The worker is bundled by Vite; source documents never fetch a remote viewer.
GlobalWorkerOptions.workerSrc = workerUrl;

export function PdfReader({ bytes, page, onPageChange, onSavePage, onRendered, focusRequest = 0 }: {
  bytes: Uint8Array;
  page: number;
  onPageChange: (page: number) => void;
  focusRequest?: number;
  onSavePage?: (page:number)=>void;
  onRendered?: (bytes:Uint8Array,page:number)=>void;
}) {
  const [loaded, setLoaded] = useState<{bytes:Uint8Array;document:PDFDocumentProxy} | null>(null);
  const document=loaded?.bytes===bytes?loaded.document:null;
  const [drawn,setDrawn]=useState<{bytes:Uint8Array;page:number}>();
  const ready=drawn?.bytes===bytes && drawn.page===page;
  const [scale, setScale] = useState(1);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (ready && !error) onRendered?.(bytes, page);
  }, [ready, error, onRendered, bytes, page]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = useRef<HTMLElement>(null);
  const focusIntent = useRef<{owner: Element | null; pending: boolean}>({owner:null,pending:false});
  useEffect(() => {
    // Record the explicit jump's focus owner before loading or drawing can finish.
    focusIntent.current = {owner: window.document.activeElement, pending: Number.isFinite(focusRequest) && focusRequest > 0};
  }, [focusRequest]);
  useEffect(() => {
    let alive = true;
    setLoaded(null);setDrawn(undefined);
    setError(false);
    const task = getDocument({ data: bytes.slice() });
    task.promise.then((loaded) => { if (alive) setLoaded({bytes,document:loaded}); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; void task.destroy(); };
  }, [bytes]);
  useEffect(() => {
    if (!document) return;
    let alive = true;
    let rendering: RenderTask | undefined;
    const intent = focusIntent.current;
    if (!Number.isSafeInteger(page) || page<1 || page>document.numPages) return;
    setDrawn(undefined);
    const requested = page;
    document.getPage(requested).then((loaded) => {
      if (!alive || !canvas.current) return;
      const viewport = loaded.getViewport({ scale });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      const context = canvas.current.getContext("2d");
      if (!context) throw new Error("canvas unavailable");
      rendering = loaded.render({ canvasContext: context, canvas: canvas.current, viewport });
      return rendering.promise;
    }).then(() => {
      if (alive && rendering) setDrawn({bytes,page});
      if (alive && rendering && intent === focusIntent.current && intent.pending) {
        intent.pending = false;
        if (window.document.activeElement === intent.owner) focusVisibleTarget(region.current, null);
      }
    }).catch((cause: Error) => {
      if (alive && cause.name !== "RenderingCancelledException") setError(true);
    });
    return () => { alive = false; rendering?.cancel(); };
  }, [document, page, scale, focusRequest]);
  return <section className="pdf-reader" aria-label="PDF 原件阅读器" tabIndex={-1} ref={region}>
    <nav aria-label="PDF 阅读控制">
      <button type="button" disabled={!document || page <= 1} onClick={() => onPageChange(page - 1)}>上一页</button>
      <span>第 {page} 页 / {document?.numPages ?? "…"}</span>
      <button type="button" disabled={!document || page >= document.numPages} onClick={() => onPageChange(page + 1)}>下一页</button>
      {onSavePage && <button type="button" disabled={!ready || error} onClick={()=>onSavePage(page)}>保存阅读位置</button>}
      <button type="button" aria-label="缩小" disabled={scale <= 0.5} onClick={() => setScale((value) => Math.max(0.5, value - 0.25))}>−</button>
      <span aria-label="缩放比例">{Math.round(scale * 100)}%</span>
      <button type="button" aria-label="放大" disabled={scale >= 2} onClick={() => setScale((value) => Math.min(2, value + 0.25))}>+</button>
    </nav>
    {document && (!Number.isSafeInteger(page) || page<1 || page>document.numPages) ?
      <p role="alert">指定页码不在本版 PDF 中，未跳转到其他页。</p> : error ? <p role="alert">无法读取此 PDF，请保留原件并检查转换回执。</p> : <canvas ref={canvas} aria-label={`PDF 第 ${page} 页`} />}
  </section>;
}
