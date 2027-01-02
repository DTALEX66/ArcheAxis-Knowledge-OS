import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanonicalExpressionBoard } from "../components/CanonicalExpressionBoard";
import { WorkspaceContextMenu } from "../components/WorkspaceContextMenu";
import { surfaceCommands } from "../presentation/contextActions";
import type { ExpressionDocument } from "../presentation/expression";

const value: ExpressionDocument = {
  schema: "archeaxis.expression/v1",
  nodes: [
    { id: "one", type: "text", x: 30, y: 150, width: 100, height: 100, text: "起点" },
    { id: "two", type: "text", x: 450, y: 150, width: 100, height: 100, text: "终点" },
  ],
  edges: [
    { id: "edge-one", fromNode: "one", toNode: "two", label: "第一条" },
    { id: "edge-two", fromNode: "one", toNode: "two", label: "第二条" },
  ],
};

function board(documentKey: string, change: (next: ExpressionDocument) => void, parent: () => void, readOnly = true) {
  return <>
    <section data-context-surface="expression" data-context-identity="parent-workspace">
      <button type="button" data-context-command="details" data-context-label="查看画布" onClick={parent}>查看画布</button>
      <CanonicalExpressionBoard value={value} onChange={change} documentKey={documentKey} readOnly={readOnly}/>
    </section>
    <WorkspaceContextMenu onPage={vi.fn()} onCompanion={vi.fn()} onInspector={vi.fn()} companionOpen={false} inspectorOpen={false}/>
  </>;
}
function menuAction() {
  const menu = screen.getByRole("menu", { name: "当前位置操作" });
  const items = within(menu).getAllByRole("menuitem");
  expect(items.map(item => item.getAttribute("aria-label"))).toEqual(["查看连线文字"]);
  expect(items[0]).toHaveFocus();
  return items[0];
}
afterEach(cleanup);

describe("P21 visible edge uses only its original read-only view action", () => {
  it("right-clicks a specific edge, cancels to its focus, then opens that edge by keyboard without writing", async () => {
    const change = vi.fn(), parent = vi.fn();
    render(board("document-A", change, parent));
    const second = screen.getByRole("button", { name: "连线 2: 第二条" });
    const firstInput = screen.getByLabelText("连线文字 1");
    const secondInput = screen.getByLabelText("连线文字 2");
    expect(second).toHaveAttribute("data-context-identity", JSON.stringify(["document-A", "edge-two"]));
    fireEvent.contextMenu(second);
    fireEvent.keyDown(menuAction(), { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(second).toHaveFocus();

    fireEvent.keyDown(second, { key: "F10", shiftKey: true });
    fireEvent.keyDown(menuAction(), { key: "Enter" });
    await waitFor(() => expect(secondInput).toHaveFocus());
    expect(firstInput).not.toHaveFocus();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(secondInput).toHaveValue("第二条");
    expect(secondInput).toHaveAttribute("readonly");

    // Do not replace the actual text editor's native context behavior.
    fireEvent.contextMenu(secondInput);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();
    expect(parent).not.toHaveBeenCalled();
  });

  it("uses the existing pointer action and expires an old menu when its document identity changes", async () => {
    const change = vi.fn(), parent = vi.fn();
    const view = render(board("document-A", change, parent, false));
    const first = screen.getByRole("button", { name: "连线 1: 第一条" });
    fireEvent.contextMenu(first);
    fireEvent.click(menuAction());
    await waitFor(() => expect(screen.getByLabelText("连线文字 1")).toHaveFocus());
    expect(change).not.toHaveBeenCalled();

    fireEvent.contextMenu(first);
    menuAction();
    const oldAction = surfaceCommands(first)[0];
    expect(oldAction.current()).toBe(true);
    view.rerender(board("document-B", change, parent, false));
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(oldAction.current()).toBe(false);
    expect(screen.getByRole("button", { name: "连线 1: 第一条" }))
      .toHaveAttribute("data-context-identity", JSON.stringify(["document-B", "edge-one"]));
    expect(change).not.toHaveBeenCalled();
    expect(parent).not.toHaveBeenCalled();
  });

  it("keeps the existing disabled focused-view condition and does not promote an unavailable edge", () => {
    const change = vi.fn();
    render(<CanonicalExpressionBoard value={value} onChange={change} documentKey="document-A" focused/>);
    const first = screen.getByRole("button", { name: "连线 1: 第一条" });
    expect(first).toBeDisabled();
    const actions = surfaceCommands(first);
    expect(actions.map(action => action.label)).toEqual(["查看连线文字"]);
    expect(actions[0].reason).toBeTruthy();
    expect(actions[0].current()).toBe(false);
    expect(change).not.toHaveBeenCalled();
  });
});
