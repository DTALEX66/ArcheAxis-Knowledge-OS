import { driver, type Driver, type Side, type State } from "driver.js";
import "driver.js/dist/driver.css";

import { focusVisibleTarget } from "./focus";

export type GuideStage = {
  page: string;
  selector?: string;
  targets?: readonly string[];
  prepare?: string;
  panel?: string;
  blocked?: string;
  title: string;
  description: string;
  next?: string;
  side?: Side;
  path?: string;
  /** Explanations stay folded until requested, so they do not crowd a small target. */
  details?: { result: string; retry: string };
  whenReady?: { selector: string; description: string };
  focusTarget?: boolean;
};
type TourOptions = {
  stages?: readonly GuideStage[];
  startAt?: number;
  onShown?: (step: number) => void;
  onWaiting?: (waiting: boolean) => void;
  onStop?: (finished: boolean) => void;
  onExitPractice?: () => void;
  alreadyAtStart?: boolean;
  restore?: HTMLElement | null;
};
const stages: readonly GuideStage[] = [
  { page: "16", prepare: '[data-guide="import-originals-tab"]', selector: '[data-guide="first-original"]', title: "1 / 3 · 导入一份资料", description: "选择一份本地文件，先保留原件。保存确认后去阅读页，识别结果另行核对。", next: "去阅读页",
    details:{result:"在原件目录按文件名找回。导入完成后可点「查看文件与解析结果」。", retry:"结果未知先查原请求。暂不导入，也能在阅读页新建笔记。"} },
  // Keep the stable reader as the entry point while the list/document loads.
  // Once opened, follow the real control so a full-height spread stays legible.
  { page: "03", targets: ['[data-guide="reader-create-draft"]',
      '.stitch-reader-page [data-guide="reader-source"]:enabled[aria-pressed="false"]',
      '.stitch-reader-page .document-editor .ProseMirror', '.stitch-reader-page[data-stitch-library="reader"]'],
    title: "2 / 3 · 打开内容", description: "点「打开原件」或选择已保存文档，在可编辑的正文写一句话。也可新建原创笔记。正式编辑会自动保存。", next: "看保存位置",
    whenReady:{selector:'[data-guide="reader-create-draft"]', description:"先核对原件。要写笔记，点「创建可编辑草稿」保留关联，再在正文补充文字。原件保持不变。"},
    details:{result:"从资料库的阅读与编辑重开。原件供对照，修改正文不会改写原文件。", retry:"只有原件时请查看解析结果，或新建独立笔记。"} },
  { page: "03", selector: '[data-guide="document-save"], [data-guide="new-note"]', side:"top", title: "3 / 3 · 写下并保存", description: "写完请点「保存草稿」并核对版本。还要编辑可按 Esc。结束提示不会代为保存。", next: "结束操作提示",
    details:{result:"在资料库重开正文，或点「版本」核对修订。正式编辑也会自动保存。", retry:"保存未确认时保留文字，核对冲突、权限或草稿状态，再决定是否重试。"} },
] as const;

// Dockview can finish positioning a retained pane *after* Driver measures
// its first frame, without a window resize. Never observe the popover itself.
function followTarget(element: HTMLElement, instance: Driver) {
  let frame = 0;
  let last = "";
  function queue() {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (!element.isConnected) return;
      const {left, top, width, height} = element.getBoundingClientRect();
      const bounds = [left, top, width, height].map(Math.round).join("/");
      if (bounds !== last) {
        last = bounds;
        instance.refresh();
      }
    });
  }
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(queue);
  // A button may keep its dimensions while its parent pane grows or shrinks.
  for (let node: HTMLElement | null = element; node && node !== document.body; node = node.parentElement) {
    observer?.observe(node);
  }
  document.addEventListener("scroll", queue, true);
  document.addEventListener("transitionend", queue, true);
  document.addEventListener("animationend", queue, true);
  queue();
  return () => {
    observer?.disconnect();
    window.cancelAnimationFrame(frame);
    document.removeEventListener("scroll", queue, true);
    document.removeEventListener("transitionend", queue, true);
    document.removeEventListener("animationend", queue, true);
  };
}

const barriers = '.aaos-dialog-content, [role="alertdialog"], dialog[open]';
const unavailableParent = '[hidden],[aria-hidden="true"],[inert],[data-sideglass-active-view="false"]';

function rendered(element: HTMLElement) {
  if (!element.isConnected || element.closest(unavailableParent)) return false;
  // WebView2 may retain a non-empty box for the children of closed details.
  // Only the first summary of each closed ancestor is actually exposed.
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement && !parent.open &&
      !parent.querySelector(":scope > summary")?.contains(element)) return false;
  }
  // The file picker intentionally overlays a visible label with its native input.
  const nativePicker = element.matches('label.exchange-choose-file > input[type="file"]');
  if (element.checkVisibility && !element.checkVisibility({checkOpacity:!nativePicker,checkVisibilityCSS:true})) return false;
  const rect = element.getClientRects()[0];
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  const style = getComputedStyle(element);
  return style.visibility !== "hidden" && style.visibility !== "collapse" && style.display !== "none";
}

function reachable(element: HTMLElement) {
  if (!document.elementFromPoint) return true;
  const rect = element.getBoundingClientRect();
  const left = Math.max(0,rect.left), top = Math.max(0,rect.top);
  const right = Math.min(innerWidth,rect.right), bottom = Math.min(innerHeight,rect.bottom);
  if (right <= left || bottom <= top) return false;
  const hit = document.elementFromPoint((left+right)/2,(top+bottom)/2);
  return !!hit && element.contains(hit);
}

function findTarget(stage: GuideStage) {
  const scope = document.querySelector<HTMLElement>(".app-shell[data-cabin-page]");
  if (scope && stage.page !== "GLOBAL-COLLAB" && scope.dataset.cabinPage !== stage.page) return;
  // Settings keeps inactive panels mounted. Wait for the requested panel itself,
  // so a similarly named navigation item cannot impersonate its controls.
  const root = stage.panel ? Array.from(document.querySelectorAll<HTMLElement>(stage.panel)).find(rendered) : document;
  if (!root) return;
  const controls = 'button,summary,textarea,input,select,[role="tab"],h2,h3';
  // The shared rail portals only the current branch. Never select a hidden
  // sibling or mistake a “back” button for its parent label.
  const targets = stage.targets ?? [stage.selector!];
  const rail = stage.targets && !stage.panel && !stage.focusTarget && stage.page === "05"
    ? ['.fusion-rail [data-rail-back]', '.knowledge-rail-collapse[aria-expanded="false"]'] : [];
  for (const name of [...targets, ...rail]) {
    const selector = /^[a-z.#\[]/.test(name) ? name : undefined;
    for (const element of root.querySelectorAll<HTMLElement>(selector ?? controls)) {
      if (element.closest(".driver-popover, .first-use-guide, .usage-guide-steps")) continue;
      if (!name.startsWith(".guide-practice ") && element.closest(".guide-practice")) continue;
      if (!selector && element.hasAttribute("data-rail-back")) continue;
      if (!selector && ![element.getAttribute("aria-label"), element.title,
        element.querySelector(".aaos-rail-label")?.firstChild?.textContent?.trim(),
        element.querySelector(".aaos-rail-label")?.textContent?.trim(), element.textContent?.trim()].includes(name)) continue;
      if (!rendered(element)) continue;
      return element;
    }
  }
}

/** One presentation adapter for the original three stops, contextual tips and the isolated exercise. */
export function beginFirstUseTour(onPage: (page: string) => boolean | void | "pending",
  onUnavailable: (message: string) => void, options: TourOptions = {}) {
  const flow = options.stages ?? stages;
  let active: Driver | null = null;
  let stopped = false;
  let cancelWait: (() => void) | undefined;
  let watch: MutationObserver | undefined;
  let stopFollowing: (() => void) | undefined;
  let owner: HTMLElement | null = null;
  let retarget = 0;
  const origin = options.restore ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  function release() {
    cancelWait?.(); watch?.disconnect(); stopFollowing?.();
    window.cancelAnimationFrame(retarget); retarget = 0;
    const old = active; active = null; old?.destroy();
    // React may remove the target before Driver can rediscover the original parent.
    owner?.classList.remove("driver-active-element-parent","driver-active-element-parent-no-scroll");
    owner = null;
  }
  function stop(finished = false) {
    if (stopped) return;
    stopped = true;
    window.removeEventListener("keydown", escape, true);
    release();
    options.onWaiting?.(false);
    if (!document.querySelector(barriers) && !origin?.closest('[data-sideglass-active-view="false"]')) {
      focusVisibleTarget(origin, document.querySelector('.fusion-rail [aria-current="page"]'));
    }
    options.onStop?.(finished);
  }
  function escape(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229 || document.querySelector(barriers)) return;
    if (event.key === "Tab" && active) {
      // Driver's default focus loop omits rich text, file inputs and summary.
      const {popover,activeElement}: State = active.getState();
      if (!(popover?.wrapper instanceof HTMLElement) || !(activeElement instanceof HTMLElement)) return;
      const focusable = 'button,input,textarea,select,a[href],summary,[contenteditable=true],[tabindex]';
      const candidates = [activeElement, ...activeElement.querySelectorAll<HTMLElement>(focusable),
        ...popover.wrapper.querySelectorAll<HTMLElement>(focusable)].filter(element =>
          element.tabIndex >= 0 && !element.matches(":disabled") && rendered(element));
      if (!candidates.length) return;
      const at = candidates.findIndex(item => item === document.activeElement);
      const next = at < 0 ? 0 : (at + (event.shiftKey ? -1 : 1) + candidates.length) % candidates.length;
      event.preventDefault(); event.stopImmediatePropagation(); candidates[next].focus();
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault(); event.stopImmediatePropagation(); stop();
  }
  window.addEventListener("keydown", escape, true);
  function unavailable(message: string) { stop(); onUnavailable(message); }
  function target(stage: GuideStage): Promise<HTMLElement | null> {
    return new Promise(resolve => {
      let settled = false;
      let candidate: HTMLElement | undefined;
      let stable = 0;
      const finish = (value: HTMLElement | null) => {
        if (settled) return;
        settled = true; observer.disconnect();
        window.clearTimeout(timer); window.clearInterval(poll); window.clearTimeout(announce); window.clearTimeout(stable);
        cancelWait = undefined; options.onWaiting?.(false); resolve(value);
      };
      const find = () => {
        if (stopped) { finish(null); return; }
        const element = document.querySelector(barriers) ? undefined : findTarget(stage);
        if (element === candidate) return;
        window.clearTimeout(stable);
        candidate = element;
        if (!element) return;
        // A routed skeleton or an old rail can be replaced during the same render.
        stable = window.setTimeout(() => {
          if (!document.querySelector(barriers) && element === findTarget(stage)) finish(element);
          else { candidate = undefined; find(); }
        }, stage.targets ? 100 : 32);
      };
      const observer = new MutationObserver(find);
      const timer = window.setTimeout(() => finish(null), 3000);
      const announce = window.setTimeout(() => options.onWaiting?.(true), 300);
      // Layout-only changes (Dockview, closed panels) may not mutate the target.
      const poll = window.setInterval(find, 160);
      cancelWait = () => finish(null);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      find();
    });
  }
  async function show(index: number, attempts = 0) {
    const stage = flow[index];
    if (stopped) return;
    if (!stage) { stop(); return; }
    try {
      if (!attempts && !options.stages && index < 2 && !(options.alreadyAtStart && index === (options.startAt ?? 0))) {
        const navigation = onPage(stage.page);
        if (navigation === "pending") { stop(); return; }
        if (navigation === false) {
          unavailable("页面尚未切换。请先处理当前草稿或操作，再继续引导。"); return;
        }
      }
      if (!attempts && stage.prepare) {
        const tab = await target({ ...stage, targets:[stage.prepare] });
        if (stopped) return;
        if (!tab) { unavailable("导入区域暂未出现。请从导入导出页选择原件与转换，再继续引导；原进度已保留。"); return; }
        // The only automatic interaction is selecting the existing import display tab.
        if (tab.matches('[data-guide="import-originals-tab"]') && tab.getAttribute("aria-pressed") !== "true") tab.click();
      }
      const element = await target(stage);
      if (stopped) return;
      if (!element || !rendered(element)) {
        if (document.querySelector(barriers)) { stop(); return; }
        unavailable(stage.blocked ?? "操作控件暂未出现。请先" + (stage.path ? "打开「" + stage.path + "」，展开对应分区或选择资料" : "打开一份文档或新建笔记") + "，再从使用引导继续；原进度已保留。");
        return;
      }
      if (element.matches(':disabled,[aria-disabled="true"]')) {
        unavailable("这个控件当前不可用。请到「" + (stage.path ?? stage.title) + "」检查连接、权限或所需资料，恢复后再继续。");
        return;
      }
      element.scrollIntoView?.({ block:"nearest", inline:"nearest", behavior:"instant" });
      if (!reachable(element)) {
        element.scrollIntoView?.({block:"center",inline:"nearest",behavior:"instant"});
        if (!reachable(element)) {
          unavailable("位置暂时被遮挡。展开「" + (stage.path ?? stage.title) + "」或关闭浮层，再继续提示。");
          return;
        }
      }
      const instance = driver({
        animate:false, smoothScroll:false, allowClose:true, allowKeyboardControl:false,
        disableActiveInteraction:false, overlayClickBehavior:"close", overlayOpacity:.35, stagePadding:5, stageRadius:10,
        popoverClass:"aaos-first-use-tour", closeBtnLabel:"暂停操作提示",
        onDestroyed: () => { if (active === instance) { active = null; stop(); } },
      });
      function pauseDisabledTarget(): boolean {
        if (!element?.isConnected || !element.matches(':disabled,[aria-disabled="true"]')) return false;
        unavailable("这个控件当前不可用。若操作已完成，请在业务页核对结果；否则等待当前操作完成，或到「" + (stage.path ?? stage.title) + "」检查连接、权限和所需资料，再从使用引导继续。提示未视为完成。");
        return true;
      }
      function advance() {
        if (active !== instance) return;
        // Availability can change in the same dispatch turn, before the
        // mutation observer receives the disabled state. Do not advance.
        if (pauseDisabledTarget()) return;
        if (!options.stages && index === 1 && element && !element.querySelector(stages[2].selector!)) {
          const original = element.matches('[data-guide="reader-create-draft"]');
          const choice = original ? element : element.querySelector<HTMLElement>('.reader-choice-scroll [data-open-row]');
          if (choice) {
            const message = instance.getState().popover?.description;
            if (message) {
              message.setAttribute("aria-live", "polite");
              const prompt = original ? "这里是只读原件。请先点「创建可编辑草稿」并写下笔记，再看保存位置。" :
                "请先选择要打开的文档。打开后，再点“看保存位置”。";
              if (message.firstChild?.nodeType === Node.TEXT_NODE) message.firstChild.textContent = prompt;
              else message.prepend(prompt);
            }
            choice.focus(); instance.refresh(); return;
          }
        }
        release();
        if (index === flow.length - 1) stop(true); else void show(index + 1);
      }
      active = instance;
      owner = element.parentElement;
      let description = stage.whenReady && element.matches(stage.whenReady.selector)
        ? stage.whenReady.description : stage.description;
      if (!options.stages && index === 1 && element.matches('[data-guide="reader-source"]')) {
        description = "点「原件」并排对读，原始文件只供核对。需要写笔记时，在正文补充自己的观察。";
      } else if (!options.stages && index === 1 && element.matches(".ProseMirror")) {
        description = "点正文，写下你的观察。正式编辑会自动保存，原件不会被改写。写完再看保存位置。";
      } else if (!options.stages && index === 2 && element.matches('[data-guide="new-note"]')) {
        description = "请先点“新建原创笔记”，结束提示不会代为创建或保存。";
      } else if (element.matches("[data-rail-back]")) {
        description = "先点箭头返回上一级，提示会跟到对应的分组。" + description;
      } else if (element.matches(".knowledge-rail-collapse")) {
        description = "先展开主侧栏，查看当前专题的操作。" + description;
      } else if (stage.targets && element.textContent?.trim() === "导入第一份资料") {
        description = "暂无可选资料。先导入一份资料，打开后按 F1 继续。" + description;
      }
      instance.highlight({ element, popover: {
        showButtons: stage.next ? ["next", "close"] : ["close"],
        title: stage.title,
        side:!options.stages && element.matches(".ProseMirror") ? "top" : stage.side,
        align:stage.side === "left" ? "end" : "start",
        description,
        nextBtnText:stage.next, doneBtnText:stage.next,
        onNextClick:advance, onDoneClick:advance,
        onPopoverRender: popover => {
          popover.description.setAttribute("aria-live", "polite");
          if (options.onExitPractice) {
            const leave = document.createElement("button");
            leave.type = "button";
            leave.className = "guide-exit-practice";
            leave.textContent = "退出演示";
            leave.onclick = () => { stop(); options.onExitPractice?.(); };
            popover.footer.style.display = "flex";
            // With close-only steps Driver hides the entire footer but leaves
            // its default paging controls enabled inside. Show only our exit.
            if (stage.next) popover.footer.prepend(leave);
            else popover.footer.replaceChildren(leave);
          }
          if (!stage.details) return;
          const details = document.createElement("details");
          const summary = document.createElement("summary");
          summary.textContent = "结果位置与排查";
          details.append(summary);
          for (const text of [stage.details.result, stage.details.retry]) {
            const line = document.createElement("p"); line.textContent = text; details.append(line);
          }
          details.ontoggle = () => { if (active === instance) instance.refresh(); };
          popover.description.append(details);
        },
      } });
      if (stage.focusTarget && !element.matches(":disabled")) element.focus({ preventScroll:true });
      options.onShown?.(index);
      stopFollowing = followTarget(element, instance);
      watch = new MutationObserver(records => {
        const shell = document.querySelector<HTMLElement>(".app-shell[data-cabin-page]");
        if (document.querySelector(barriers) ||
          (shell && stage.page !== "GLOBAL-COLLAB" && shell.dataset.cabinPage !== stage.page)) {
          stop(); return;
        }
        // A visible active control can be disabled by a pending save, a
        // connection change or a permission check without leaving the DOM.
        if (rendered(element) && pauseDisabledTarget()) return;
        // A safe starting point (refresh, disclosure, list) can outlive a
        // lazy-loaded editor. Follow the more specific control without clicking it.
        const follow = () => {
          retarget = 0;
          if (stopped || active !== instance) return;
          if (rendered(element) && (!stage.targets || element === findTarget(stage))) return;
          release();
          if (attempts < 4) void show(index,attempts+1);
          else unavailable("控件已切换，提示已暂停。请从本页使用引导继续。");
        };
        if (!rendered(element)) { window.cancelAnimationFrame(retarget); follow(); return; }
        if (!retarget && stage.targets && stage.targets.length > 1 && records.some(change =>
          change.attributeName !== "style" && change.attributeName !== "class" &&
          !(change.target instanceof Element && change.target.closest(".driver-popover, .driver-overlay")))) {
          retarget = window.requestAnimationFrame(follow);
        }
      });
      watch.observe(document.body, { childList:true, subtree:true, attributes:true,
        attributeFilter:["hidden","aria-hidden","open","aria-expanded","aria-pressed","disabled","aria-disabled","inert","style","class","data-sideglass-active-view","data-cabin-page"] });
    } catch { if (!stopped) unavailable("操作提示暂未打开，完整引导和已有进度仍可继续使用。"); }
  }
  void show(options.startAt ?? 0);
  return () => stop();
}
