import { useEffect, useRef, useState } from "react";
import {
  hasNativeStorage, measuredBytes, readWorkspaceUsage, showWorkspaceLocation, type WorkspaceUsage,
} from "../api/workspaceStorage";

const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
function Size({ bytes }: { bytes: number }) {
  const exact = number.format(bytes) + " 字节";
  if (bytes < 1024) return <>{exact}</>;
  let scaled = bytes;
  const units = ["字节", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  while (scaled >= 1024 && i < units.length - 1) { scaled /= 1024; i++; }
  return <span title={exact}>{number.format(scaled)} {units[i]}</span>;
}

export function WorkspaceStorage({ disabled }: { disabled: boolean }) {
  const [usage, setUsage] = useState<WorkspaceUsage | null>(null);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    function invalidate() {
      generation.current++;
      inFlight.current = false;
      setPending(false);
      setUsage(null);
      setStatus("");
    }
    window.addEventListener("workspace-restore-start", invalidate);
    window.addEventListener("workspace-invalidated", invalidate);
    return () => {
      generation.current++;
      inFlight.current = false;
      window.removeEventListener("workspace-restore-start", invalidate);
      window.removeEventListener("workspace-invalidated", invalidate);
    };
  }, []);

  async function check(view: "summary" | "location") {
    if (disabled || inFlight.current) return;
    const current = ++generation.current;
    inFlight.current = true;
    setPending(true);
    setStatus(view === "summary" ? "正在核对本机资料…" : "请在系统窗口查看当前位置。");
    if (view === "summary") setUsage(null);
    try {
      if (view === "location") {
        await showWorkspaceLocation();
        if (generation.current === current) setStatus("");
      } else {
        const next = await readWorkspaceUsage();
        if (generation.current === current) {
          setUsage(next);
          setStatus("已核对本机文件大小，使用中可能变化。");
        }
      }
    } catch (error) {
      if (generation.current !== current) return;
      setStatus(view === "location" ? "暂时无法显示资料位置，请稍后再试。"
        : error === "WORKSPACE_STORAGE_LIMIT" ? "本次核对超出数量或时间限制，未显示不完整的合计。"
          : "暂时无法核对全部文件，请稍后再试。");
    } finally {
      if (generation.current === current) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  if (!hasNativeStorage()) return <dl className="stitch-storage-facts">
    <div><dt>实际存放位置</dt><dd>本版尚无法读取当前资料目录；独立库目录未接入。</dd></div>
    <div><dt>空间占用</dt><dd>本版尚无法核对实际占用。</dd></div>
    <div><dt>缓存与临时文件</dt><dd>尚无经过验证的安全清理入口。</dd></div>
  </dl>;

  return <div className="workspace-usage">
    <div className="stitch-settings-shortcuts" role="group" aria-label="本机资料查询">
      <button type="button" aria-disabled={disabled || pending} onClick={() => void check("summary")}>核对空间占用</button>
      <button type="button" aria-disabled={disabled || pending} onClick={() => void check("location")}>查看资料位置</button>
    </div>
    {status && <p role="status">{status}</p>}
    {usage && <dl className="stitch-storage-facts" aria-label="本机文件大小">
      <div><dt>本次合计</dt><dd><strong><Size bytes={measuredBytes(usage)} /></strong></dd></div>
      <div><dt>共享数据库</dt><dd><Size bytes={usage.database_bytes} /></dd></div>
      <div><dt>原件仓 · {number.format(usage.original_files)} 个文件</dt><dd><Size bytes={usage.original_bytes} /></dd></div>
      <div><dt>写入日志与共享内存</dt><dd><Size bytes={usage.wal_bytes + usage.shm_bytes} /></dd></div>
    </dl>}
    <p>按文件大小估算，原件按存储文件计一次。本次不含备份、导出和浏览器缓存。</p>
  </div>;
}
