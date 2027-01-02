import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { CheckSquare, X } from "lucide-react";
import { pinKey, sameScope, scopeOf, type ResourceItem, type ResourcePage, type ResourceScope } from "../api/personalResources";
import { AaosButton as Button, AaosDialog, AaosField } from "../design-system/AaosPrimitives";
import { AaosSelect } from "../design-system/AaosSelect";
import { MotionCue } from "../components/MotionCue";
import { itemTitle, kindLabel } from "./resourceLabels";
import type { BatchAction, BatchRequest, BatchStatus } from "./useResourceDirectory";

const operations = [
  { value: "favorite_add", label: "加入收藏" }, { value: "favorite_remove", label: "取消收藏" },
  { value: "collection_add", label: "加入集合" }, { value: "collection_remove", label: "移出集合" },
] as const;
type Operation = BatchAction["action"];

function statusText({confirmed, state}: BatchStatus, index: number) {
  if (index < confirmed) return "已确认";
  if (index > confirmed || state === "stopped") return "未处理";
  return state === "running" ? "正在处理" : state === "rejected" ? "未成功" : "结果未知";
}

type Options = {
  active: boolean; page?: ResourcePage; rows: ResourceItem[]; error: string;
  waiting: boolean; organizeMany: (request: BatchRequest) => Promise<void>;
};

/** Only opaque pin keys survive a filter. No titles, permissions or selection
 * survive a workspace change, an error or leaving this page. */
export function useResourceBatch({ active, page, rows, waiting, error, organizeMany }: Options) {
  const [picking, setPicking] = useState(false);
  const [keys, setKeys] = useState(() => new Set<string>());
  const [operation, setOperation] = useState<Operation>("favorite_add");
  const [name, setName] = useState("");
  const [review, setReview] = useState<string[]>();
  const [report, setReport] = useState<BatchStatus>();
  const [stopping, setStopping] = useState(false);
  const controller = useRef<AbortController>();
  const toggle = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const scope = useRef<ResourceScope>();
  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = undefined;
    setReview(undefined);
    setReport(undefined);
    setKeys(new Set());
    setPicking(false);
    setName("");
    setStopping(false);
  }, []);
  const invalidate = !active || !!error || !!(page && scope.current && !sameScope(scope.current, page));
  useLayoutEffect(() => {
    if (invalidate) reset();
    if (page) scope.current = scopeOf(page);
  }, [invalidate, page, reset]);
  useLayoutEffect(() => () => { controller.current?.abort(); controller.current = undefined; }, []);

  const eligible = picking ? rows.filter(item => item.permissions.organize) : [];
  const byPin = new Map(eligible.map(item => [pinKey(item.pin), item]));
  const shown = Array.from(byPin.keys()).filter(key => keys.has(key));
  const hidden = keys.size - shown.length;
  const selected = review ?? [];
  const running = report?.state === "running";
  const collections = page?.collections ?? [];
  const needsName = operation === "collection_add" || operation === "collection_remove";
  const invalidName = needsName && (!name.trim() || (operation === "collection_remove" && !collections.includes(name.trim())));
  const canRun = !waiting && !report && !invalidName && !!selected.length && selected.every(key => byPin.has(key));
  const mark = useCallback((key: string, checked: boolean) => setKeys(previous => {
    const next = new Set(previous);
    if (checked) next.add(key);
    else next.delete(key);
    return next;
  }), []);
  const dismiss = () => {
    if (running) {
      controller.current?.abort();
      setStopping(true);
      return;
    }
    if (report) {
      const confirmed = selected.slice(0, report.confirmed);
      setKeys(previous => {
        const next = new Set(previous);
        for (const key of confirmed) next.delete(key);
        return next;
      });
    }
    setReview(undefined);
    setReport(undefined);
    setStopping(false);
    setName("");
  };
  const submit = async () => {
    if (!canRun || controller.current) return;
    const action: BatchAction = operation === "favorite_add" || operation === "favorite_remove"
      ? { action: operation } : { action: operation, name: name.trim() };
    const batch = new AbortController();
    controller.current = batch;
    setReport({ state: "running", confirmed: 0 });
    await organizeMany({
      pins: selected.map(key => byPin.get(key)!.pin), action, signal: batch.signal,
      progress: next => { if (controller.current === batch) setReport(next); },
    });
    if (controller.current === batch) controller.current = undefined;
  };
  const button = <Button ref={toggle} data-context-command="view" data-context-reason="当前没有可整理的资源" className="resource-batch-toggle" aria-pressed={picking}
    disabled={!picking && !rows.some(row => row.permissions.organize)}
    onClick={() => picking ? reset() : setPicking(true)}><CheckSquare size={16} aria-hidden/>{picking ? "退出多选" : "多选"}</Button>;
  const strip = picking && !invalidate && <div className="resource-batch-strip" role="group" aria-label="批量整理">
    <span aria-live="polite">已选 {keys.size} 项{hidden > 0 && ` · 当前列表外 ${hidden} 项不参与操作`}</span>
    <Button variant="ghost" disabled={waiting || eligible.length === shown.length}
      onClick={() => setKeys(previous => new Set([...previous, ...byPin.keys()]))}>选中已显示的 {eligible.length} 项</Button>
    <Button variant="ghost" disabled={!keys.size} onClick={() => setKeys(new Set())}>清空选择</Button>
    <Button variant="primary" ref={trigger} data-context-command="batch" data-context-label={"核对所选资源 · "+shown.length} data-context-reason={waiting ? "请等待资源更新" : "请先选择可整理的资源"} disabled={!shown.length || waiting}
      onClick={() => { setOperation("favorite_add"); setReview(shown); }}>整理所选 · {shown.length}</Button>
    <AaosDialog title="核对所选资源" description="按下方顺序整理固定版本，遇到问题即停止。"
      material="floating" contentClassName="resource-batch-dialog" open={!!review}
      onOpenChange={open => { if (!open) dismiss(); }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        const target = trigger.current;
        (target && !target.disabled ? target : toggle.current)?.focus({ preventScroll: true });
      }}>
      {review && <>
        <div className="resource-batch-fields">
          <AaosSelect<Operation> label="整理方式" value={operation} disabled={!!report}
            options={operations.map(option => ({...option, disabled: option.value === "collection_remove" && !collections.length}))}
            onValueChange={next => { setOperation(next); setName(next === "collection_remove" ? collections[0] ?? "" : ""); }}/>
          {operation === "collection_add" && <AaosField label="集合名称" placeholder="已有或新集合" maxLength={80}
            value={name} disabled={!!report} onChange={event => setName(event.target.value)}/>}
          {operation === "collection_remove" && <AaosSelect label="集合" value={name} disabled={!!report}
            options={collections.map(value => ({ value, label: value }))} onValueChange={setName}/>}
        </div>
        <ol className="resource-batch-items" aria-label="所选固定版本" tabIndex={0}>
          {selected.map((key, index) => {
            const item = byPin.get(key);
            const title = item ? itemTitle(item) : "第 " + (index + 1) + " 项";
            return <li key={key}>
              <span>{title}{item && <small>{kindLabel(item.category)} · {item.version ? "版本 " + item.version : "固定版本 " + item.pin.revision.slice(0,8)}</small>}</span>
              {report ? <strong>{statusText(report, index)}</strong> :
                <Button variant="ghost" aria-label={"移除 " + title} onClick={() => {
                  mark(key, false);
                  if (selected.length === 1) dismiss();
                  else setReview(selected.filter(value => value !== key));
                }}><X size={16} aria-hidden/></Button>}
            </li>;
          })}
        </ol>
        <div role="status" className="resource-batch-status">
          <MotionCue kind="feedback" phase={!report ? "rest" : running ? "working" : report.state === "finished" ? "confirmed" : "attention"}/>
          {report ? <span>{running ? stopping ? "正在等待当前项" : "正在整理" : report.state === "finished" ? "整理完成" : "已停止"}
            {" · 已确认 "}{report.confirmed} / {selected.length}{report.reason && "。" + report.reason}</span> :
            <span>可从清单移除单项，原件和正文都会保留。</span>}
        </div>
        <div className="resource-batch-actions">
          {!report && <Button onClick={dismiss}>取消</Button>}
          {!report ? <Button variant="primary" disabled={!canRun} onClick={() => void submit()}>确认处理 {selected.length} 项</Button> :
            <Button onClick={dismiss} disabled={running && stopping}>{running ? "停止后续操作" : "关闭"}</Button>}
        </div>
      </>}
    </AaosDialog>
  </div>;
  return { picking, keys, shown, mark, button, strip, exit: () => { reset(); toggle.current?.focus(); } };
}
