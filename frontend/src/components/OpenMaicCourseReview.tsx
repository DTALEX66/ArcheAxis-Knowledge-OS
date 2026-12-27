import { useId, useLayoutEffect, useRef, useState } from "react";
import { AaosButton } from "../design-system/AaosPrimitives";
import type { DocumentDto } from "../api/generated/core-contract";
import type { CourseImportDraft } from "../presentation/importedCourse";
import { readCourseReview, type CourseReview } from "../presentation/openMaicCourseReview";

const labels = { doQuiz: "继续未提交练习", reviewWrong: "复核首处与参考答案不同的练习", restart: "从第一节回顾" } as const;
const reviewLabels = { matches: "与参考答案一致", differs: "与参考答案不同", unattempted: "未提交",
  "needs-review": "需人工复核", unknown: "未核对" } as const;
type ReviewFilter = "all" | keyof typeof reviewLabels;
const REVIEW_BATCH = 8;

/** Read-only, explicitly opened course review. Uses the existing course player for every next action. */
export function OpenMaicCourseReview({ document, course, disabled, current, onJump }: {
  document: DocumentDto; course: CourseImportDraft; disabled: boolean; current: () => boolean;
  onJump: (order: number, questionId?: string) => void;
}) {
  const [opened, setOpened] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CourseReview>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<ReviewFilter>("all"), [visible, setVisible] = useState(REVIEW_BATCH);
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
    setFilter("all"); setVisible(REVIEW_BATCH);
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
  const filtered = result?.rows.filter(row => filter === "all" || row.status === filter) ?? [];
  const scenes = [...course.scenes].sort((a, b) => a.order - b.order);
  function jump(order: number, questionId?: string) {
    if (disabled || !current()) return;
    close(false);
    // Retain the existing scene-only action contract. Only an explicit
    // per-question choice adds its real question identity.
    if (questionId === undefined) onJump(order);
    else onJump(order, questionId);
  }
  return <>
    <AaosButton ref={trigger} variant="secondary" aria-expanded={opened} aria-controls={sectionId} disabled={disabled || opened}
      disabledReason={disabled ? "请等待本地工作区核对" : undefined}
      onClick={() => void read()}>回顾本课</AaosButton>
    <section id={sectionId} hidden={!opened} className="course-review-panel" aria-labelledby={`${sectionId}-title`} aria-busy={busy}>
      <div className="course-review-heading">
        <h5 id={`${sectionId}-title`} ref={heading} tabIndex={-1}>本课复盘 · 固定版本 V{document.version}</h5>
        <div role="group" aria-label="复盘窗口操作">
          <AaosButton variant="ghost" onClick={() => close()}>关闭本课复盘</AaosButton>
          <AaosButton variant="secondary" disabled={busy || disabled} onClick={() => void read()}>重新核对作答</AaosButton>
        </div>
      </div>
      <p>仅统计本课最近一次已提交的作答，不含草稿；不标记课程完成、成绩或掌握，参考答案待核验。</p>
      {busy && <p role="status">正在核对本版课件与作答…长课程可能需要一些时间，可关闭后稍后重新核对。</p>}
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
          {result.actions.map((action, index) => {
            const scene = scenes.find(scene => scene.order === action.order);
            const target = action.kind === "restart" || !scene || scene.questions.length < 2
              ? undefined : result.rows.find(row=>row.order === action.order && row.status === (action.kind === "doQuiz" ? "unattempted" : "differs"));
            return <AaosButton key={action.kind} variant={index === 0 ? "primary" : "secondary"}
              disabled={disabled} onClick={() => jump(action.order, target?.question.id)}>{labels[action.kind]}</AaosButton>;
          })}
        </div>
        {result.rows.length > 0 && <details className="course-review-questions">
          <summary>逐题复盘 · {result.rows.length} 题</summary>
          <label className="course-list-filter">按作答状态筛选
            <select value={filter} onChange={event => { setFilter(event.target.value as ReviewFilter); setVisible(REVIEW_BATCH); }}>
              <option value="all">全部题目（{result.rows.length}）</option>
              {Object.entries(reviewLabels).map(([status, label]) => <option key={status} value={status}>
                {label}（{result.counts[status as keyof typeof reviewLabels]}）
              </option>)}
            </select>
          </label>
          <p className="course-list-count" role="status">显示 {Math.min(visible, filtered.length)} / {filtered.length} 题</p>
          {!filtered.length ? <p>此状态下暂无题目。</p> : <ol className="course-review-question-list" aria-label="所选状态的题目">
            {filtered.slice(0, visible).map(row => {
              const sceneIndex = scenes.findIndex(scene => scene.order === row.order);
              const scene = scenes[sceneIndex];
              const questionIndex = scene?.questions.findIndex(question => question.id === row.question.id) ?? -1;
              if (sceneIndex < 0 || questionIndex < 0) return null;
              return <li key={row.id}>
                <span className="course-review-question-location">第 {sceneIndex + 1} 节 · 第 {questionIndex + 1} 题</span>
                <p>{row.question.question}</p>
                <span className="course-review-status" data-review-status={row.status}>{reviewLabels[row.status]}</span>
                <AaosButton variant="secondary" disabled={disabled}
                  aria-label={`返回第 ${sceneIndex + 1} 节第 ${questionIndex + 1} 题`}
                  onClick={() => jump(row.order, row.question.id)}>返回这道题</AaosButton>
              </li>;
            })}
          </ol>}
          {visible < filtered.length && <AaosButton variant="secondary"
            onClick={() => setVisible(previous => previous + REVIEW_BATCH)}>显示更多题目</AaosButton>}
        </details>}
        <p>修改或重新提交作答后，请重新打开本课复盘以更新统计。</p>
      </>}
    </section>
  </>;
}
