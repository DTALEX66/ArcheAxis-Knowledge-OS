import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Menu, MenuOptions } from "@tauri-apps/api/menu";
import { useAaosConfirm } from "../design-system/AaosPrimitives";
import { focusVisibleTarget, workspaceDialogOpen } from "../presentation/focus";
import { contextAvailable, keepNativeMenu, surfaceCommands, type ContextAction } from "../presentation/contextActions";
import { useConsoleWindow } from "./ConsoleWindow";
import "./WorkspaceContextMenu.css";

type Context = {
  x: number;
  y: number;
  target: HTMLElement;
  ticket: number;
  restore: () => void;
  ownerCurrent: () => boolean;
  actions: ContextAction[];
};
type Props = {
  onPage: (page: string) => void;
  onCompanion: () => void;
  onInspector: () => void;
  companionOpen: boolean;
  inspectorOpen: boolean;
  disabled?: boolean;
  workspaceActions?: boolean;
};

export function WorkspaceContextMenu(props: Props) {
  const consoleWindow = useConsoleWindow();
  const current = useRef({ props, consoleWindow });
  current.current = { props, consoleWindow };
  const [context, setContext] = useState<Context | null>(null);
  const [feedback, setFeedback] = useState("");
  const menuElement = useRef<HTMLDivElement>(null);
  const nativeMenu = useRef<Menu | null>(null);
  const generation = useRef(0);
  const { request, dialog } = useAaosConfirm();

  const closeNative = useCallback(() => {
    const previous = nativeMenu.current;
    nativeMenu.current = null;
    if (previous) void previous.close().catch(() => {});
  }, []);
  const dismiss = useCallback(() => {
    ++generation.current;
    setContext(null);
    closeNative();
  }, [closeNative]);

  const invoke = useCallback(async (action: ContextAction, snapshot: Context) => {
    if (action.reason || snapshot.ticket !== generation.current) return;
    const ticket = ++generation.current;
    setContext(null);
    if (contextAvailable(snapshot.target)) snapshot.restore();
    try {
      if (action.confirm) {
        if (!action.current() || current.current.props.disabled) {
          setFeedback("对象或权限已变化，请重新打开菜单。");
          return;
        }
        const approved = await request({
          title: action.label, description: action.confirm, confirmLabel: action.label, tone: "danger",
        });
        if (!approved) return;
        // Let the dialog release its focus trap and restore the owner's aria state.
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
      if (ticket !== generation.current) return;
      if (current.current.props.disabled || !contextAvailable(snapshot.target) || !action.current()) {
        setFeedback("对象或权限已变化，请重新打开菜单。");
        return;
      }
      await action.run();
    } catch {
      if (ticket === generation.current) setFeedback("此操作未完成，请在原位置重试。");
    }
  }, [request]);

  useEffect(() => {
    let dragging = false;
    const startDrag = () => { dragging = true; dismiss(); };
    const endDrag = () => { dragging = false; };
    const windowActions = (): ContextAction[] => {
      const state = current.current;
      if (workspaceDialogOpen() || state.props.workspaceActions === false) return [];
      const actions: ContextAction[] = [];
      const add = (id: string, label: string, run: ContextAction["run"]) =>
        actions.push({ id, label, run, group: "window",
          current: () => !workspaceDialogOpen() && current.current.props.workspaceActions !== false &&
            (id === "companion" ? state.props.companionOpen === current.current.props.companionOpen
              : id === "inspector" ? state.props.inspectorOpen === current.current.props.inspectorOpen
              : state.consoleWindow?.mode === current.current.consoleWindow?.mode) });
      if (state.consoleWindow && state.consoleWindow.mode !== "compact") {
        add("expand", state.consoleWindow.mode === "full" ? "还原主控台" : "铺满主控台", () => current.current.consoleWindow?.toggle());
        add("reset", "复位主控台位置与大小", () => current.current.consoleWindow?.reset());
      }
      add("companion", state.props.companionOpen ? "收起知知" : "显示知知", () => current.current.props.onCompanion());
      add("inspector", state.props.inspectorOpen ? "收起相关资料" : "显示相关资料", () => current.current.props.onInspector());
      return actions;
    };

    // Keep the existing OS window menu. Object commands share the app's accessible
    // popover on both hosts so their disabled reasons and confirmation are visible.
    const popup = async (snapshot: Context, native: boolean) => {
      const { actions, ticket, x, y } = snapshot;
      if (native) {
        let created: Menu | null = null;
        try {
          const [{ Menu }, { LogicalPosition }] = await Promise.all([import("@tauri-apps/api/menu"), import("@tauri-apps/api/dpi")]);
          if (ticket !== generation.current) return;
          const items: NonNullable<MenuOptions["items"]> = actions.map(action => ({
            id: action.id, text: action.label, enabled: !action.reason, action: () => void invoke(action, snapshot),
          }));
          created = await Menu.new({ items });
          if (ticket !== generation.current) { await created.close(); return; }
          nativeMenu.current = created;
          await created.popup(new LogicalPosition(x, y));
          // The OS popup holds its menu resource until the next invocation or unmount.
          return;
        } catch {
          if (nativeMenu.current === created) closeNative();
          else if (created) void created.close().catch(() => {});
        }
      }
      if (ticket === generation.current) setContext(snapshot);
    };

    const open = (event: MouseEvent | KeyboardEvent) => {
      const hit = event.target;
      if (!(hit instanceof Element) || event.defaultPrevented || hit.closest(".workspace-context-menu")) return;
      dismiss();
      setFeedback("");
      // Check the actual hit first. A viewer, editable region or selection inside
      // a button keeps its own context menu, including on decorative descendants.
      if (dragging || current.current.props.disabled || keepNativeMenu(hit) || hit.closest("[hidden],[inert]")) return;
      const owner = hit.closest("button");
      const decoration = hit.closest('svg,[aria-hidden="true"]');
      const target = owner && decoration && owner.contains(decoration) &&
        owner.closest("[data-context-surface]") === hit.closest("[data-context-surface]")
        ? owner : hit instanceof HTMLElement ? hit : null;
      if (!target || !contextAvailable(target)) return;
      const surface = target.closest<HTMLElement>("[data-context-surface]");
      const actions = surface ? surfaceCommands(surface) : windowActions();
      if (!actions.length) return;
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      const keyboard = event instanceof KeyboardEvent;
      const x = keyboard ? rect.left + 12 : event.clientX;
      const y = keyboard ? rect.top + Math.min(rect.height, 28) : event.clientY;
      const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const opener = target.closest<HTMLElement>("button,a[href],[tabindex],summary") ?? previous;
      const restore = () => focusVisibleTarget(opener, previous);
      const surfaceOwner = surface?.dataset.contextSurface, identity = surface?.dataset.contextIdentity;
      const ownerCurrent = () => contextAvailable(target) && target.closest("[data-context-surface]") === surface &&
        surface?.dataset.contextSurface === surfaceOwner && surface?.dataset.contextIdentity === identity;
      void popup({ x, y, target, ticket: generation.current, restore, ownerCurrent, actions }, !surface && "__TAURI_INTERNALS__" in window);
    };
    const rightClick = (event: MouseEvent) => {
      if ("pointerType" in event && event.pointerType === "touch") return;
      open(event);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) open(event);
    };
    document.addEventListener("contextmenu", rightClick);
    document.addEventListener("keydown", keyboard);
    document.addEventListener("dragstart", startDrag);
    document.addEventListener("dragend", endDrag);
    document.addEventListener("drop", endDrag);
    window.addEventListener("blur", endDrag);
    return () => {
      ++generation.current;
      closeNative();
      document.removeEventListener("contextmenu", rightClick);
      document.removeEventListener("keydown", keyboard);
      document.removeEventListener("dragstart", startDrag);
      document.removeEventListener("dragend", endDrag);
      document.removeEventListener("drop", endDrag);
      window.removeEventListener("blur", endDrag);
    };
  }, [closeNative, dismiss, invoke]);

  useLayoutEffect(() => {
    const menu = menuElement.current;
    if (!context || !menu) return;
    // A parked view, replaced fixed object or newly opened dialog may invalidate
    // an already visible menu without a pointer event. Close that snapshot,
    // but do not return focus to an obsolete owner or a different object.
    const dismissStaleOwner = () => {
      if (context.ticket === generation.current && !context.ownerCurrent()) dismiss();
    };
    if (!context.ownerCurrent()) { dismissStaleOwner(); return; }
    const ownerObserver = new MutationObserver(dismissStaleOwner);
    ownerObserver.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ["hidden", "inert", "aria-hidden", "style", "class", "open", "role",
        "data-context-surface", "data-context-identity"],
    });
    // A dialog keeps focus inside its own portal. The browser top layer avoids
    // its transform or scroll container clipping a nested context menu.
    if (menu.closest('[role="dialog"],[role="alertdialog"],dialog[open]') && typeof menu.showPopover === "function") {
      menu.setAttribute("popover", "manual");
      try { menu.showPopover(); } catch { menu.removeAttribute("popover"); }
    }
    const rect = menu.getBoundingClientRect();
    const gutter = Math.max(8, Math.min(24, (window.innerWidth - rect.width) / 2));
    menu.style.left = Math.max(gutter, Math.min(context.x, window.innerWidth - rect.width - gutter)) + "px";
    menu.style.top = Math.max(8, Math.min(context.y, window.innerHeight - rect.height - 8)) + "px";
    (menu.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? menu).focus({ preventScroll: true });
    const outside = (event: Event) => { if (event.target instanceof Node && !menu.contains(event.target)) dismiss(); };
    const escape = (event: KeyboardEvent) => {
      if (!event.isComposing && event.keyCode !== 229 && event.key === "Escape" && menu.contains(document.activeElement)) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        context.restore();
      }
    };
    window.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      ownerObserver.disconnect();
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [context, dismiss]);

  return <>
    {dialog}
    {createPortal(<>
      {context && <div ref={menuElement} className="workspace-context-menu" role="menu" tabIndex={-1}
        aria-label="当前位置操作" style={{ left: context.x, top: context.y }}
        onContextMenu={event => event.preventDefault()} onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === "Escape" || event.key === "Tab") {
            event.preventDefault(); event.stopPropagation(); dismiss(); context.restore(); return;
          }
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (!buttons.length) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault(); event.stopPropagation();
            if (!event.repeat && index >= 0) buttons[index].click();
            return;
          }
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : event.key === "ArrowDown" ? (index + 1) % buttons.length
            : event.key === "ArrowUp" ? (index - 1 + buttons.length) % buttons.length : -1;
          if (next >= 0) { event.preventDefault(); event.stopPropagation(); buttons[next].focus(); }
        }}>
        {context.actions.map((action, index) => <div key={action.id} role="none">
          {index > 0 && context.actions[index - 1].group !== action.group && <div role="separator"/>}
          <button role="menuitem" aria-label={action.label} aria-description={action.reason} tabIndex={-1} type="button" disabled={!!action.reason}
            onClick={() => void invoke(action, context)}>
            {action.label}{action.reason && <small>{action.reason}</small>}
          </button>
        </div>)}
      </div>}
      {feedback && <div className="workspace-context-feedback" role="status">{feedback}<button type="button" aria-label="关闭操作提示" onClick={() => setFeedback("")}>×</button></div>}
    </>, context?.target.closest('[role="dialog"],[role="alertdialog"],dialog[open]') ?? document.body)}
  </>;
}
