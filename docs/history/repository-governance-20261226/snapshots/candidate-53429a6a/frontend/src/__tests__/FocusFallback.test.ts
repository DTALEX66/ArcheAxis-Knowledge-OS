// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { focusVisibleTarget, workspaceDialogOpen } from "../presentation/focus";

function put<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement = document.body): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  parent.appendChild(el);
  return el;
}

afterEach(() => { document.body.replaceChildren(); });

describe("focusVisibleTarget", () => {
  it("uses the actual command trigger when Ctrl+K opened with body as the prior focus", () => {
    const trigger = put("button");
    expect(document.activeElement).toBe(document.body);
    focusVisibleTarget(document.body, trigger);
    expect(document.activeElement).toBe(trigger);
  });

  it("falls back when a visible opener no longer accepts focus", () => {
    const oldOpener = put("div");
    const region = put("section");
    region.tabIndex = -1;
    focusVisibleTarget(oldOpener, region);
    expect(document.activeElement).toBe(region);
  });

  it("preserves a real focusable opener instead of jumping to fallback", () => {
    const opener = put("button");
    const fallback = put("button");
    focusVisibleTarget(opener, fallback);
    expect(document.activeElement).toBe(opener);
  });

  it("uses a visible fallback for an unavailable opener", () => {
    const parked = put("section");
    parked.setAttribute("inert", "");
    const opener = put("button", parked);
    const fallback = put("button");
    focusVisibleTarget(opener, fallback);
    expect(document.activeElement).toBe(fallback);
  });

  it("returns to the visible collapsed summary, not the concealed opener", () => {
    const details = put("details");
    const summary = put("summary", details);
    const opener = put("button", details);
    const fallback = put("button");
    focusVisibleTarget(opener, fallback);
    expect(document.activeElement).toBe(summary);
  });

  it("does not restore focus into any hidden or disabled target", () => {
    const current = put("input");
    current.focus();
    const preferred = put("button");
    preferred.disabled = true;
    const fallback = put("button");
    fallback.hidden = true;
    focusVisibleTarget(preferred, fallback);
    expect(document.activeElement).toBe(current);
  });
});

describe("workspaceDialogOpen", () => {
  it("recognizes a visible modal even if its container is not programmatically focusable", () => {
    const dialog = put("section");
    dialog.setAttribute("role", "dialog");
    expect(workspaceDialogOpen()).toBe(true);
    dialog.hidden = true;
    expect(workspaceDialogOpen()).toBe(false);
  });
});
