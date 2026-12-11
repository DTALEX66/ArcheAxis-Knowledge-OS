import { useState } from "react";

const PAGE_SIZE = 6;

/** Core revisions are numbered consecutively. A number here is a read target, not a loaded snapshot. */
export function ReaderVersionTimeline({current, viewed, onRead}: {
  current: number;
  viewed?: number;
  onRead: (version: number) => void;
}) {
  const [page, setPage] = useState(0);
  const count = Math.max(0, current - 1);
  const end = current - 1 - page * PAGE_SIZE;
  const start = Math.max(1, end - PAGE_SIZE + 1);
  return <>
    <p>第 {current} 版 · 当前已保存</p>
    {count === 0 ? <p>保存新版本后，旧版会显示在这里。</p> : <>
      <ol className="reader-version-timeline" aria-label="可查看的旧版本">
        {Array.from({length: end - start + 1}, (_, index) => end - index).map(version =>
          <li key={version}><button type="button" aria-pressed={viewed === version}
            onClick={() => onRead(version)}>只读查看第 {version} 版</button></li>)}
      </ol>
      {count > PAGE_SIZE ? <nav className="reader-version-pagination" aria-label="版本分页">
        <button type="button" disabled={page === 0} onClick={() => setPage(p => p - 1)}>较新版本</button>
        <button type="button" disabled={start === 1} onClick={() => setPage(p => p + 1)}>较早版本</button>
      </nav> : null}
    </>}
  </>;
}
