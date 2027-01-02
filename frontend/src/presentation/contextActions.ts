import { workspaceDialogOpen } from "./focus";

export type ContextAction = {
  id: string;
  label: string;
  group: string;
  reason?: string;
  confirm?: string;
  current: () => boolean;
  run: () => void | Promise<void>;
};

const groups = {
  open: "open", read: "open", resume: "open", source: "open", details: "open",
  inspect: "open", history: "open", revisit: "open", compare: "open", review: "open",
  copy: "copy", search: "view", filter: "view", sort: "view", view: "view", refresh: "view",
  create: "edit", import: "edit", edit: "edit", record: "edit", cite: "edit",
  favorite: "edit", collection: "edit", save: "edit", verify: "edit", undo: "edit", redo: "edit",
  restore: "edit", remove: "edit", export: "edit", retry: "task", cancel: "task", batch: "batch",
} as const;
type Command = keyof typeof groups;
const surfaceSelector = "[data-context-surface]";
const commandSelector = [
  "button[data-context-command]", "summary[data-context-command]", "input[data-context-command=search]",
  "input[type=checkbox][data-context-command=compare]", "input[type=file][data-context-command=import]", "[data-context-copy]",
].join(",");
const dialogSelector = '[role="dialog"],[role="alertdialog"],dialog[open]';

// Text and embedded viewers have their own selection, IME and clipboard behavior.
// No access to their values or to the system clipboard is needed to open a menu.
export function keepNativeMenu(target: Element): boolean {
  if (target.closest('input,textarea,select,option,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="searchbox"],.ProseMirror,.document-editor-input,.document-selection-actions,iframe,webview,embed,object,a[href],canvas,video,audio,[data-context-native]')) return true;
  const selection = target.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) return false;
  // containsNode can exclude the container when its text alone is selected.
  for (let i = 0; i < selection.rangeCount; ++i)
    if (selection.getRangeAt(i).intersectsNode(target)) return true;
  return false;
}

// A surrounding toolbar may include an editor or a rendered preview. Its
// document must never register commands by supplying similarly named markup.
function fromContent(control: HTMLElement): boolean {
  return !!control.closest('[contenteditable]:not([contenteditable="false"]),.ProseMirror,[data-context-native],[role="textbox"],[role="searchbox"]');
}

function shown(target: Element): boolean {
  if (!target.isConnected || target.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element instanceof HTMLDetailsElement && !element.open &&
        !element.querySelector(":scope > summary")?.contains(target)) return false;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  return true;
}

export function contextAvailable(target: Element): boolean {
  return shown(target) && (!workspaceDialogOpen() || !!target.closest(dialogSelector));
}

function disabled(control: HTMLElement, command: Command): string | undefined {
  if (control.closest('[aria-busy="true"]')) return "正在处理，请稍后再试";
  if (control.matches(":disabled") || control.closest('[aria-disabled="true"],[data-context-disabled="true"]'))
    return control.dataset.contextReason || control.getAttribute("aria-description") || "当前状态下不可用";
  if (["edit", "task", "batch"].includes(groups[command]) &&
      control.closest('[aria-readonly="true"],[data-context-readonly="true"]')) return "当前为只读";
  if (control.hasAttribute("data-context-copy") && !navigator.clipboard?.writeText) return "此环境不支持剪贴板写入";
  if (["remove", "cancel", "export"].includes(command) && !control.dataset.contextConfirm?.trim() && !control.hasAttribute("data-context-review")) return "需先确认操作";
}

function labelFor(control: HTMLElement): string {
  return (control.dataset.contextCopy || control.dataset.contextLabel || control.getAttribute("aria-label")
    || control.textContent?.trim() || control.title || "").trim();
}

/** Commands are opt-in. Use only controls belonging to the closest object.
 * Recheck the same element, object/version, selection and permission after the
 * popup and again after confirmation. Never resolve another row by index. */
export function surfaceCommands(surface: HTMLElement): ContextAction[] {
  const identity = surface.dataset.contextIdentity;
  const owner = surface.dataset.contextSurface;
  const controls = Array.from(surface.querySelectorAll<HTMLElement>(commandSelector));
  if (surface.matches(commandSelector)) controls.unshift(surface);
  const actions: ContextAction[] = [];
  for (const control of controls) {
    if (control.closest(surfaceSelector) !== surface || fromContent(control) || !shown(control)) continue;
    const copy = control.hasAttribute("data-context-copy");
    const command = copy ? "copy" : control.dataset.contextCommand as Command;
    if (!Object.hasOwn(groups, command)) continue;
    const label = labelFor(control);
    if (!label) continue;
    const value = copy ? control.textContent?.trim() : undefined;
    if (copy && (!value || !control.matches("strong,b,span,h2,h3,h4,code,blockquote") || control.childElementCount)) continue;
    const confirm = control.dataset.contextConfirm;
    const binding = control.dataset.contextBinding;
    const focusOnly = control.hasAttribute("data-context-focus");
    const current = () => contextAvailable(control) && !fromContent(control) && control.closest(surfaceSelector) === surface
      && owner === surface.dataset.contextSurface && identity === surface.dataset.contextIdentity
      && label === labelFor(control) && confirm === control.dataset.contextConfirm && binding === control.dataset.contextBinding
      && focusOnly === control.hasAttribute("data-context-focus")
      && (copy ? control.hasAttribute("data-context-copy") && !control.childElementCount && value === control.textContent?.trim()
        : command === control.dataset.contextCommand) && !disabled(control, command);
    actions.push({
      id: command + "-" + actions.length, group: groups[command], label, confirm,
      reason: disabled(control, command), current,
      run: () => {
        if (value) return navigator.clipboard.writeText(value);
        if (focusOnly || control instanceof HTMLInputElement && command === "search") control.focus();
        else if (control.matches('button[role="combobox"]')) {
          // Radix ignores a programmatic click after mouse use. Open its real
          // listbox with the same keyboard command as a focused trigger.
          control.focus();
          control.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
        } else control.click();
      },
    });
  }
  const order = ["open", "copy", "view", "edit", "task", "batch"];
  return actions.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}
