/** AAOS adapters based on selected shadcn structure and Radix interactions.
 * Upstream snapshots and MIT notices are recorded in THIRD_PARTY_NOTICES.md.
 */
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { GlassSurface } from "./GlassSurface";
import { OpticalLayer } from './OpticalLayer';
import type { GlassMaterial } from "./GlassSurface";
import { focusVisibleTarget } from "../presentation/focus";
import "./primitives.css";

function classes(...values: Array<string | undefined | false>) {
  return values.filter(Boolean).join(" ");
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  busy?: boolean;
  disabledReason?: string;
};

export const AaosButton = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function AaosButton({ variant = "secondary", busy, disabledReason, disabled, className, children, type = "button", ...props }, ref) {
    const blocked = Boolean(disabled || busy);
    return <button {...props} ref={ref} type={type} className={classes("aaos-button", className)} data-variant={variant}
      aria-busy={busy || undefined} aria-description={disabledReason} disabled={blocked} title={disabledReason || props.title}>
      {children}{busy ? <span className="aaos-sr-only">，处理中</span> : null}
      {blocked && disabledReason ? <small aria-hidden="true" className="aaos-action-reason"> · {disabledReason}</small> : null}
    </button>;
  },
);

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string; labelClassName?: string; help?: string; error?: string };
export const AaosField = React.forwardRef<HTMLInputElement, FieldProps>(
  function AaosField({ label, labelClassName, help, error, id, className, ...props }, ref) {
    const generated = React.useId();
    const inputId = id ?? generated;
    const described = [props["aria-describedby"], help ? `${inputId}-help` : undefined, error ? `${inputId}-error` : undefined].filter(Boolean).join(" ") || undefined;
    return <div className="aaos-field">
      <label className={labelClassName} htmlFor={inputId}>{label}</label>
      <input {...props} ref={ref} id={inputId} className={classes("aaos-input", className)} aria-invalid={error ? true : props["aria-invalid"]} aria-describedby={described} />
      {help ? <p id={`${inputId}-help`} className="aaos-help">{help}</p> : null}
      {error ? <p id={`${inputId}-error`} className="aaos-error" role="alert">{error}</p> : null}
    </div>;
  },
);

type DialogProps = {
  material?: Extract<GlassMaterial, "floating">;
  role?: "dialog" | "alertdialog";
  title: string;
  description: string;
  /** Use when the controls themselves already give the same instruction. */
  brief?: boolean;
  trigger?: React.ReactElement;
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  overlayClassName?: string;
  contentClassName?: string;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
};

export function AaosDialog({ role = "dialog", title, description, brief, trigger, children, open, onOpenChange, overlayClassName, contentClassName, material, onOpenAutoFocus, onCloseAutoFocus, onEscapeKeyDown }: DialogProps) {
  // Controlled prompts have no Radix trigger. Remember the opener before focus
  // enters the portal, but leave explicit return policies and nested views alone.
  const opener = React.useRef<HTMLElement | null>(null);
  const remember = (event: Event) => {
    const element = document.activeElement;
    opener.current = !trigger && !onCloseAutoFocus && element instanceof HTMLElement && element !== document.body
      ? element : null;
    onOpenAutoFocus?.(event);
  };
  const restore = (event: Event) => {
    const previous = opener.current;
    opener.current = null;
    if (onCloseAutoFocus) { onCloseAutoFocus(event); return; }
    if (trigger || !previous || event.defaultPrevented) return;
    event.preventDefault();
    const focused = document.activeElement;
    if (focused === document.body || !focused || (event.target instanceof Node && event.target.contains(focused))) {
      focusVisibleTarget(previous, null);
    }
  };
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    {trigger ? <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger> : null}
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={classes("aaos-dialog-overlay", overlayClassName)} />
      <DialogPrimitive.Content data-glass-surface={material} role={role} className={classes("aaos-dialog-content", contentClassName)} onOpenAutoFocus={remember} onCloseAutoFocus={restore} onEscapeKeyDown={event => {
        // During composition Escape cancels the IME selection, not the surrounding dialog.
        if (event.isComposing || event.keyCode === 229) event.preventDefault();
        else onEscapeKeyDown?.(event);
      }}>
        {material === 'floating' && <OpticalLayer role="floating"/>}
        <DialogPrimitive.Title className="aaos-dialog-title">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description className={brief ? "aaos-sr-only" : "aaos-help"}>{description}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}

type TabsProps = {
  orientation?: "horizontal" | "vertical";
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  tabs: ReadonlyArray<{ id: string; label: string; content: React.ReactNode; disabled?: boolean }>;
};

export function AaosTabs({ orientation = "horizontal", value, onValueChange, label, tabs }: TabsProps) {
  const list = <TabsPrimitive.List aria-label={label} className="aaos-tabs-list">
    {tabs.map((tab) => <TabsPrimitive.Trigger key={tab.id} value={tab.id} disabled={tab.disabled} className="aaos-tab">{tab.label}</TabsPrimitive.Trigger>)}
  </TabsPrimitive.List>;
  return <TabsPrimitive.Root orientation={orientation} value={value} onValueChange={onValueChange} activationMode="manual">
    {orientation === "vertical"
      ? <GlassSurface as="div" material="sidebar" className="tide-section-rail aaos-tabs-rail">{list}</GlassSurface>
      : list}
    {tabs.map((tab) => <TabsPrimitive.Content key={tab.id} value={tab.id} className="aaos-tab-panel">{tab.content}</TabsPrimitive.Content>)}
  </TabsPrimitive.Root>;
}

export interface AaosConfirmRequest {
  title: string;
  description: string;
  /** 动词文案，例如「离开并放弃草稿」；不用「确定」这类含糊词。 */
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "neutral" | "danger";
}

export interface AaosPromptRequest {
  title: string;
  description: string;
  label: string;
  defaultValue?: string;
  confirmLabel: string;
  cancelLabel?: string;
}

/** Resolver lives in a ref so settling never runs inside a state updater. */
function usePendingRequest<Options, Value>(initial: Value) {
  const [options, setOptions] = React.useState<Options | null>(null);
  const resolveRef = React.useRef<((value: Value) => void) | null>(null);
  const settle = React.useCallback((value: Value) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setOptions(null);
    resolve?.(value);
  }, []);
  const open = React.useCallback((next: Options, fallback: Value) => {
    // A second request supersedes the first; the earlier caller must not hang.
    resolveRef.current?.(fallback);
    return new Promise<Value>((resolve) => {
      resolveRef.current = resolve;
      setOptions(next);
    });
  }, []);
  // Unmounting with a pending request must release the awaiting caller.
  React.useEffect(() => () => { resolveRef.current?.(initial); resolveRef.current = null; }, [initial]);
  return { options, settle, open };
}

export function useAaosConfirm(): {
  request: (options: AaosConfirmRequest) => Promise<boolean>;
  dialog: React.ReactElement;
} {
  const { options, settle, open } = usePendingRequest<AaosConfirmRequest, boolean>(false);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const request = React.useCallback((next: AaosConfirmRequest) => open(next, false), [open]);
  const dialog = <AaosDialog role="alertdialog" title={options?.title ?? ""} description={options?.description ?? ""}
    open={options !== null} onOpenChange={(next) => { if (!next) settle(false); }}
    contentClassName="aaos-confirm-dialog"
    onOpenAutoFocus={(event) => { event.preventDefault(); cancelRef.current?.focus(); }}>
    <div className="aaos-dialog-actions">
      <AaosButton ref={cancelRef} variant="secondary" onClick={() => settle(false)}>{options?.cancelLabel ?? "取消"}</AaosButton>
      <AaosButton variant={options?.tone === "danger" ? "danger" : "primary"} onClick={() => settle(true)}>{options?.confirmLabel ?? "确认"}</AaosButton>
    </div>
  </AaosDialog>;
  return { request, dialog };
}

export function useAaosPrompt(): {
  /** 取消返回 null，与 window.prompt 语义一致。 */
  request: (options: AaosPromptRequest) => Promise<string | null>;
  dialog: React.ReactElement;
} {
  const { options, settle, open } = usePendingRequest<AaosPromptRequest, string | null>(null);
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);
  const request = React.useCallback((next: AaosPromptRequest) => {
    setValue(next.defaultValue ?? "");
    setError("");
    return open(next, null);
  }, [open]);
  const submit = React.useCallback(() => {
    // An empty submission must not silently create an empty value.
    if (!value.trim()) { setError("请填写内容。"); return; }
    settle(value);
  }, [settle, value]);
  const dialog = <AaosDialog role="dialog" title={options?.title ?? ""} description={options?.description ?? ""}
    open={options !== null} onOpenChange={(next) => { if (!next) settle(null); }}
    contentClassName="aaos-confirm-dialog"
    onOpenAutoFocus={(event) => { event.preventDefault(); inputRef.current?.focus(); }}>
    <form className="aaos-prompt-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <AaosField ref={inputRef} label={options?.label ?? ""} value={value} error={error || undefined}
        onChange={(event) => { setValue(event.target.value); if (error) setError(""); }} />
      <div className="aaos-dialog-actions">
        <AaosButton variant="secondary" onClick={() => settle(null)}>{options?.cancelLabel ?? "取消"}</AaosButton>
        <AaosButton type="submit" variant="primary">{options?.confirmLabel ?? "确认"}</AaosButton>
      </div>
    </form>
  </AaosDialog>;
  return { request, dialog };
}
