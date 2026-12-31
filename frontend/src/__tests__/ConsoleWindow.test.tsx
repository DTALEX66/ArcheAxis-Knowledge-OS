import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConsoleWindow, constrainConsole, defaultConsoleRect, stitchConsoleRect, workspaceConsoleRect } from "../components/ConsoleWindow";
import { TopNavBar } from "../components/TopNavBar";

function viewport(mode: "default" | "fullscreen") {
  const [width, height] = mode === "default" ? [1280, 800] : [1920, 1080];
  vi.stubGlobal("innerWidth", width);
  vi.stubGlobal("innerHeight", height);
  fireEvent(window, new Event("resize"));
}
function scene() {
  return render(<ConsoleWindow><div className="app-shell cabin-shell"><TopNavBar breadcrumbs={[{ label: "资料库" }]} /><input aria-label="保留的草稿" defaultValue="未保存文字" /></div></ConsoleWindow>);
}
function geometry() { return (document.querySelector(".console-window") as HTMLElement).style; }
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("single console geometry (SIMULATED, no layout qualification)", () => {
  it("restores explicit presentation choices while preserving the mounted document and manual geometry on ordinary renders", () => {
    viewport("fullscreen");
    const tree=(mode:"companion"|"focus"|"compare",revision=0)=><ConsoleWindow presentation="stitch" workspaceLayout={mode} workspaceLayoutRevision={revision}><div className="app-shell cabin-shell"><TopNavBar breadcrumbs={[]}/><input aria-label="布局保留草稿" defaultValue="原稿"/></div></ConsoleWindow>;
    const view=render(tree("companion"));const draft=screen.getByLabelText("布局保留草稿"),handle=screen.getByRole("button",{name:"移动主控台"});
    fireEvent.keyDown(handle,{key:"ArrowRight"});const moved=geometry().left;
    view.rerender(tree("companion"));expect(geometry().left).toBe(moved);
    view.rerender(tree("focus"));expect(geometry().width).toBe("1872px");expect(geometry().top).toBe("48px");expect(geometry().height).toBe("968px");
    view.rerender(tree("compare"));expect(geometry().width).toBe("1228.8px");
    fireEvent.keyDown(handle,{key:"ArrowRight"});view.rerender(tree("compare",1));
    expect(parseFloat(geometry().left)).toBeCloseTo(stitchConsoleRect({width:1920,height:1080}).x, 10);
    expect(screen.getByLabelText("布局保留草稿")).toBe(draft);expect(draft).toHaveValue("原稿");
    expect(workspaceConsoleRect({width:1280,height:800},"focus")).toEqual(stitchConsoleRect({width:1280,height:800}));
  });
  it("keeps Stitch's main window clear of its auxiliary column and reflows without replacing drafts", async () => {
    {
      const width = 1920, height = 1080;
      const rect = stitchConsoleRect({ width, height, topInset: 48, bottomInset: 64 });
      const sideLeft = width - rect.x - width * .29;
      expect(sideLeft - (rect.x + rect.width)).toBeCloseTo(20);
      expect(rect.y).toBeGreaterThanOrEqual(48);
      expect(rect.y).toBe(48);
      expect(rect.height).toBe(height - 112);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height - 64);
      expect(rect.width / width).toBeCloseTo(.64);
    }
    viewport("fullscreen");
    render(<ConsoleWindow presentation="stitch"><div className="app-shell cabin-shell"><TopNavBar breadcrumbs={[]}/><input aria-label="Stitch 草稿" defaultValue="保存原文"/></div></ConsoleWindow>);
    const input = screen.getByLabelText("Stitch 草稿"), user = userEvent.setup();
    expect(geometry().width).toBe("1228.8px"); expect(parseFloat(geometry().left)).toBeCloseTo(57.2);
    await user.click(screen.getByRole("button", { name: "铺满主控台" }));
    expect(parseFloat(geometry().width)).toBeCloseTo(1327.2);
    await user.click(screen.getByRole("button", { name: "还原主控台" }));
    expect(geometry().width).toBe("1228.8px");
    viewport("default");
    expect(parseFloat(geometry().left)+parseFloat(geometry().width)).toBeLessThanOrEqual(1280);
    expect(parseFloat(geometry().top)+parseFloat(geometry().height)).toBeLessThanOrEqual(800);
    expect(screen.getByLabelText("Stitch 草稿")).toBe(input); expect(input).toHaveValue("保存原文");
  });
  it("resizes from each additional edge or corner while preserving the opposite edge and cancelling safely", () => {
    class Pointer extends MouseEvent { pointerId: number; constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId ?? 1; } }
    vi.stubGlobal("PointerEvent", Pointer);
    viewport("fullscreen"); scene(); const input = screen.getByLabelText("保留的草稿");
    try {
      const cases = [
        ["w", 100, 0, [196, 79, 1628, 907]], ["n", 0, 100, [96, 179, 1728, 807]],
        ["e", 20, 0, [96, 79, 1748, 907]], ["s", 0, 20, [96, 79, 1728, 927]],
        ["nw", 100, 100, [196, 179, 1628, 807]], ["ne", 20, 100, [96, 179, 1748, 807]],
        ["sw", 100, 20, [196, 79, 1628, 927]],
      ] as const;
      for (const [edge, dx, dy, expected] of cases) {
        const handle = document.querySelector(`[data-console-edge="${edge}"]`)!;
        expect(handle).not.toBeNull();
        // fireEvent has no active OS pointer. Verify the request on the real handle.
        const capture = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => undefined);
        fireEvent.pointerDown(handle, { button: 0, pointerId: 8, clientX: 300, clientY: 300 });
        expect(capture).toHaveBeenCalledWith(8);
        fireEvent.pointerMove(handle, { pointerId: 8, clientX: 300 + dx, clientY: 300 + dy });
        expect([geometry().left, geometry().top, geometry().width, geometry().height]).toEqual(expected.map(value => `${value}px`));
        fireEvent.pointerCancel(handle, { pointerId: 8 });
        expect([geometry().left, geometry().top, geometry().width, geometry().height]).toEqual(["96px", "79px", "1728px", "907px"]);
        expect(screen.getByLabelText("保留的草稿")).toBe(input);
        expect(input).toHaveValue("未保存文字");
      }
      const corner = document.querySelector('[data-console-edge="nw"]')!;
      const cornerCapture = vi.spyOn(corner, "setPointerCapture").mockImplementation(() => undefined);
      fireEvent.pointerDown(corner, { button: 0, pointerId: 9, clientX: 300, clientY: 300 });
      expect(cornerCapture).toHaveBeenCalledWith(9);
      fireEvent.pointerMove(corner, { pointerId: 9, clientX: 3000, clientY: 3000 });
      expect([geometry().left, geometry().top, geometry().width, geometry().height]).toEqual(["1184px", "506px", "640px", "480px"]);
      fireEvent.keyDown(input, { key: "Escape" });
      expect(geometry().left).toBe("96px");
    } finally { vi.unstubAllGlobals(); }
  });

  it("clamps console bounds and respects desktop insets", () => {
    const desktop = { width: 1280, height: 800 };
    expect(constrainConsole({ x: -50, y: 800, width: 10, height: 900 }, desktop)).toEqual({ x: 0, y: 0, width: 640, height: 800 });
    expect(constrainConsole({ x: 9999, y: -10, width: 9999, height: 1 }, desktop)).toEqual({ x: 0, y: 0, width: 1280, height: 480 });
    expect(defaultConsoleRect(desktop)).toEqual({ x: 64, y: 56, width: 1152, height: 672 });
    expect(constrainConsole({ x: 0, y: -900, width: 1000, height: 900 }, { ...desktop, topInset: 48, bottomInset: 64 })).toEqual({ x: 0, y: 48, width: 1000, height: 688 });
  });

  it("moves/resizes by keyboard, preserves the mounted draft, and writes no layout storage", async () => {
    viewport("fullscreen"); scene(); const user = userEvent.setup();
    const input = screen.getByLabelText("保留的草稿"), storage = vi.spyOn(Storage.prototype, "setItem");
    const handle = screen.getByRole("button", { name: "移动主控台" }); handle.focus();
    expect(geometry().left).toBe("96px");
    await user.keyboard("{ArrowRight}{ArrowDown}{Shift>}{ArrowLeft}{ArrowUp}{/Shift}");
    expect(geometry().left).toBe("106px"); expect(geometry().top).toBe("89px");
    expect(geometry().width).toBe("1718px"); expect(geometry().height).toBe("897px");
    expect(screen.getByLabelText("保留的草稿")).toBe(input);
    expect(input).toHaveValue("未保存文字"); expect(storage).not.toHaveBeenCalled();
  });

  it("fills/restores/resets without replacing children", async () => {
    viewport("fullscreen"); scene(); const user = userEvent.setup(), input = screen.getByLabelText("保留的草稿");
    await user.click(screen.getByRole("button", { name: "铺满主控台" }));
    expect(geometry().width).toBe("1920px"); expect(screen.getByRole("button", { name: "移动主控台" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "还原主控台" })); expect(geometry().width).toBe("1728px");
    viewport("default");
    expect(document.querySelector(".console-window")).toHaveAttribute("data-console-mode", "floating");
    viewport("fullscreen");
    await user.click(screen.getByRole("button", { name: "复位主控台" }));
    expect(screen.getByLabelText("保留的草稿")).toBe(input);
    expect(geometry().width).toBe("1728px"); expect(input).toHaveValue("未保存文字");
  });

  it("uses pointer input with bounded resize and cancels gestures without moving from interactive controls", () => {
    class Pointer extends MouseEvent { pointerId: number; constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId ?? 1; } }
    vi.stubGlobal("PointerEvent", Pointer);
    viewport("fullscreen"); scene(); const header = document.querySelector(".stitch-window-title")!;
    try {
      const titleCapture = vi.spyOn(header, "setPointerCapture").mockImplementation(() => undefined);
      fireEvent.pointerDown(header, { button: 2, pointerId: 1, clientX: 100, clientY: 100 });
      expect(titleCapture).not.toHaveBeenCalled();
      fireEvent.pointerMove(header, { pointerId: 1, clientX: 200, clientY: 200 }); expect(geometry().left).toBe("96px");
      fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
      expect(titleCapture).toHaveBeenCalledWith(1);
      fireEvent.pointerMove(header, { pointerId: 2, clientX: 300, clientY: 300 }); expect(geometry().left).toBe("96px");
      fireEvent.pointerMove(header, { pointerId: 1, clientX: -900, clientY: -900 }); expect(geometry().left).toBe("0px");
      const input = screen.getByLabelText("保留的草稿"); input.focus();
      const ordinary = new KeyboardEvent("keydown", { key: "a", cancelable: true, bubbles: true });
      input.dispatchEvent(ordinary); expect(ordinary.defaultPrevented).toBe(false);
      fireEvent.keyDown(input, { key: "Escape" }); expect(geometry().left).toBe("96px"); expect(input).toHaveFocus();
      const resize = screen.getByRole("button", { name: "调整主控台大小" });
      const sizeCapture = vi.spyOn(resize, "setPointerCapture").mockImplementation(() => undefined);
      fireEvent.pointerDown(resize, { button: 0, pointerId: 3, clientX: 1400, clientY: 800 });
      expect(sizeCapture).toHaveBeenCalledWith(3);
      fireEvent.pointerMove(resize, { pointerId: 3, clientX: 0, clientY: 0 });
      expect(geometry().width).toBe("640px"); expect(geometry().height).toBe("480px");
      fireEvent.pointerUp(resize, { pointerId: 3 });
      fireEvent.pointerMove(resize, { pointerId: 3, clientX: 1500, clientY: 900 }); expect(geometry().width).toBe("640px");
    } finally { vi.unstubAllGlobals(); }
  });
});
