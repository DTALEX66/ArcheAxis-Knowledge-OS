/// <reference types="vite/client" />
import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { focusVisibleTarget } from "../presentation/focus";

// The worker is bundled by Vite; source documents never fetch a remote viewer.
GlobalWorkerOptions.workerSrc = workerUrl;

type LoadIdentity = { bytes: Uint8Array; attempt: number };
type DrawIdentity = LoadIdentity & { page: number; scale: number; drawAttempt: number; focusRequest: number };

export function PdfReader({ bytes, page, onPageChange, onSavePage, onRendered, focusRequest = 0 }: {
  bytes: Uint8Array;
  page: number;
  onPageChange: (page: number) => void;
  focusRequest?: number;
  onSavePage?: (page:number)=>void;
  onRendered?: (bytes:Uint8Array,page:number)=>void;
}) {
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [drawAttempt, setDrawAttempt] = useState(0);
  const [loaded, setLoaded] = useState<(LoadIdentity & {document:PDFDocumentProxy}) | null>(null);
  const document=loaded?.bytes===bytes && loaded.attempt===loadAttempt ? loaded.document : null;
  const [scale, setScale] = useState(1);
  const [drawn, setDrawn] = useState<DrawIdentity>();
  const [loadFailure, setLoadFailure] = useState<LoadIdentity>();
  const [drawFailure, setDrawFailure] = useState<DrawIdentity>();
  const currentDraw = (identity: DrawIdentity | undefined) => identity?.bytes===bytes && identity.attempt===loadAttempt &&
    identity.page===page && identity.scale===scale && identity.drawAttempt===drawAttempt && identity.focusRequest===focusRequest;
  const loadFailed=loadFailure?.bytes===bytes && loadFailure.attempt===loadAttempt;
  const drawFailed=currentDraw(drawFailure);
  const ready=Boolean(document && currentDraw(drawn) && !drawFailed);
  useEffect(() => {
    if (ready) onRendered?.(bytes, page);
  }, [ready, onRendered, bytes, page]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = useRef<HTMLElement>(null);
  const focusIntent = useRef<{owner: Element | null; pending: boolean}>({owner:null,pending:false});
  useEffect(() => {
    // Record the explicit jump's focus owner before loading or drawing can finish.
    focusIntent.current = {owner: window.document.activeElement, pending: Number.isFinite(focusRequest) && focusRequest > 0};
  }, [focusRequest]);
  useEffect(() => {
    let alive = true;
    setLoaded(null);setDrawn(undefined);setLoadFailure(undefined);setDrawFailure(undefined);
    const identity = {bytes,attempt:loadAttempt};
    let task: ReturnType<typeof getDocument> | undefined;
    try {
      task = getDocument({ data: bytes.slice() });
      task.promise.then(loaded => { if (alive) setLoaded({...identity,document:loaded}); }).catch(() => {
        if (alive) setLoadFailure(identity);
      });
    } catch {
      if (alive) setLoadFailure(identity);
    }
    return () => { alive = false; void task?.destroy(); };
  }, [bytes, loadAttempt]);
  useEffect(() => {
    if (!document) return;
    let alive = true;
    let rendering: RenderTask | undefined;
    const intent = focusIntent.current;
    if (!Number.isSafeInteger(page) || page<1 || page>document.numPages) return;
    setDrawn(undefined);setDrawFailure(undefined);
    const identity = {bytes,attempt:loadAttempt,page,scale,drawAttempt,focusRequest};
    document.getPage(page).then(async (loaded) => {
      if (!alive || !canvas.current) return;
      const display = canvas.current;
      const viewport = loaded.getViewport({ scale });
      // Render away from the reader's inherited typography. WebView2 otherwise
      // rasterizes identical PDF text differently in the library and pinned views.
      const surface = window.document.createElement("canvas");
      surface.width = viewport.width;
      surface.height = viewport.height;
      const options: CanvasRenderingContext2DSettings = { alpha: false, willReadFrequently: true };
      try {
        const context = surface.getContext("2d", options);
        if (!context) throw new Error("canvas unavailable");
        rendering = loaded.render({ canvasContext: context, canvas: surface, viewport });
        await rendering.promise;
        if (!alive || canvas.current !== display) return;
        display.width = surface.width;
        display.height = surface.height;
        const output = display.getContext("2d", options);
        if (!output) throw new Error("display canvas unavailable");
        output.drawImage(surface, 0, 0);
      } finally {
        surface.width = surface.height = 0;
      }
    }).then(() => {
      if (alive && rendering) setDrawn(identity);
      if (alive && rendering && intent === focusIntent.current && intent.pending) {
        intent.pending = false;
        if (window.document.activeElement === intent.owner) focusVisibleTarget(region.current, null);
      }
    }).catch(() => {
      // Cleanup marks old draws dead; a current failure (including an unexpected
      // current cancellation) must never look like a successfully rendered page.
      if (alive) setDrawFailure(identity);
    });
    return () => { alive = false; rendering?.cancel(); };
  }, [document, bytes, loadAttempt, page, scale, drawAttempt, focusRequest]);
  // Retry remains on exactly this original and page; when its error button goes
  // away, return keyboard focus to the stable reader, not the document body.
  function retryLoad() { focusVisibleTarget(region.current,null); setLoadAttempt(value=>value+1); }
  function retryDraw() { focusVisibleTarget(region.current,null); setDrawAttempt(value=>value+1); }
  return <section className="pdf-reader" aria-label="PDF 原件阅读器" tabIndex={-1} ref={region}>
    <nav aria-label="PDF 阅读控制">
      <button type="button" disabled={!document || page <= 1} onClick={() => onPageChange(page - 1)}>上一页</button>
      <span>第 {page} 页 / {document?.numPages ?? "…"}</span>
      <button type="button" disabled={!document || page >= document.numPages} onClick={() => onPageChange(page + 1)}>下一页</button>
      {onSavePage && <button type="button" disabled={!ready} onClick={()=>onSavePage(page)}>保存阅读位置</button>}
      <button type="button" aria-label="缩小" disabled={scale <= 0.5} onClick={() => setScale((value) => Math.max(0.5, value - 0.25))}>−</button>
      <span aria-label="缩放比例">{Math.round(scale * 100)}%</span>
      <button type="button" aria-label="放大" disabled={scale >= 2} onClick={() => setScale((value) => Math.min(2, value + 0.25))}>+</button>
    </nav>
    {!onSavePage && <p>引文可定位到已核对的有效页码；暂不支持按当前页或精确到行续读。</p>}
    {document && (!Number.isSafeInteger(page) || page<1 || page>document.numPages) ?
      <p role="alert">指定页码不在本版 PDF 中，未跳转到其他页。</p> : loadFailed ?
      <div><p role="alert">无法读取此 PDF，请保留原件并检查转换回执。</p><button type="button" onClick={retryLoad}>重试加载当前原件</button></div> :
      drawFailed ? <div><p role="alert">此 PDF 的当前页绘制失败；原件与指定页码保留。</p><button type="button" onClick={retryDraw}>重试当前页</button></div> :
      !ready ? <p role="status">{document?"正在绘制指定页…":"正在加载固定原件…"}</p> : null}
    {/* Keep the canvas mounted across errors; hide unfinished or stale pixels.
        A valid explicit page/zoom change can recover without reloading bytes. */}
    <canvas ref={canvas} hidden={!ready} style={{display:ready?"block":"none"}} aria-label={`PDF 第 ${page} 页`} />
  </section>;
}
