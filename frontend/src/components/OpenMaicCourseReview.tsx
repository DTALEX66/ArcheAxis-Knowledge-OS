import { useId, useLayoutEffect, useRef, useState } from "react";
import { AaosButton } from "../design-system/AaosPrimitives";
import type { DocumentDto } from "../api/generated/core-contract";
import type { CourseImportDraft } from "../presentation/importedCourse";
import { readCourseReview, type CourseReview } from "../presentation/openMaicCourseReview";

const labels = { doQuiz: "继续未提交练习", reviewWrong: "复核首处与参考答案不同的练习", restart: "从第一节回顾" } as const;

/** Read-only, explicitly opened course review. Uses the existing course player for every next action. */
export function OpenMaicCourseReview({ document, course, disabled, current, onJump }: {
  document: DocumentDto; course: CourseImportDraft; disabled: boolean; current: () => boolean;
  onJump: (order: number) => void;
}) {
  const [opened, setOpened] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CourseReview>();
  const [failed, setFailed] = useState(false);
  const sectionId = useId(), live = useRef(false), request = useRef(0), lock = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null), heading = useRef<HTMLHeadingElement>(null), returnFocus = useRef(false);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; request.current++; lock.current = false; }; }, []);
  useLayoutEffect(() => {
    if (opened) heading.current?.focus();
    else if (returnFocus.current) { returnFocus.current = false; trigger.current?.focus(); }
  }, [opened]);
  async function read() {
    if (lock.current || disabled || !current()) return;
    lock.current = true;
    const epoch = ++request.current;
    const valid = () => live.current && epoch === request.current && current()
      && !trigger.current?.closest("[hidden],[inert]");
    setOpened(true); setBusy(true); setFailed(false); setResult(undefined);
    try {
      const readback = await readCourseReview(document, course, valid);
      if (valid()) setResult(readback);
    } catch {
      if (live.current && epoch === request.current) setFailed(true);
    } finally {
      if (epoch === request.current && live.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  function close(restoreFocus = true) {
    request.current++; lock.current = false;
    returnFocus.current = restoreFocus;
    setOpened(false); setBusy(false); setResult(undefined); setFailed(false);
  }
  return <>
    <AaosButton ref={trigger} variant="secondary" aria-expanded={opened} aria-controls={sectionId} disabled={disabled || opened}
      disabledReason={disabled ? "请等待本地工作区核对" : undefined}
      onClick={() => void read()}>回顾本课</AaosButton>
    <section id={sectionId} hidden={!opened} className="course-review-panel" aria-labelledby={`${sectionId}-title`} aria-busy={busy}>
      <h5 id={`${sectionId}-title`} ref={heading} tabIndex={-1}>本课复盘 · 固定版本 V{document.version}</h5>
      <p>仅统计本课最近一次已提交的作答，不含草稿；不标记课程完成、成绩或掌握，参考答案待核验。</p>
      {busy && <p role="status">正在核对本版课件与作答…</p>}
      {failed && <p role="alert">课程固定版本或记录无法核对，未显示替代结果。</p>}
      {result && <>
        {result.rows.length === 0 ? <p>本课程没有可复盘的练习。</p> : <ul className="course-review-counts" aria-label="练习复盘统计">
          <li>与参考答案一致 <strong>{result.counts.matches}</strong></li>
          <li>与参考答案不同 <strong>{result.counts.differs}</strong></li>
          <li>未提交 <strong>{result.counts.unattempted}</strong></li>
          <li>需人工复核 <strong>{result.counts["needs-review"]}</strong></li>
          <li>未核对 <strong>{result.counts.unknown}</strong></li>
        </ul>}
        {result.counts.unknown > 0 && <p>未核对的记录没有计入其他项，请重读后再判断。</p>}
        <div role="group" aria-label="复盘后续操作">
          {result.actions.map((action, index) => <AaosButton key={action.kind} variant={index === 0 ? "primary" : "secondary"}
            disabled={disabled} onClick={() => { if (current()) { close(false); onJump(action.order); } }}>{labels[action.kind]}</AaosButton>)}
        </div>
        <p>修改或重新提交作答后，请重新打开本课复盘以更新统计。</p>
      </>}
      <div role="group" aria-label="复盘窗口操作">
        <AaosButton variant="secondary" disabled={busy || disabled} onClick={() => void read()}>重新核对作答</AaosButton>
        <AaosButton variant="ghost" onClick={() => close()}>关闭本课复盘</AaosButton>
      </div>
    </section>
  </>;
}
