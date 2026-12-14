/// <reference types="vite/client" />
import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { focusVisibleTarget } from "../presentation/focus";
import { AaosIcon } from "./AaosIcon";

// The worker is bundled by Vite; source documents never fetch a remote viewer.
GlobalWorkerOptions.workerSrc = workerUrl;

export function PdfReader({ bytes, page, onPageChange, focusRequest = 0 }: {
  bytes: Uint8Array;
  page: number;
  onPageChange: (page: number) => void;
  focusRequest?: number;
}) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [scale, setScale] = useState(1);
  const [error, setError] = useState(false);
  const [landing, setLanding] = useState<{ request: number; page: number; pdf: PDFDocumentProxy }>();
  // The mark belongs to a finished evidence jump, not the page number alone.
  const located = !error && document && landing?.pdf === document && landing.page === page && landing.request === focusRequest;
  useEffect(() => { setLanding(undefined); }, [bytes, page, focusRequest]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = useRef<HTMLElement>(null);
  const focusIntent = useRef<{owner: Element | null; pending: boolean; target?: number}>({owner:null,pending:false});
  useEffect(() => {
    // Record the explicit jump's focus owner before loading or drawing can finish.
    focusIntent.current = {owner: window.document.activeElement, target: page, pending: Number.isFinite(focusRequest) && focusRequest > 0};
  }, [focusRequest]);
  useEffect(() => {
    let alive = true;
    setDocument(null);
    setError(false);
    const task = getDocument({ data: bytes.slice() });
    task.promise.then((loaded) => { if (alive) setDocument(loaded); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; void task.destroy(); };
  }, [bytes]);
  useEffect(() => {
    if (!document) return;
    let alive = true;
    let rendering: RenderTask | undefined;
    const intent = focusIntent.current;
    const requested = Math.max(1, Math.min(document.numPages, page));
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
      if (alive && rendering && intent === focusIntent.current && intent.pending) {
        intent.pending = false;
        if (intent.target !== requested || requested !== page) return;
        setLanding({ request: focusRequest, page, pdf: document });
        if (window.document.activeElement === intent.owner) focusVisibleTarget(region.current, null);
      }
    }).catch((cause: Error) => {
      if (alive && cause.name !== "RenderingCancelledException") setError(true);
    });
    return () => { alive = false; rendering?.cancel(); };
  }, [document, page, scale, focusRequest]);
  return <section className="pdf-reader" aria-label="PDF 原件阅读器" tabIndex={-1} ref={region}>
    <nav aria-label="PDF 阅读控制">
      <div className="pdf-reader-controls" role="group" aria-label="PDF 翻页">
        <button type="button" aria-label="上一页" title="上一页" disabled={!document || page <= 1} onClick={() => onPageChange(page - 1)}>
          <AaosIcon name="Previous" />
        </button>
        <span className="pdf-reader-count" aria-live="polite" aria-atomic="true">
          {located && <span className="pdf-reader-location" title="已定位引用页">
            <AaosIcon name="SourceReview" size={16} /><span className="sr-only">已定位引用页：</span>
          </span>}
          <span>第 {page} 页 / {document?.numPages ?? "…"}</span>
        </span>
        <button type="button" aria-label="下一页" title="下一页" disabled={!document || page >= document.numPages} onClick={() => onPageChange(page + 1)}>
          <AaosIcon name="Next" />
        </button>
      </div>
      <div className="pdf-reader-controls" role="group" aria-label="PDF 缩放">
        <button type="button" aria-label="缩小" title="缩小" disabled={scale <= 0.5} onClick={() => setScale((value) => Math.max(0.5, value - 0.25))}>
          <AaosIcon name="ZoomOut" />
        </button>
        <span aria-label="缩放比例">{Math.round(scale * 100)}%</span>
        <button type="button" aria-label="放大" title="放大" disabled={scale >= 2} onClick={() => setScale((value) => Math.min(2, value + 0.25))}>
          <AaosIcon name="ZoomIn" />
        </button>
      </div>
    </nav>
    {error ? <p role="alert">无法读取此 PDF，请保留原件并检查转换回执。</p> : <canvas ref={canvas} aria-label={`PDF 第 ${page} 页`} />}
  </section>;
}
