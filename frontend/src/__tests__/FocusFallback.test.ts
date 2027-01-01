// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusVisibleTarget, workspaceDialogOpen } from "../presentation/focus";

function put<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement = document.body): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  parent.appendChild(el);
  return el;
}

function svgNode(parent:HTMLElement=document.body) {
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  const node=document.createElementNS("http://www.w3.org/2000/svg","g");
  node.setAttribute("role","button");node.setAttribute("tabindex","0");svg.append(node);parent.append(svg);
  return node;
}
afterEach(() => { vi.restoreAllMocks();document.body.replaceChildren(); });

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

  it("restores the actual keyboard-focusable SVG graph node",()=>{
    const node=svgNode(),fallback=put("button");
    fallback.focus();focusVisibleTarget(node,fallback);
    expect(document.activeElement).toBe(node);
  });
  it.each(["disabled","hidden","inert","aria-hidden","disconnected","unfocusable","throwing"] as const)("uses fallback when an SVG graph opener becomes %s",kind=>{
    const parent=put("section"),node=svgNode(parent),fallback=put("button");
    if(kind==="disabled")node.setAttribute("aria-disabled","true");
    if(kind==="hidden")parent.hidden=true;
    if(kind==="inert")parent.setAttribute("inert","");
    if(kind==="aria-hidden")parent.setAttribute("aria-hidden","true");
    if(kind==="disconnected")parent.remove();
    if(kind==="unfocusable")node.removeAttribute("tabindex");
    if(kind==="throwing")vi.spyOn(node,"focus").mockImplementation(()=>{throw new Error("cannot focus");});
    focusVisibleTarget(node,fallback);expect(document.activeElement).toBe(fallback);
  });
  it("returns to the collapsed summary when a graph node is concealed",()=>{
    const details=put("details"),summary=put("summary",details),node=svgNode(details),fallback=put("button");
    focusVisibleTarget(node,fallback);expect(document.activeElement).toBe(summary);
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
    // Disabled modal content still gates workspace shortcuts while visible.
    dialog.setAttribute("aria-disabled","true");
    expect(workspaceDialogOpen()).toBe(true);
    dialog.hidden = true;
    expect(workspaceDialogOpen()).toBe(false);
  });
});
