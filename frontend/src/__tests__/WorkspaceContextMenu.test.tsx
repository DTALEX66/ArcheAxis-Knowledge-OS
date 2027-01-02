import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConsoleWindow } from "../components/ConsoleWindow";
import { WorkspaceContextMenu } from "../components/WorkspaceContextMenu";

const native = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@tauri-apps/api/menu", () => ({ Menu: { new: native.create } }));
const props = () => ({ onPage: vi.fn(), onCompanion: vi.fn(), onInspector: vi.fn(), companionOpen: true, inspectorOpen: false });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); native.create.mockReset(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; });

describe("workspace context commands (SIMULATED; native popup is mocked)", () => {
  it("limits blank workspace commands to window controls and supports keyboard dismissal", async () => {
    const handlers = props();
    render(<ConsoleWindow><button>工作区</button><WorkspaceContextMenu {...handlers}/></ConsoleWindow>);
    const target = screen.getByRole("button", { name: "工作区" }); target.focus();
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 30, clientY: 40 });
    fireEvent(target, event); expect(event.defaultPrevented).toBe(true);
    expect(screen.getByRole("menu", { name: "当前位置操作" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "查看全部能力" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "收起知知" }));
    await waitFor(() => expect(handlers.onCompanion).toHaveBeenCalledOnce());
    fireEvent.keyDown(target, { key: "F10", shiftKey: true });
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByRole("menuitem", { name: "显示相关资料" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(screen.getByRole("menuitem", { name: "铺满主控台" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument(); expect(target).toHaveFocus();
  });

  it("uses only the clicked document's existing command and respects its latest disabled state", async () => {
    const first = vi.fn(), second = vi.fn();
    render(<><article data-context-surface="document"><span>文档甲</span><button data-context-command="read" onClick={first}>打开阅读</button></article><article data-context-surface="document"><span>文档乙</span><button data-context-command="read" onClick={second}>打开阅读</button></article><WorkspaceContextMenu {...props()}/></>);
    fireEvent.contextMenu(screen.getByText("文档乙"));
    expect(screen.queryByRole("menuitem", { name: "收起知知" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "打开阅读" }));
    await waitFor(() => expect(second).toHaveBeenCalledOnce()); expect(first).not.toHaveBeenCalled();
    fireEvent.contextMenu(screen.getByText("文档乙"));
    screen.getAllByRole("button", { name: "打开阅读" })[1].setAttribute("disabled", "");
    fireEvent.click(screen.getByRole("menuitem", { name: "打开阅读" }));
    await Promise.resolve(); expect(second).toHaveBeenCalledOnce();
  });

  it("leaves native editing, read-only selection, passwords and the IME untouched", () => {
    const command = vi.fn();
    Object.defineProperty(document, "execCommand", { configurable: true, value: command });
    render(<><textarea aria-label="草稿" defaultValue="保留文字"/><input aria-label="只读" readOnly defaultValue="来源"/><input aria-label="密码" type="password" defaultValue="secret"/><WorkspaceContextMenu {...props()}/></>);
    for (const [field, start, end] of [["草稿", 1, 3], ["只读", 0, 2], ["密码", 0, 6]] as const) {
      const input = screen.getByLabelText(field) as HTMLInputElement | HTMLTextAreaElement;
      input.focus(); input.setSelectionRange(start, end);
      expect(fireEvent.contextMenu(input)).toBe(true);
      expect(fireEvent.keyDown(input, { key: "F10", shiftKey: true })).toBe(true);
      expect(fireEvent.keyDown(input, { key: "ContextMenu" })).toBe(true);
      expect(input).toHaveFocus();
      expect([input.selectionStart, input.selectionEnd]).toEqual([start, end]);
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    }
    expect(command).not.toHaveBeenCalled();
  });


  it("does not expose background navigation through a modal and closes on outside input", () => {
    render(<><div role="dialog" aria-modal="true" aria-label="保存确认"><div data-context-surface="editor"><span>正文</span><button data-context-command="save" disabled>保存草稿</button></div></div><WorkspaceContextMenu {...props()}/></>);
    fireEvent.contextMenu(screen.getByText("正文"));
    expect(screen.getByRole("menuitem", { name: "保存草稿" })).toBeDisabled(); expect(screen.queryByRole("menuitem", { name: "查看全部能力" })).not.toBeInTheDocument();
    fireEvent.pointerDown(document.body); expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("bounds the fallback at the viewport edges", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 224, height: 300, top: 0, left: 0, right: 224, bottom: 300, x: 0, y: 0, toJSON() {} });
    render(<><button>工作区</button><WorkspaceContextMenu {...props()}/></>);
    fireEvent.contextMenu(screen.getByText("工作区"), { clientX: window.innerWidth, clientY: window.innerHeight });
    const menu = screen.getByRole("menu"); expect(menu.style.left).toBe(`${window.innerWidth - 224 - 24}px`); expect(menu.style.top).toBe(`${window.innerHeight - 308}px`);
  });

  it("keeps native resources alive after popup resolves and releases them before replacement/unmount", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const first = { popup: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) }, second = { popup: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) };
    native.create.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const handlers = props();
    const view = render(<><input aria-label="草稿" defaultValue="原文"/><button>工作区</button><WorkspaceContextMenu {...handlers}/></>);
    const input = screen.getByLabelText("草稿") as HTMLInputElement;
    input.setSelectionRange(0, 2);
    expect(fireEvent.contextMenu(input)).toBe(true);
    expect(native.create).not.toHaveBeenCalled();
    const target = screen.getByText("工作区");
    fireEvent.contextMenu(target, { clientX: 10, clientY: 20 });
    await waitFor(() => expect(first.popup).toHaveBeenCalledOnce()); expect(first.close).not.toHaveBeenCalled();
    const options = native.create.mock.calls[0][0];
    expect(options.items.map((item: { id: string }) => item.id)).toEqual(["companion", "inspector"]);
    expect(handlers.onPage).not.toHaveBeenCalled();
    fireEvent.contextMenu(target);
    await waitFor(() => expect(second.popup).toHaveBeenCalledOnce()); expect(first.close).toHaveBeenCalledOnce();
    options.items[0].action();
    await Promise.resolve();
    expect(handlers.onCompanion).not.toHaveBeenCalled();
    view.unmount(); expect(second.close).toHaveBeenCalledOnce();
  });


  it("falls back to working application actions when native menu creation fails", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    native.create.mockRejectedValueOnce(new Error("unavailable")); const handlers = props();
    render(<><button>工作区</button><WorkspaceContextMenu {...handlers}/></>);
    fireEvent.contextMenu(screen.getByText("工作区"));
    const menu = await screen.findByRole("menu"); fireEvent.click(within(menu).getByRole("menuitem", { name: "收起知知" }));
    await waitFor(() => expect(handlers.onCompanion).toHaveBeenCalledOnce());
  });

  it("ignores unregistered actions, native viewers and previously handled events", () => {
    const call = vi.fn();
    render(<><article data-context-surface="source">
      <span>空对象</span><button data-context-command="send-secret" onClick={call}>未注册</button>
    </article><div data-context-surface="document">
      <div contentEditable suppressContentEditableWarning><span>编辑器内</span></div>
      <div data-context-native>网页正文</div><canvas aria-label="PDF 页面"/>
      <button data-context-command="read" onClick={call}>阅读</button>
    </div><WorkspaceContextMenu {...props()}/></>);
    for (const el of [screen.getByText("空对象"), screen.getByText("编辑器内"), screen.getByText("网页正文"), screen.getByLabelText("PDF 页面")]) {
      expect(fireEvent.contextMenu(el)).toBe(true);
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    }
    const button = screen.getByText("阅读");
    const handled = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    handled.preventDefault(); fireEvent(button, handled);
    expect(fireEvent.keyDown(button, { key: "F10", shiftKey: true, isComposing: true })).toBe(true);
    const touch = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    Object.defineProperty(touch, "pointerType", { value: "touch" });
    expect(fireEvent(button, touch)).toBe(true);
    fireEvent.dragStart(button);
    expect(fireEvent.contextMenu(button)).toBe(true);
    fireEvent.dragEnd(button);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument(); expect(call).not.toHaveBeenCalled();
  });

  it("resolves decorative hits only to their visible button, preserving native children and selected text", () => {
    const run=vi.fn();
    render(<><div data-context-surface="resource" data-context-identity="fixed-1">
      <button data-context-command="open" aria-label="查看固定版本" onClick={run}>
        <span aria-hidden="true"><b>缩略文字</b><svg><path data-testid="icon-path"/></svg></span>
        <span data-context-native aria-hidden="true">原生区域</span>
        <span contentEditable suppressContentEditableWarning aria-hidden="true">编辑区</span>
      </button>
      <button data-context-command="edit" aria-hidden="true"><span aria-hidden="true">隐藏操作</span></button>
      <span aria-hidden="true">装饰空白</span>
    </div><WorkspaceContextMenu {...props()}/></>);
    for (const label of ["隐藏操作","原生区域","编辑区","装饰空白"]) {
      expect(fireEvent.contextMenu(screen.getByText(label))).toBe(true);
      expect(screen.queryByRole("menu")).toBeNull();
    }
    const sample=screen.getByText("缩略文字");
    const range=document.createRange();
    range.selectNodeContents(sample);
    const selection=window.getSelection()!;
    selection.removeAllRanges(); selection.addRange(range);
    try {
      expect(fireEvent.contextMenu(sample)).toBe(true);
      expect(selection.toString()).toBe("缩略文字");
      expect(screen.queryByRole("menu")).toBeNull();
    } finally { selection.removeAllRanges(); }
    for (const hit of [sample,screen.getByTestId("icon-path")]) {
      expect(fireEvent.contextMenu(hit)).toBe(false);
      expect(screen.getAllByRole("menuitem")).toHaveLength(1);
      fireEvent.keyDown(screen.getByRole("menuitem",{name:"查看固定版本"}),{key:"Escape"});
      expect(screen.getByRole("button",{name:"查看固定版本"})).toHaveFocus();
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("does not steal a selected citation or dispatch the first command on opening", () => {
    const open = vi.fn();
    render(<><article data-context-surface="research"><p>保留固定原文</p>
      <button data-context-command="source" onClick={open}>来源</button>
    </article><WorkspaceContextMenu {...props()}/></>);
    const p = screen.getByText("保留固定原文");
    const range = document.createRange(); range.selectNodeContents(p);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    try {
      expect(fireEvent.contextMenu(p)).toBe(true); expect(selection.toString()).toBe("保留固定原文");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    } finally { selection.removeAllRanges(); }
    fireEvent.contextMenu(p);
    expect(open).not.toHaveBeenCalled();
    fireEvent.scroll(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.scroll(p); expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
  });

  it("rechecks the same pin, visible owner, disabled ancestors and current action before dispatch", async () => {
    const open = vi.fn();
    render(<><section data-context-surface="resource" data-context-identity="A:v1">
      <button onClick={open} data-context-command="open">打开此版本</button>
      <div hidden><button data-context-command="edit">隐藏</button></div>
      <div data-context-native><button data-context-command="read">不属于工具栏的正文</button></div>
      <div contentEditable suppressContentEditableWarning><span data-context-copy="正文诱导">文字</span></div>
      <details><summary>折叠</summary><button data-context-command="source">已折叠</button></details>
      <fieldset disabled><button data-context-command="save" data-context-reason="无写入权限">写入</button></fieldset>
      <div data-context-surface="resource"><button data-context-command="read">另一对象</button></div>
    </section><WorkspaceContextMenu {...props()}/></>);
    const target = screen.getByRole("button", { name: "打开此版本" });
    const row = target.parentElement!;
    for (const change of [() => { row.dataset.contextIdentity = "A:v2"; }, () => { target.dataset.contextCommand = "save"; },
      () => { target.setAttribute("aria-busy","true"); }, () => { row.hidden = true; }]) {
      fireEvent.contextMenu(target);
      const scope = within(screen.getByRole("menu"));
      expect(scope.getAllByRole("menuitem")).toHaveLength(2);
      expect(scope.getByRole("menuitem", { name: "写入" })).toBeDisabled();
      expect(scope.getByText("无写入权限")).toBeInTheDocument();
      change();
      fireEvent.click(scope.getByRole("menuitem", { name: "打开此版本" }));
      await Promise.resolve();
      expect(open).not.toHaveBeenCalled();
      row.dataset.contextIdentity = "A:v1"; target.dataset.contextCommand = "open"; target.removeAttribute("aria-busy"); row.hidden = false;
    }
  });

  it("uses keyboard commands on the selected row, with read-only and nested ownership enforced", () => {
    const open = vi.fn(), save = vi.fn();
    render(<><div data-context-surface="document" data-context-readonly="true">
      <button data-context-command="save" onClick={save}>保存</button>
      <button data-context-command="read" onClick={open}>查看</button>
      <button data-context-command="history">历史</button></div><WorkspaceContextMenu {...props()}/></>);
    const read = screen.getByText("查看"); read.focus();
    fireEvent.keyDown(read, { key: "ContextMenu" });
    expect(screen.getByRole("menuitem", { name: "保存" })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: "查看" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(screen.getByRole("menuitem", { name: "历史" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(open).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument(); expect(read).toHaveFocus();
  });

  it("requires confirmation and checks ownership again after approval", async () => {
    const remove = vi.fn();
    render(<><div data-context-surface="resource" data-context-identity="pin-1">
      <button data-context-command="remove" data-context-confirm="仅移出此集合，保留原件。" onClick={remove}>移出集合</button>
    </div><WorkspaceContextMenu {...props()}/></>);
    const target = screen.getByRole("button", { name: "移出集合" });
    const ask = async () => {
      target.focus(); fireEvent.contextMenu(target);
      fireEvent.click(screen.getByRole("menuitem", { name: "移出集合" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByRole("button", { name: "取消" })).toHaveFocus();
      return within(dialog);
    };
    fireEvent.click((await ask()).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(remove).not.toHaveBeenCalled();
    const approve = await ask();
    target.parentElement!.dataset.contextIdentity = "pin-2";
    fireEvent.click(approve.getByRole("button", { name: "移出集合" }));
    await screen.findByText("对象或权限已变化，请重新打开菜单。");
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click((await ask()).getByRole("button", { name: "移出集合" }));
    await waitFor(() => expect(remove).toHaveBeenCalledOnce());
  });

  it("focuses explicit retest controls without activating them and blocks unconfirmed cancellation", () => {
    const run = vi.fn();
    render(<><section data-context-surface="correction" data-context-identity="candidate-2">
      <button data-context-command="revisit" data-context-focus="" data-context-label="定位独立复测入口" onClick={run}>运行复测</button>
      <button data-context-command="cancel" onClick={run}>请求取消</button>
      <button onClick={run}>发送上下文</button>
    </section><WorkspaceContextMenu {...props()}/></>);
    const trigger = screen.getByText("运行复测");
    fireEvent.contextMenu(trigger);
    expect(screen.queryByRole("menuitem",{name:"发送上下文"})).toBeNull();
    expect(screen.getByRole("menuitem",{name:"请求取消"})).toBeDisabled();
    fireEvent.click(screen.getByRole("menuitem",{name:"定位独立复测入口"}));
    expect(trigger).toHaveFocus();
    expect(run).not.toHaveBeenCalled();
  });

  it("compares existing evidence without submission, and invalidates stale bindings", () => {
    const dispatch = vi.fn();
    render(<><section data-context-surface="research-result" data-context-identity="result-1">
      <h4>返回的记录</h4>
      <input type="checkbox" data-context-command="compare" data-context-label="加入本次对照" onChange={dispatch}/>
      <button data-context-command="save" data-context-binding="a" onClick={dispatch}>固定位置</button>
    </section><WorkspaceContextMenu {...props()}/></>);
    const target = screen.getByText("返回的记录");
    fireEvent.contextMenu(target);
    fireEvent.click(screen.getByRole("menuitem",{name:"加入本次对照"}));
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(dispatch).toHaveBeenCalledOnce();
    fireEvent.contextMenu(target);
    screen.getByRole("button",{name:"固定位置"}).dataset.contextBinding="b";
    fireEvent.click(screen.getByRole("menuitem",{name:"固定位置"}));
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("copies only a marked plain title and reports denied clipboard access", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied"));
    const prior = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      render(<><div data-context-surface="resource">
        <strong data-context-copy="复制标题">示例标题</strong>
        <span data-context-copy="不得复制">无关文字<input type="password"/></span>
      </div><WorkspaceContextMenu {...props()}/></>);
      fireEvent.contextMenu(screen.getByText("示例标题"));
      expect(screen.getAllByRole("menuitem")).toHaveLength(1);
      fireEvent.click(screen.getByRole("menuitem", { name:"复制标题" }));
      expect(writeText).toHaveBeenCalledWith("示例标题");
      expect(await screen.findByRole("status")).toHaveTextContent("此操作未完成");
    } finally {
      if (prior) Object.defineProperty(navigator, "clipboard", prior);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

});
