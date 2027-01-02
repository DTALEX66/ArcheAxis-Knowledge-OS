import {useId, type Ref} from "react";

/**
 * The preview is list metadata, not an identity-checked answer. Keep the
 * original task label and read action; make the visible question actionable.
 */
export function MachineReceiptRowButton({
  label, preview, selected, onOpen, buttonRef,
}: {
  label: string;
  preview: string;
  selected: boolean;
  onOpen: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const previewId=useId(), observationId=useId();
  return <button type="button" className="machine-task-row-button" ref={buttonRef}
    data-context-command="inspect" data-context-label="查看任务记录"
    aria-pressed={selected} aria-label={label}
    aria-describedby={preview ? previewId+" "+observationId : observationId} onClick={onOpen}>
    {preview ? <span id={previewId} className="machine-task-question-preview">{preview}</span> : null}
    <span className="machine-task-row-meta">
      <span className={preview ? undefined : "machine-task-row-title"}>{label}</span>
      <span id={observationId} className="machine-receipt-observation">列表记录 · 未核对</span>
    </span>
  </button>;
}
