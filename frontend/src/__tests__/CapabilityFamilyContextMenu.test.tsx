import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanonicalCapabilitiesSpace } from "../spaces/CanonicalCapabilitiesSpace";
import { WorkspaceContextMenu } from "../components/WorkspaceContextMenu";

const bridge = vi.hoisted(() => ({ coreCommand: vi.fn() }));
vi.mock("../api/core", () => bridge);
afterEach(() => { cleanup(); bridge.coreCommand.mockReset(); });

describe("collapsed capability family uses its own registered disclosure context action", () => {
  it.each([
    ["CAP-0050", false],
    ["CAP-0080", true],
  ] as const)("uses the visible family action for %s without promoting its authority", (id, planned) => {
    const navigate = vi.fn(), onOpenPage = vi.fn(), companion = vi.fn(), inspector = vi.fn();
    const { container } = render(<>
      <CanonicalCapabilitiesSpace onNavigate={navigate} onOpenPage={onOpenPage}/>
      <WorkspaceContextMenu onPage={onOpenPage} onCompanion={companion} onInspector={inspector}
        companionOpen={false} inspectorOpen={false}/>
    </>);
    const family = container.querySelector<HTMLDetailsElement>(`[data-context-identity="${id}"] .capability-family-group`)!;
    const summary = family.querySelector("summary")!;
    expect(family.open).toBe(false);
    fireEvent.contextMenu(summary);
    const menu = screen.getByRole("menu", { name: "当前位置操作" });
    expect(within(menu).getAllByRole("menuitem").map(button => button.getAttribute("aria-label"))).toEqual(["展开能力族"]);
    const expand = within(menu).getByRole("menuitem", { name: "展开能力族" });
    expect(expand).toHaveFocus();
    fireEvent.keyDown(expand, { key: "Enter" });
    expect(family.open).toBe(true);
    expect(summary).toHaveFocus();

    fireEvent.contextMenu(summary);
    const openMenu = screen.getByRole("menu", { name: "当前位置操作" });
    // A disclosed existing family still has its original details action; a
    // future family never acquires an executable context command.
    expect(within(openMenu).getAllByRole("menuitem").map(button => button.getAttribute("aria-label")))
      .toEqual(planned ? ["收起能力族"] : ["查看能力详情", "收起能力族"]);
    if (planned) expect(family).toHaveTextContent("仅规划 · 未接入");
    fireEvent.click(within(openMenu).getByRole("menuitem", { name: "收起能力族" }));
    expect(family.open).toBe(false);
    expect(summary).toHaveFocus();
    expect(bridge.coreCommand).not.toHaveBeenCalled();
    expect(onOpenPage).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(companion).not.toHaveBeenCalled();
    expect(inspector).not.toHaveBeenCalled();
  });
});
