import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useRef, useState } from "react";
import type { DocumentDto } from "../api/generated/core-contract";
import { AaosIcon } from "./AaosIcon";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import type { LessonPromptDraft } from "../presentation/coreWorkingState";
import { lessonPromptLimit, proposeLessonPrompt } from "../presentation/lessonPrompt";
import { sameValue } from "../presentation/exchangeProof";
import { documentPin, readSelectedMaterial, type OutlineMode } from "../presentation/openMaicGeneration";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";

type Props = {
  original: string;
  initial: string | null;
  mode: OutlineMode;
  material: DocumentDto | null;
  onApply: (text: string) => void;
  onClose: () => void;
};

export function LessonPromptDialog({ original, initial, mode, material, onApply, onClose }: Props) {
  const working = useOptionalCoreWorkingState();
  const [candidate, setCandidate] = useState(() => initial ?? proposeLessonPrompt(original, mode));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const candidateField = useRef<HTMLTextAreaElement>(null);
  const pin = material && documentPin(material);
  const scope = working?.server;
  // Workspace identity stays fixed. Only an acknowledged save advances our local draft revision.
  const opened = useRef(scope);
  const [previous, setPrevious] = useState(() => scope?.state?.openmaic_prompt_draft);
  const draft: LessonPromptDraft = { original, candidate, mode, material: pin };
  const problem = lessonPromptLimit(candidate, mode);
  const tooLong = Array.from(original).length > 8000 || Array.from(candidate).length > 16000;
  const available = scope && !scope.recovery_requires_confirmation && !scope.openmaic_prompt_unavailable;
  const unchanged = sameValue(previous, draft);
  const canSave = available && !tooLong && !!(original.trim() || candidate.trim()) && !unchanged;

  async function commit(action: "apply" | "save") {
    if (locked.current || !working || !scope) return;
    if (action === "apply" ? !pin || problem : !canSave) return;
    locked.current = true;
    // Keep focus inside the dialog while the submit buttons are disabled.
    candidateField.current?.focus();
    setBusy(true);
    setMessage("");
    setError("");
    try {
      // A refresh of the material list cannot move this preview to another revision.
      if (pin) {
        try { await readSelectedMaterial(pin); }
        catch {
          setError("无法核对资料的固定版本。已保留原文和候选。");
          return;
        }
      }
      const now = working.session.getSnapshot();
      if (!opened.current || !now.server || opened.current.workspace_id !== now.server.workspace_id
        || opened.current.restore_epoch !== now.server.restore_epoch
        || now.state.pending_openmaic || !["ready", "unsaved"].includes(now.status)) {
        setError("工作区已变化，请重新核对资料。");
        return;
      }
      if (action === "save") {
        await working.session.saveLessonPrompt(draft, previous);
        setPrevious(draft);
        setMessage("草稿已保存。");
      } else {
        onApply(candidate);
      }
    } catch {
      setError(action === "save" ? "未确认保存。原文与候选还在，请核对工作进度。"
        : "无法核对资料的固定版本，未应用候选。");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <AaosDialog open title="增强提示词" description="本地规则起草，应用后仍需确认生成。"
    contentClassName="lesson-prompt-dialog" onOpenChange={next => { if (!next && !locked.current) onClose(); }}>
    <div className="lesson-prompt-pin" aria-label="提示词资料">
      {pin && material ? <>
        <strong>{documentDisplayTitle(material.title)} · v{pin.version}</strong>
        <span>{material.source_id && material.source_revision != null ? "已关联原件" : "出处待确认"}</span>
        <details><summary>固定版本详情<AaosIcon name="Expand" size={14} /></summary>
          <p>资料 ID <code>{pin.document_id}</code></p>
          <p>SHA-256 <code>{pin.content_sha256}</code></p>
        </details>
      </> : <span>资料待确认 · 出处待确认</span>}
    </div>
    <div className="lesson-prompt-compare">
      <label>原文<textarea aria-label="原文" className="aaos-input" readOnly value={original} /></label>
      <label>候选提示词<textarea ref={candidateField} aria-label="候选提示词" className="aaos-input" value={candidate} readOnly={busy}
        onChange={event => { setCandidate(event.target.value); setMessage(""); setError(""); }} /></label>
    </div>
    <div className="lesson-prompt-status" aria-live="polite">
      {error ? <span role="alert">{error}</span> : message || problem ||
        (tooLong ? "草稿过长，未截断。请缩短后保存。" :
          scope?.openmaic_prompt_unavailable ? "旧草稿暂不可读，无法覆盖。" :
          previous && !unchanged ? "保存将替换上次的新课草稿。" :
          !pin ? "请先选择资料，再应用候选。" : "")}
    </div>
    <div className="lesson-prompt-actions">
      <AaosButton disabled={busy || !canSave} onClick={() => void commit("save")}>保存草稿</AaosButton>
      <AaosButton className="ghost" variant="ghost" disabled={busy} onClick={onClose}>取消</AaosButton>
      <AaosButton className="primary" variant="primary" disabled={busy || !pin || !!problem || !scope}
        onClick={() => void commit("apply")}>应用候选</AaosButton>
    </div>
  </AaosDialog>;
}
