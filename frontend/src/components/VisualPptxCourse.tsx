import { type CSSProperties, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { type CourseDocumentPin, ImportedCoursePosition } from "../presentation/importedCourseStorage";
import type { StoredVisualPptxCourse, VisualPptxPage } from "../presentation/visualPptxCourse";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { PortableDocumentExchange } from "./PortableDocumentExchange";
import { RawReceiptButton } from "./DiagnosticConsole";
import { FixedPptxImage, FixedPptxPlayback } from "./FixedSlideMedia";
import { defaultOpenMaicChartColors, type WhiteboardChartData } from "../presentation/openMaicWhiteboardChart";
import { AaosButton } from "../design-system/AaosPrimitives";
import "./ImportedCoursePanel.css";

const ChartPlot = lazy(() => import("./OpenMaicWhiteboardChart").then(module => ({ default: module.OpenMaicChartPlot })));
const ChartValues = lazy(() => import("./OpenMaicWhiteboardChart").then(module => ({ default: module.OpenMaicChartValues })));

const lossLabels = {
  formatting_and_notes_not_projected: "原始样式与备注保留在 PPTX 原件中。",
  importer_reported_loss: "导入器报告部分内容无法投影。",
  embedded_markup_omitted: "省略了嵌入式标记。",
  table_merges_not_projected: "表格保留单元格内容，合并方式请查阅原件。",
  unsupported_element: "有图形、媒体或其他元素留在 PPTX 原件中。",
};

function Slide({ page, images, media }: { page: VisualPptxPage } & Pick<StoredVisualPptxCourse, "images" | "media">) {
  const { viewport_width: width, viewport_height: height } = page;
  const charts = useMemo(() => {
    const data = new Map<string, WhiteboardChartData>();
    for (const item of page.elements) {
      if (item.kind === "chart") data.set(item.id, {
        chartType: item.chart_type === "column" ? "bar" : "column",
        labels: item.categories,
        legends: item.series.map(series => series.name),
        series: item.series.map(series => series.values),
        themeColors: defaultOpenMaicChartColors,
      });
    }
    return data;
  }, [page]);
  return <><div className="imported-course-slide imported-visual-pptx-slide" aria-label={`第 ${page.order} 页幻灯片`}
    style={{ aspectRatio: width / height, "--course-slide-ratio": width / height } as CSSProperties}>
    {page.elements.map(item => {
      const style = {
        left: `${item.x / width * 100}%`, top: `${item.y / height * 100}%`,
        width: `${item.width / width * 100}%`, height: `${item.height / height * 100}%`,
        transform: `rotate(${item.rotate}deg)`,
      };
      if (item.kind === "image")
        return <FixedPptxImage key={item.id} placement={item} blob={images.get(item.sha256)} style={style} />;
      if (item.kind === "audio" || item.kind === "video")
        return <FixedPptxPlayback key={item.id} kind={item.kind} blob={media.get(item.sha256)} style={style}
          poster={item.poster_sha256 ? images.get(item.poster_sha256) : undefined} />;
      if (item.kind === "chart") return <div key={item.id} style={{ ...style, position: "absolute" }}>
        <Suspense fallback={<span role="status">正在显示图表…</span>}>
          <ChartPlot chart={charts.get(item.id)!} matchAxisColor label={item.chart_type === "column" ? "PowerPoint 柱状图" : "PowerPoint 条形图"} />
        </Suspense>
      </div>;
      return <div key={item.id} className="imported-course-slide-text" style={style}>
        {item.kind === "text" ? item.text : <table aria-label="PowerPoint 表格">
          <tbody>{item.rows.map((row, i) => <tr key={i}>
            {row.map((cell, j) => <td key={j}>{cell}</td>)}
          </tr>)}</tbody>
        </table>}
      </div>;
    })}
  </div>
    {charts.size > 0 && <details><summary>查看本页图表数据</summary>
      <Suspense fallback={<p role="status">正在读取图表数据…</p>}>
        {[...charts].map(([id, data]) => <ChartValues key={id} chart={data} />)}
      </Suspense>
    </details>}
  </>;
}

export function VisualPptxCourse({ saved, workbench = false, resume }: {
  saved: StoredVisualPptxCourse; workbench?: boolean; resume?: CourseDocumentPin;
}) {
  const [fitSlide, setFitSlide] = useState(true);
  const working = useOptionalCoreWorkingState();
  const { workspace_id: workspaceId, restore_epoch: restoreEpoch, recovery_requires_confirmation: recoveryRequired } = working?.server ?? {};
  const [order, setOrder] = useState(1), [busy, setBusy] = useState(false);
  const [openedPin, setOpenedPin] = useState<CourseDocumentPin>();
  const [check, recheck] = useState(0);
  const [available, setAvailable] = useState(false), [message, setMessage] = useState(""), [failure, setFailure] = useState<{ text: string; cause: unknown }>();
  const position = useRef<ImportedCoursePosition>(), lock = useRef(false);
  const { document, slides, losses } = saved;
  useEffect(() => {
    position.current = undefined;
    lock.current = false;
    setOpenedPin(undefined);
    setAvailable(false);
    setBusy(Boolean(workspaceId && !recoveryRequired));
    setMessage("");
    setFailure(undefined);
    if (!workspaceId || recoveryRequired) return;
    let cancelled = false;
    let active: ImportedCoursePosition | undefined;
    void ImportedCoursePosition.forScenes(document, workspaceId, slides, document.title).then(async record => {
      if (cancelled) return;
      active = record;
      const next = await record.read(resume);
      if (!cancelled) {
        position.current = record;
        setOrder(next);
        setOpenedPin(resume);
        setAvailable(true);
      }
    }).catch(cause => {
      if (!cancelled) {
        position.current = active;
        setFailure({ cause, text: active ? "课程位置未确认，请重新读取。" : "无法核对课程版本，请重新打开课件。" });
      }
    }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; position.current = undefined; };
  }, [document, slides, workspaceId, restoreEpoch, recoveryRequired, resume, check]);

  async function updatePosition(save: boolean) {
    const record = position.current;
    if (!record || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    setFailure(undefined);
    try {
      const next = await (save ? record.save(order) : record.read());
      if (position.current === record) {
        setOrder(next); setAvailable(true);
        setMessage(save ? "课程位置已保存并核对。" : record.hasSavedPosition ? "已读取保存的课程位置。" : "这份课件还没有保存位置。");
      }
    } catch (cause) {
      if (position.current === record) {
        setAvailable(false);
        setFailure({ text: "课程位置暂时无法确认，请重新读取。", cause });
      }
    } finally {
      if (position.current === record) { lock.current = false; setBusy(false); }
    }
  }

  // A progress link promises this exact saved position. Never flash page one
  // or retry against the latest position if the pinned read fails.
  if (resume && openedPin !== resume) return failure || !workspaceId || recoveryRequired
    ? <div><p role="alert">无法核对这次保存的课件位置，已保留原记录。</p>
      <AaosButton disabled={busy || !workspaceId || recoveryRequired} onClick={() => recheck(value => value + 1)}>
        重新核对
      </AaosButton></div>
    : <p role="status">正在核对上次保存的课件位置…</p>;
  const slide = slides[order - 1];
  const canFit = workbench && typeof CSS !== "undefined" && CSS.supports?.("container-type","size") && CSS.supports("width","1cqh");
  return <article aria-label="视觉 PowerPoint 课堂" className="imported-course-player visual-pptx-player" data-course-workbench={workbench || undefined}>
    <header className="course-player-head">
      <div><h4>{document.title}</h4></div>
      <nav aria-label="课程场景">
        <button type="button" disabled={busy || order === 1} onClick={() => setOrder(order - 1)}>上一页</button>
        <span aria-live="polite">第 {order} / {slides.length} 页</span>
        <button type="button" disabled={busy || order === slides.length} onClick={() => setOrder(order + 1)}>下一页</button>
        {canFit && <button type="button" data-course-fit-toggle onClick={() => setFitSlide(value=>!value)}>
          {fitSlide ? "放大课件" : "适应窗口"}
        </button>}
      </nav>
    </header>
    <div className="course-player-body">
      <div className="course-player-main" data-slide-fit={canFit ? (fitSlide ? "window" : "width") : undefined}
        role="region" aria-label="当前幻灯片" tabIndex={0}>
        <Slide page={slide} images={saved.images} media={saved.media} />
      </div>
      <aside className="course-player-side" aria-label="课件与进度" tabIndex={0}>
        {workspaceId && <>
          <h5>课程位置</h5>
          <div className="visual-pptx-actions">
            <button type="button" disabled={busy || !available || working?.status !== "ready" || position.current?.unresolved}
              onClick={() => void updatePosition(true)}>保存课程位置</button>
            <button type="button" disabled={busy || !position.current || working?.status !== "ready" || recoveryRequired}
              onClick={() => void updatePosition(false)}>重新读取课程位置</button>
          </div>
          {message && <p role="status">{message}</p>}
          {failure && <><p role="alert">{failure.text}</p><RawReceiptButton label="课程位置核对失败" payload={failure.cause}/></>}
        </>}
        <h5>原件与版本</h5>
        <div className="visual-pptx-actions">
          <button type="button" onClick={saved.downloadOriginal}>下载 PowerPoint 原件</button>
          <PortableDocumentExchange saved={document} exportOnly />
        </div>
        {losses.length ? <details><summary>导入范围</summary><ul>
          {[...new Set(losses.map(loss => loss.code))].map(code => <li key={code}>{lossLabels[code]}</li>)}
          {losses.some(loss => loss.kind === "chart" && loss.code === "unsupported_element") &&
            <li>有图表无法完整导入，请在 PowerPoint 原件中查看。</li>}
        </ul></details> : null}
      </aside>
    </div>
  </article>;
}
