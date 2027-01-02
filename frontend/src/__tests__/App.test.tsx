import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../app/App";
import { resetRuntimeClient } from "../api/workspace";
import { SpaceView } from "../spaces/SpaceView";
import { canNavigateToCapability, EFFECTIVE_NAVIGATION_ENTRIES, CAPABILITY_NAVIGATION_ENTRIES } from "../presentation/navigation";
import type { SpaceId } from "../spaces/spaces";

// AXW-UI-804: App shell — product routes, default space, landmarks.
// The Fusion rail delegates to the existing guarded page routes.
describe("App shell", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetRuntimeClient();
    delete window.__TAURI__;
    vi.unstubAllGlobals();
    localStorage.removeItem("aaos:workspace-presentation:v1");
  });
  it("reports a refused native fullscreen request and confirms the real state on retry", async () => {
    let fullscreen = false;
    let refuse = true;
    const invoke = vi.fn(async (command: string, args: { value: boolean }) => {
      if (command === "plugin:window|is_fullscreen") return fullscreen;
      if (command !== "plugin:window|set_fullscreen") throw new Error("unexpected command");
      if (refuse) throw new Error("not allowed by ACL");
      fullscreen = args.value;
    });
    vi.stubGlobal("__TAURI_INTERNALS__", { metadata: { currentWindow: { label: "main" } }, invoke });
    const user = userEvent.setup();
    render(<App/>);
    const enter = await screen.findByRole("button", {name: "进入全屏"});
    await user.click(enter);
    expect(await screen.findByText(/全屏切换未确认/)).toBeVisible();
    expect(enter).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/not allowed by ACL/)).not.toBeInTheDocument();
    refuse = false;
    await user.click(enter);
    expect(await screen.findByRole("button", {name: "退出全屏"})).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/全屏切换未确认/)).not.toBeInTheDocument();
  });
  it.each([false,true])("focuses a visible initial page title without stealing early keyboard focus (already focused: %s)",async focused=>{
    const frames=new Map<number,FrameRequestCallback>();
    let id=0;
    vi.stubGlobal("requestAnimationFrame",(callback:FrameRequestCallback)=>{frames.set(++id,callback);return id;});
    vi.stubGlobal("cancelAnimationFrame",(key:number)=>frames.delete(key));
    window.history.replaceState(null,"","#page=01");
    render(<App/>);
    const title=screen.getByRole("heading",{name:"今天想探索什么？"});
    expect(title).toBeVisible();
    Object.defineProperties(title,{
      getClientRects:{value:()=>[{}]},offsetHeight:{value:28},scrollIntoView:{value:vi.fn()},
    });
    const start=screen.getByRole("button",{name:"打开知知"});
    if(focused)start.focus();
    await act(async()=>{for (const [i,callback] of [...frames]) {frames.delete(i); callback(16);}});
    expect(focused?start:title).toHaveFocus();
  });
  it("only closes a visible companion on an unclaimed Escape when focus is temporarily lost", async () => {
    const user = userEvent.setup();
    render(<App/>);
    const trigger = screen.getByRole("button", { name: "打开知知" });
    await user.click(trigger);
    const panel = screen.getByRole("complementary", { name: "伴学会话" });
    const outside = document.createElement("textarea");
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    // jsdom has no layout; this fixture explicitly represents a visible menu.
    Object.defineProperty(menu, "getClientRects", {value: () => [{}]});
    document.body.append(outside);
    try {
      outside.focus();
      fireEvent.keyDown(outside, {key:"Escape"});
      expect(panel).toBeVisible();
      expect(outside).toHaveFocus();
      outside.blur();
      expect(document.body).toHaveFocus();
      document.body.append(menu);
      fireEvent.keyDown(document.body, {key:"Escape"});
      expect(panel).toBeVisible();
      menu.remove();
      fireEvent.keyDown(document.body, {key:"Escape", isComposing:true, keyCode:229});
      expect(panel).toBeVisible();
      fireEvent.keyDown(document.body, {key:"Escape"});
      expect(panel).not.toBeVisible();
      expect(trigger).toHaveFocus();
      await user.click(trigger);
      expect(screen.getByRole("complementary", {name:"伴学会话"})).toBe(panel);
    } finally {outside.remove();menu.remove();}
  });
  it("switches the two auxiliary panels in place and returns focus when they close", async () => {
    const user = userEvent.setup();
    render(<App/>);
    const main = screen.getByRole("main");
    expect(screen.queryByRole("complementary", { name: "相关资料" })).not.toBeInTheDocument();
    const toggle = () => screen.getByRole("button", { name: /^(打开|收起)知知$/ });
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle());
    const companion = screen.getByRole("complementary", { name: "伴学会话" });
    expect(companion).toHaveFocus();
    await user.keyboard("{Control>}{Alt>}i{/Alt}{/Control}");
    const inspector = screen.getByRole("complementary", { name: "相关资料" });
    expect(inspector.closest(".fusion-desk")).toBe(main.closest(".fusion-desk"));
    expect(companion).toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "关闭相关资料" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.getByTitle("更多")).toHaveFocus();
    await user.click(toggle());
    expect(screen.getByRole("complementary", { name: "伴学会话" })).toBe(companion);
    expect(screen.getByRole("main")).toBe(main);
  });
  it.each([
    ["workspace","01","今日工作台内容"], ["library","02","资料库文档视图"], ["intake","16","导入、导出与互通"],
    ["vault","02","资料库文档视图"], ["evidence","20","文档版本视图"], ["ai-assets","13","AI 受控工作区"],
    ["learning","06","练习与复习"], ["exchange","16","导入、导出与互通"], ["settings","19","系统与可靠性"],
  ] as [SpaceId,string,string][])("routes native %s to the registered page without the obsolete form",async(spaceId,id,heading)=>{
    const invoke=vi.fn(async(command:string,_args?:Record<string,unknown>)=>{
      if(command!=="core_command")throw new Error("legacy native command forbidden");
      const operation=(_args?.request as Record<string,unknown>).operation;
      if(operation==="operation_readiness") {
        const payload=(_args?.request as Record<string,any>).payload;
        return {status:200,body:{schema:"archeaxis.operation-readiness/v1",scope:payload.body.scope,operations:payload.body.operations.map((operation:string)=>({operation,permission:"DISABLED"})),expires_at_ms:Date.now()+30_000,models_loaded:false,network_performed:false,execution_authorized:false}};
      }
      const body=operation==="sources_list"?{sources:[]}:operation==="documents_list"?{documents:[],next_cursor:null,snapshot_count:0}:operation==="learning_items"?{items:[],count:0}:operation==="search"?{items:[],transforms:[],count:0,transform_count:0}:{capabilities:[]};
      return {status:200,body};
    });
    const fetch=vi.fn();vi.stubGlobal("fetch",fetch);window.__TAURI__={core:{invoke}};
    const props={spaceId,onInspect:vi.fn(),onNavigate:vi.fn()};
    const view=render(<SpaceView {...props}/>);
    const surface=await screen.findByRole(spaceId==="learning"?"heading":"region",{name:heading});
    expect(surface.closest(".space-view")).toHaveAttribute("data-space-page",id);
    expect(document.querySelector(".space-view > section.space-card")).toBeNull();
    expect(document.querySelector(".space-view .canonical-sources")).toBeNull();
    if(id==="16")expect(surface.querySelector(".exchange-choose-file > input[type=file]")).toBeInTheDocument();
    if(spaceId === "settings") {
      // Permission readiness is still proved on the catalog that owns it.
      view.rerender(<SpaceView {...props} uiPageId="17"/>);
      const entry=CAPABILITY_NAVIGATION_ENTRIES.find(item=>item.capability.implementation.runtime_capabilities.length>0);
      expect(entry).toBeDefined();
      await userEvent.setup().click(screen.getByText(entry!.label,{selector:".capability-family-name"}));
      const target=document.querySelector<HTMLButtonElement>(`button[data-entry-id="${entry!.entry_id}"]`);
      expect(target).not.toBeNull();await userEvent.setup().click(target!);
      expect(invoke.mock.calls.some(([,args])=>{
        const request=args?.request as Record<string,unknown>;
        return request.operation==="operation_readiness" && JSON.stringify((request.payload as Record<string,any>)?.body?.operations)===JSON.stringify(entry!.capability.implementation.runtime_capabilities);
      })).toBe(true);
    }
    if(id==="02"){
      const user=userEvent.setup();
      await user.click(within(surface).getByRole("button",{name:"浏览知识账本"}));
      await user.type(screen.getByLabelText("搜索内容"),"样板");
      await user.click(screen.getByRole("button",{name:"搜索"}));
    }
    expect(invoke).toHaveBeenCalled();expect(invoke.mock.calls.every(([command])=>command==="core_command")).toBe(true);expect(fetch).not.toHaveBeenCalled();
  });

  it("SIMULATED Inspector shortcut shares mouse toggle without navigation, focus loss or draft writes", async () => {
    const user = userEvent.setup();
    render(<App />);
    const main = screen.getByRole("main");
    const before = main.innerHTML;
    const draft = document.createElement("textarea"); draft.value = "未保存草稿"; document.body.append(draft); draft.focus();
    try {
      act(() => window.dispatchEvent(new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true,bubbles:true})));
      expect(screen.getByRole("complementary", {name:"相关资料"})).toBeInTheDocument();
      expect(document.activeElement).toBe(draft); expect(draft.value).toBe("未保存草稿");
      expect(main.innerHTML).toBe(before);
      expect(screen.getByRole("button", {name:"收起相关资料"})).toHaveAttribute("aria-keyshortcuts", "Control+Alt+I");
      await user.click(screen.getByRole("button", {name:"收起相关资料"}));
      expect(screen.queryByRole("complementary", {name:"相关资料"})).not.toBeInTheDocument();
    } finally {draft.remove();}
  });
  it("SIMULATED Inspector shortcut ignores composition, repeat, AltGraph and extra modifiers", () => {
    render(<App />);
    const events = [
      new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true,repeat:true}),
      new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true,isComposing:true}),
      new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true,shiftKey:true}),
      new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true,metaKey:true}),
      new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true}),
    ];
    events.push(new KeyboardEvent("keydown",{key:"i",ctrlKey:true,altKey:true,keyCode:229}));
    Object.defineProperty(events[4], "getModifierState", {value:(key:string)=>key==="AltGraph"});
    for(const event of events) act(() => window.dispatchEvent(event));
    expect(screen.queryByRole("complementary", {name:"相关资料"})).not.toBeInTheDocument();
  });
  it("SIMULATED Inspector shortcut is blocked by the actual open command palette", async () => {
    const user=userEvent.setup(); render(<App />);
    await user.click(screen.getByRole("button", {name:"打开全局命令"}));
    expect(screen.getByRole("dialog", {name:"全局命令"})).toBeInTheDocument();
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true})));
    expect(document.querySelector('[aria-label="相关资料"]')).toBeNull();
    await user.keyboard("{Escape}");
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", {key:"i",ctrlKey:true,altKey:true})));
    expect(screen.getByRole("complementary", {name:"相关资料"})).toBeInTheDocument();
  });
  it("opens the formal palette from the unique shell search and returns focus on Escape", async () => {
    const user = userEvent.setup(); render(<App />);
    expect(screen.getAllByRole("button", { name: "打开全局命令" })).toHaveLength(1);
    const trigger = screen.getByRole("button", { name: "打开全局命令" });
    await user.click(trigger);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", {name:"全局命令"})).toBeInTheDocument();
    expect(screen.getByRole("searchbox", {name:"搜索空间或命令"})).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
  it.each(["Control", "Meta"])("keeps one formal %s+K palette after shell rerenders and navigates by keyboard", async modifier => {
    const initialHash = window.location.hash;
    const user = userEvent.setup(); const view = render(<App />);
    view.rerender(<App />);
    try {
      await user.keyboard(`{${modifier}>}k{/${modifier}}`);
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(screen.getByRole("dialog", {name:"全局命令"})).toBeInTheDocument();
      expect(document.querySelector(".global-search-overlay")).toBeNull();
      const entry = EFFECTIVE_NAVIGATION_ENTRIES.find(item => item.page?.id === "19")!;
      await user.type(screen.getByRole("searchbox", {name:"搜索空间或命令"}), entry.label);
      const option = document.querySelector<HTMLButtonElement>(`[data-entry-id="${entry.entry_id}"]`)!;
      expect(option).not.toBeNull();
      option.focus(); await user.keyboard("{Enter}");
      expect(window.location.hash).toBe("#page=19");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${initialHash}`);
    }
  });
  it("SIMULATED Inspector shortcut removes its exact listener on unmount", () => {
    const add=vi.spyOn(window,"addEventListener"); const remove=vi.spyOn(window,"removeEventListener");
    const view=render(<App />);
    const listener=add.mock.calls.find(([type,handler])=>type==="keydown"&&typeof handler==="function"&&handler.name==="shortcut")?.[1];
    expect(listener).toBeDefined();view.unmount();expect(remove).toHaveBeenCalledWith("keydown",listener);
    add.mockRestore();remove.mockRestore();
  });

  it("renders the shell landmarks (banner, navigation, main)", () => {
    render(<App />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "工作区入口" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("main", { name: "当前空间内容" }),
    ).toBeInTheDocument();
    const webMode = screen.getByText(/浏览器预览/);
    expect(webMode).toHaveAttribute("data-state", "web");
  });

  it("starts on the workspace space with aria-current on its rail button", () => {
    render(<App />);
    const main = screen.getByRole("main");
    const rail = screen.getByRole("navigation", { name: "工作区入口" });
    expect(
      within(main).getByRole("heading", { name: /工作台/, level: 1 }),
    ).toBeInTheDocument();
    expect(within(rail).getByRole("button", { name: "工作台" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("keeps future capabilities selectable in command search and opens their full details", async () => {
    const initialHash = window.location.hash;
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "打开全局命令" }));
    await user.type(screen.getByRole("searchbox", { name: "搜索空间或命令" }), "CAP-0080");

    const option = document.querySelector<HTMLButtonElement>('[data-entry-id="CAP-0080"]');
    expect(option).not.toBeNull();
    expect(option!.textContent).toContain("空间记忆与沉浸学习");
    const futureEntry = EFFECTIVE_NAVIGATION_ENTRIES.find((entry) => entry.entry_id === "CAP-0080");
    expect(futureEntry?.capability).toBeDefined();
    expect(canNavigateToCapability(futureEntry!.capability!)).toBe(false);
    expect(option!).not.toHaveAttribute("aria-disabled");
    await user.keyboard("{ArrowDown}{Enter}");

    const details = await screen.findByRole("article", { name: "能力详情" });
    expect(details).toHaveTextContent("空间记忆与沉浸学习");
    expect(details).not.toHaveTextContent("CAP-0080");
    expect(details).toHaveTextContent("下一步：");
    expect(details).toHaveTextContent("执行前提：");
    expect(details).toHaveTextContent("依赖声明：");
    expect(details).toHaveTextContent("降级与回退：");
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${initialHash}`);
  });

  it("protects dirty versioned drafts when the host window closes", () => {
    render(<App />);
    act(() => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: true })); });
    const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    act(() => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: false })); });
    const cleanEvent = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);
  });

  it("one machine form cleanup cannot clear another owner's unsaved draft", () => {
    render(<App />);
    const emit=(owner:string,dirty:boolean)=>act(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty}}));});
    const blocked=()=>{const event=new Event("beforeunload",{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;};
    emit("context-form",true);emit("evaluation-form",true);emit("context-form",false);
    expect(blocked()).toBe(true);
    act(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:false}));});
    expect(blocked()).toBe(true);
    emit("evaluation-form",false);expect(blocked()).toBe(false);
  });

  it("opens the reader from all pages and marks the Knowledge rail entry active", async () => {
    const user = userEvent.setup();
    render(<App />);
    const main = screen.getByRole("main");
    const dock = screen.getByRole("navigation", { name: "工作区入口" });
    expect(within(dock).getByRole("button", { name: "工作台" })).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByTitle("更多"));
    await user.click(screen.getByRole("button", { name: "全部页面，打开产品导航" }));
    const menu = screen.getByRole("dialog", { name: "产品导航" });
    await user.click(within(menu).getByText("所有页面", { selector: "summary" }));
    await user.click(within(menu).getByRole("button", { name: "阅读与编辑" }));
    expect(within(main).getByRole("heading", { name: "阅读与编辑", level: 1 })).toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "资料库" })).toHaveAttribute("aria-current", "page");
    expect(within(dock).getByRole("button", { name: "工作台" })).not.toHaveAttribute("aria-current");
  });
  it("moves from the Recovery Shell into the workspace when background startup becomes ready", async () => {
    let recoveryCalls = 0;
    window.__TAURI__ = { core: { invoke: vi.fn(async (command: string, _args?:Record<string,unknown>) => {
      if (command === "recovery_status") {
        recoveryCalls += 1;
        return recoveryCalls === 1
          ? { state: "booting", safe_mode: false, backend_available: false, message: "正在启动", backups: [], external_dev: false }
          : { state: "ready", safe_mode: false, backend_available: true, message: "已就绪", backups: [], external_dev: false };
      }
      if (command === "core_command" && (_args?.request as Record<string,unknown>)?.operation === "documents_list") return {status:200,body:{documents:[],next_cursor:null,snapshot_count:0}};
      if (command === "core_command" && (_args?.request as Record<string,unknown>)?.operation === "learning_items") return {status:200,body:{items:[],count:0}};
      if (command === "core_command") return { status: 200, body: { runtime: "archeaxis-api", contract: "0.1.0-outline", schema_version: 7, sqlite_version: "3.51.3" } };
      throw new Error(`unexpected command ${command}`);
    }) } };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/system/handshake")) return { ok: true, status: 200, json: async () => ({ product_id: "archeaxis-workspace", product_name: "ArcheAxis Knowledge", api_contract: "1.x", backend_version: "0.6.11", source_commit: "abc1234", schema_version: 15, runtime_mode: "desktop", workspace_id: "workspace-1", capabilities: [], migration_state: "ready" }) } as Response;
      if (url.endsWith("/workspace/api/status")) return { ok: true, status: 200, json: async () => ({ schema_version: "v1", observed_at: "2026-08-29T00:00:00Z", release: { version: "0.6.11", status: "candidate", public: false }, components: {}, migrations: {}, counts: {}, capabilities: {} }) } as Response;
      if (url.endsWith("/workspace/api/v1/home")) return { ok: true, status: 200, json: async () => ({ release: { version: "0.6.11", status: "candidate", public: false }, counts: {}, capabilities: {}, components: {}, recent_activity: [] }) } as Response;
      if (url.includes("/workspace/api/v1/activity")) return { ok: true, status: 200, json: async () => ({ items: [], next_cursor: null }) } as Response;
      if (url.endsWith("/workspace/api/delivery")) return { ok: true, status: 200, json: async () => ({ summary: { jobs: 0, outbox: {}, receipts: {} } }) } as Response;
      throw new Error(`unexpected URL ${url}`);
    }));

    render(<App />);
    expect(await screen.findByRole("main", { name: "恢复工作台" })).toBeInTheDocument();
    expect(await screen.findByRole("navigation", { name: "工作区入口" })).toBeInTheDocument();
  });

  it("leaves boot polling after the bounded desktop-core startup deadline", async () => {
    vi.useFakeTimers();
    window.__TAURI__ = { core: { invoke: vi.fn(async (command: string, _args?:Record<string,unknown>) => {
      if (command === "recovery_status") {
        return {
          state: "booting",
          safe_mode: false,
          backend_available: false,
          message: "正在启动",
          backups: [],
          external_dev: false,
        };
      }
      throw new Error(`unexpected command ${command}`);
    }) } };

    render(<App />);
    await act(async () => Promise.resolve());
    await act(async () => vi.advanceTimersByTimeAsync(30_000));

    expect(screen.getByRole("main", { name: "恢复工作台" })).toBeInTheDocument();
    expect(screen.getByText(/本地核心启动超时；可查看安全诊断或重试/))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试启动" })).toBeEnabled();
  });

  it("replaces the six-space workspace with the Recovery Shell after desktop bootstrap fails", async () => {
    window.__TAURI__ = {
      core: {
        invoke: vi.fn(async (command: string, _args?:Record<string,unknown>) => {
          if (command === "recovery_status") {
            return {
              state: "failed",
              safe_mode: false,
              backend_available: false,
              message: "Core startup is unavailable",
              backups: [],
            };
          }
          return null;
        }),
      },
    };

    render(<App />);

    expect(
      await screen.findByRole("main", { name: "恢复工作台" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "工作区入口" }),
    ).not.toBeInTheDocument();
  });

  it("SIMULATED native preflight rejection remains a primitive through the real recovery adapter", async () => {
    const user = userEvent.setup();
    const backup = "cognitive_os_20260823T010203_000000Z.sqlite";
    let reads = 0;
    const invoke = vi.fn(async (command: string) => {
      if (command === "recovery_status") {
        reads += 1;
        return reads <= 2
          ? { state: "failed", safe_mode: false, backend_available: false, message: "CORE_UNAVAILABLE", backups: [backup], external_dev: false }
          : { state: "ready", safe_mode: false, backend_available: true, message: "Core is ready", backups: [backup], external_dev: false };
      }
      if (command === "restore_backup") throw "CORE_UNAVAILABLE";
      throw new Error(`unexpected simulated command ${command}`);
    });
    window.__TAURI__ = { core: { invoke } };
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "恢复备份" }));
    await user.click(screen.getByRole("button", { name: "确认恢复" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("本次恢复未执行");
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      "recovery_status", "recovery_status", "restore_backup", "recovery_status",
    ]);
    expect(screen.getByRole("button", { name: "恢复备份" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "重试启动" })).toBeEnabled();
    expect(screen.getByText("宿主报告本地核心可用；工作区尚未重新验证。")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "工作区入口" })).not.toBeInTheDocument();
  });

  it("keeps the Recovery Shell when a ready desktop fails the authenticated handshake", async () => {
    const invoke = vi.fn(async (command: string, _args?:Record<string,unknown>) => {
      if (command === "recovery_status") {
        return {
          state: "ready",
          safe_mode: false,
          backend_available: true,
          message: "Core is ready",
          backups: [],
          external_dev: false,
        };
      }
      if (command === "backend_info") return { port: 4312, token: "memory-only" };
      return null;
    });
    window.__TAURI__ = { core: { invoke } };
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("handshake unavailable")));

    render(<App />);

    expect(await screen.findByRole("main", { name: "恢复工作台" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "工作区入口" })).not.toBeInTheDocument();
    expect(invoke).toHaveBeenNthCalledWith(1, "recovery_status");
    expect(invoke).toHaveBeenNthCalledWith(2, "core_command", { request: { operation: "system_version", payload: {} } });
    expect(invoke).toHaveBeenNthCalledWith(3, "recovery_status");
  });

  it("projects a migrating workspace as a recoverable startup state", async () => {
    window.__TAURI__ = {
      core: {
        invoke: vi.fn(async (command: string, _args?:Record<string,unknown>) => {
          if (command === "recovery_status") {
            return {
              state: "ready", safe_mode: false, backend_available: true,
              message: "Core is ready", backups: [], external_dev: false,
            };
          }
          if (command === "backend_info") {
            return { port: 4312, token: "memory-only", scopes: ["workspace:write"] };
          }
          return null;
        }),
      },
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        product_id: "archeaxis-workspace", product_name: "ArcheAxis Knowledge", api_contract: "1.x", backend_version: "0.6.0",
        source_commit: "abc1234", schema_version: 15, runtime_mode: "desktop",
        workspace_id: "workspace-001", capabilities: [], migration_state: "migrating",
      }),
    } as Response));

    render(<App />);

    expect(await screen.findByText("应用与本地服务暂时不能配合运行，请检查版本。")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "工作区入口" })).not.toBeInTheDocument();
  });

  it("never renders a control-split raw credential from desktop recovery status", async () => {
    const rawDiagnostic = "to\nken = raw-secret-value";
    window.__TAURI__ = {
      core: {
        invoke: vi.fn(async (command: string) => command === "recovery_status" ? {
          state: "failed",
          safe_mode: false,
          backend_available: false,
          message: rawDiagnostic,
          backups: [],
          external_dev: false,
        } : null),
      },
    };

    render(<App />);

    expect(await screen.findByText(/恢复诊断已隐藏/)).toBeInTheDocument();
    expect(screen.queryByText(rawDiagnostic)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("raw-secret-value");
  });

  it("withholds a long token that begins after the visible display boundary", async () => {
    const safePrefix = "safe ".repeat(46);
    const rawDiagnostic = `${safePrefix}${"A".repeat(40)}==`;
    window.__TAURI__ = {
      core: {
        invoke: vi.fn(async (command: string) => command === "recovery_status" ? {
          state: "failed",
          safe_mode: false,
          backend_available: false,
          message: rawDiagnostic,
          backups: [],
          external_dev: false,
        } : null),
      },
    };

    render(<App />);

    expect(await screen.findByText(/恢复诊断已隐藏/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(safePrefix.slice(0, 50));
    expect(document.body).not.toHaveTextContent("A".repeat(10));
  });
});

describe("recovery barrier regression",()=>{
 it("blocks portal shortcuts and external hashes synchronously; uncertain restore invalidates old views",async()=>{
  delete window.__TAURI__;window.history.replaceState(null,"","#page=01");render(<App/>);const user=userEvent.setup();
  await user.click(screen.getByTitle("更多"));
  await user.click(screen.getByRole("button",{name:"全部页面，打开产品导航"}));expect(screen.getByRole("dialog",{name:"产品导航"})).toBeInTheDocument();
  const before=document.querySelector(".app-body");
  act(()=>{window.dispatchEvent(new CustomEvent("workspace-restore-start"));window.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true,bubbles:true}));window.dispatchEvent(new KeyboardEvent("keydown",{key:"i",ctrlKey:true,altKey:true,bubbles:true}));window.history.replaceState(null,"","#capability/CAP-0050");window.dispatchEvent(new HashChangeEvent("hashchange"));});
  expect(screen.queryByRole("dialog",{name:"全局命令"})).not.toBeInTheDocument();expect(screen.queryByRole("dialog",{name:"产品导航"})).not.toBeInTheDocument();expect(document.querySelector('[aria-label="相关资料"]')).toBeNull();expect(window.location.hash).toBe("#page=01");expect(before).toHaveAttribute("inert");
  act(()=>{window.dispatchEvent(new CustomEvent("workspace-invalidated",{detail:{confirmed:false,message:"恢复读回未确认，旧视图已失效"}}));window.dispatchEvent(new CustomEvent("workspace-restore-finish"));});
  expect(document.querySelector(".app-body")).not.toBe(before);
  expect(screen.getByText(/工作区恢复待核对/)).toHaveAttribute("role", "alert");
  expect(screen.getByText("恢复读回未确认，旧视图已失效")).toHaveAttribute("role", "alert");
  expect(document.querySelector(".app-body")).not.toHaveAttribute("inert");
 });
});

// These shell/guard tests isolate onboarding; FirstUseGuideApp and FirstUseGuide test it directly.
vi.mock("../components/FirstUseGuide", async importOriginal => ({ ...await importOriginal<object>(), FirstUseGuide: () => null, requestFirstUseGuide: vi.fn() }));
