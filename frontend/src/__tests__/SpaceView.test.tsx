import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SpaceView } from "../spaces/SpaceView";

// AXW-UI-802: SpaceView is the routing contract between the desktop shell and
// the web dev mode. The audit found the desktop branch routes several ids to
// canonical surfaces, so these tests mock every child and pin WHICH child each
// id resolves to in each context - the router, not the children.
vi.mock("../spaces/CanonicalWorkspaceSpace", () => ({ CanonicalWorkspaceSpace: () => <div>CANON-workspace</div> }));
vi.mock("../spaces/LibrarySpace", () => ({ LibrarySpace: () => <div>WEB-library</div> }));
vi.mock("../spaces/IntakeSpace", () => ({ IntakeSpace: () => <div>WEB-intake</div> }));
vi.mock("../spaces/VaultSpace", () => ({ VaultSpace: () => <div>WEB-vault</div> }));
vi.mock("../spaces/EvidenceSpace", () => ({ EvidenceSpace: () => <div>WEB-evidence</div> }));
vi.mock("../spaces/LearningSpace", () => ({ LearningSpace: () => <div>WEB-learning</div> }));
vi.mock("../spaces/AiAssetsSpace", () => ({ AiAssetsSpace: () => <div>WEB-ai-assets</div> }));
vi.mock("../spaces/ExchangeSpace", () => ({ ExchangeSpace: () => <div>WEB-exchange</div> }));
vi.mock("../spaces/SettingsSpace", () => ({ SettingsSpace: () => <div>WEB-settings</div> }));
vi.mock("../spaces/CanonicalLibrarySpace", () => ({ CanonicalLibrarySpace: () => <div>CANON-library</div> }));
vi.mock("../spaces/CanonicalExchangeSpace",()=>({CanonicalExchangeSpace:()=><div>CANON-exchange</div>}));
vi.mock("../spaces/CanonicalKnowledgeSpace", () => ({ CanonicalKnowledgeSpace: () => <div>CANON-knowledge</div> }));
vi.mock("../spaces/CanonicalResearchSpace",()=>({CanonicalResearchSpace:({onReadSource}:{onReadSource?:(target:{source_id:string;source_revision:string;sha256:string})=>void})=><button onClick={()=>onReadSource?.({source_id:"derived-public",source_revision:"a".repeat(64),sha256:"a".repeat(64)})}>在阅读页整理此来源</button>}));
vi.mock("../spaces/CanonicalLearningSpace", () => ({ CanonicalLearningSpace: () => <div>CANON-learning</div> }));
vi.mock("../spaces/CanonicalCapabilitiesSpace", () => ({ CanonicalCapabilitiesSpace: () => <div>CANON-capabilities</div> }));
vi.mock("../components/BackupPanel", () => ({ BackupPanel: () => <div>BACKUP</div> }));

vi.mock("../spaces/CanonicalLearningJourneySpace", () => ({ CanonicalLearningJourneySpace: () => <div>CANON-learning</div> }));

const noop = () => {};
const props = { onInspect: noop, onNavigate: noop };
const recovery=vi.hoisted(()=>({value:null as null|{state:{pending_reviews:Record<string,{item_key:string}>};server?:{workspace_id:string;restore_epoch:string}}}));
vi.mock("../presentation/useCoreWorkingState",async importOriginal=>({
  ...await importOriginal<typeof import("../presentation/useCoreWorkingState")>(),
  useOptionalCoreWorkingState:()=>recovery.value,
}));
vi.mock("../spaces/CanonicalTeachingSpace",()=>({CanonicalTeachingSpace:({initialItemKey}:{initialItemKey?:string})=><div>TEACHING {initialItemKey??"unselected"}</div>}));
vi.mock("../spaces/CanonicalControlledAiSpace",()=>({CanonicalControlledAiSpace:({initialLearningItemKey}:{initialLearningItemKey?:string})=><div>CONTROLLED-AI {initialLearningItemKey??"unselected"}</div>}));
it("restores the unique frozen review identity through the actual page 12 route",()=>{
  recovery.value={state:{pending_reviews:{e:{item_key:"durable-review"}}}};
  try {
    render(<SpaceView {...props} spaceId="learning" uiPageId="12"/>);
    expect(screen.getByText("TEACHING durable-review")).toBeInTheDocument();
  } finally {recovery.value=null;}
});
it("keeps the recovered scene after journal clearance but drops it on restore epoch change",()=>{
  recovery.value={state:{pending_reviews:{e:{item_key:"durable-review"}}},server:{workspace_id:"workspace",restore_epoch:"epoch1"}};
  try {
    const view=render(<SpaceView {...props} spaceId="learning" uiPageId="12"/>);
    recovery.value={state:{pending_reviews:{}},server:{workspace_id:"workspace",restore_epoch:"epoch1"}};
    view.rerender(<SpaceView {...props} spaceId="learning" uiPageId="12"/>);
    expect(screen.getByText("TEACHING durable-review")).toBeInTheDocument();
    view.rerender(<SpaceView {...props} spaceId="ai-assets" uiPageId="13"/>);
    expect(screen.getByText("CONTROLLED-AI durable-review")).toBeInTheDocument();
    recovery.value.server!.restore_epoch="epoch2";
    view.rerender(<SpaceView {...props} spaceId="learning" uiPageId="12"/>);
    expect(screen.getByText("TEACHING unselected")).toBeInTheDocument();
  } finally {recovery.value=null;}
});

function webMode() {
  delete (window as { __TAURI__?: unknown }).__TAURI__;
}

function desktopMode() {
  (window as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke: () => Promise.resolve() } };
}

afterEach(() => {
  webMode();
});

describe("SpaceView motion interruption", () => {
  let originalAnimate: PropertyDescriptor | undefined;
  let preference: EventTarget & { matches: boolean };
  let cancel: ReturnType<typeof vi.fn>;
  let animate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    webMode();
    preference = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", () => preference);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    cancel = vi.fn();
    animate = vi.fn(() => ({ cancel }));
    originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
  });
  afterEach(() => {
    if (originalAnimate) Object.defineProperty(HTMLElement.prototype, "animate", originalAnimate);
    else delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it.each(["blur", "hidden", "reduce"])("cancels an active transition on %s", (reason) => {
    const mounted = render(<SpaceView spaceId="library" {...props} />);
    expect(animate).toHaveBeenCalledTimes(1);
    if (reason === "blur") window.dispatchEvent(new Event("blur"));
    if (reason === "hidden") {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    }
    if (reason === "reduce") { preference.matches = true; preference.dispatchEvent(new Event("change")); }
    expect(cancel).toHaveBeenCalledTimes(1);
    mounted.unmount();
    const afterUnmount = cancel.mock.calls.length;
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange"));
    preference.dispatchEvent(new Event("change"));
    expect(cancel).toHaveBeenCalledTimes(afterUnmount);
  });
  it.each(["unfocused", "hidden", "reduce"])("does not start decorative motion when %s", (reason) => {
    if (reason === "unfocused") vi.spyOn(document, "hasFocus").mockReturnValue(false);
    if (reason === "hidden") vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    if (reason === "reduce") preference.matches = true;
    render(<SpaceView spaceId="library" {...props} />);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe("SpaceView routing", () => {
  it.each([true,false])("submits research reader selection only after the shell navigation guard allows=%s",allowed=>{
    const order:string[]=[],changed=vi.fn(()=>order.push("selection"));
    const page=vi.fn((id:string)=>{expect(id).toBe("03");expect(changed).not.toHaveBeenCalled();order.push("guard");return allowed;});
    const prior={source_id:"previous-source",source_revision:"b".repeat(64),sha256:"b".repeat(64)};
    render(<SpaceView {...props} spaceId="vault" uiPageId="05" onOpenPage={page} sourceJourney={{target:prior,onChange:changed}}/>);
    fireEvent.click(screen.getByRole("button",{name:"在阅读页整理此来源"}));
    expect(page).toHaveBeenCalledOnce();
    if(allowed){expect(changed).toHaveBeenCalledOnce();expect(changed).toHaveBeenCalledWith({source_id:"derived-public",source_revision:"a".repeat(64),sha256:"a".repeat(64)});expect(order).toEqual(["guard","selection"]);}
    else{expect(changed).not.toHaveBeenCalled();expect(order).toEqual(["guard"]);expect(prior.source_id).toBe("previous-source");}
  });
  it("wraps the active space in the space-view container", () => {
    webMode();
    const { container } = render(<SpaceView spaceId="library" {...props} />);
    const view = container.querySelector(".space-view");
    expect(view).not.toBeNull();
    expect(view).toHaveAttribute("data-motion", "enter");
  });

  it("uses the same canonical page when there is no Tauri shell", () => {
    webMode();
    render(<SpaceView spaceId="settings" {...props} />);
    expect(screen.queryByText("WEB-settings")).not.toBeInTheDocument();
    expect(screen.getByRole("tab",{name:"模型与匹配"})).toBeInTheDocument();
  });

  it("routes library to the canonical library surface inside the Tauri shell", () => {
    desktopMode();
    render(<SpaceView spaceId="library" {...props} />);
    expect(screen.getByText("CANON-library")).toBeInTheDocument();
    expect(screen.queryByText("WEB-library")).not.toBeInTheDocument();
  });

  it("normalizes every old space to its formal page in Tauri", () => {
    desktopMode();
    for (const id of ["intake", "exchange"] as const) {
      const { unmount } = render(<SpaceView spaceId={id} {...props} />);
      expect(screen.getByText("CANON-exchange")).toBeInTheDocument();
      expect(document.querySelector(".space-view")).toHaveAttribute("data-space-page","16");
      unmount();
    }
    for (const [id,page] of [["vault","02"],["evidence","20"],["ai-assets","13"]] as const) {
      const { unmount } = render(<SpaceView spaceId={id} {...props} />);
      expect(document.querySelector(".space-view")).toHaveAttribute("data-space-page",page);
      expect(screen.queryByText("CANON-knowledge")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("routes workspace to the actual workspace and settings to formal preferences", () => {
    desktopMode();
    const workspace = render(<SpaceView spaceId="workspace" {...props} />);
    expect(screen.getByText("CANON-workspace")).toBeInTheDocument();
    expect(screen.queryByText("BACKUP")).not.toBeInTheDocument();
    workspace.unmount();

    render(<SpaceView spaceId="settings" {...props} />);
    expect(screen.getByRole("tab",{name:"模型与匹配"})).toBeInTheDocument();
    expect(screen.queryByText("CANON-learning")).not.toBeInTheDocument();
  });
});

describe("current settings plan route",()=>{
 it("mounts configuration and plans on page19 alongside existing recovery",async()=>{
  const user=userEvent.setup();
  render(<SpaceView spaceId="settings" uiPageId="19" {...props}/>);
  const models=screen.getByRole("tab",{name:"模型与匹配"});
  await user.click(models);
  expect(models).toHaveAttribute("aria-selected","true");
  expect(screen.getByRole("button",{name:"读取模型配置"})).toBeInTheDocument();
  await user.click(screen.getByText("本机服务与下载计划",{selector:"summary"}));
  expect(screen.getByRole("button",{name:"读取配置与部署计划"})).toBeVisible();
  const extensions=screen.getByRole("tab",{name:"扩展与插件"});
  await user.click(extensions);
  expect(extensions).toHaveAttribute("aria-selected","true");
  expect(models).toHaveAttribute("aria-selected","false");
  expect(screen.queryByRole("button",{name:"读取配置与部署计划"})).not.toBeInTheDocument();
 });
 it("keeps capability detail and catalogs free of settings configuration forms",()=>{
  render(<SpaceView spaceId="settings" uiPageId="17" {...props}/>);
  expect(screen.queryByRole("button",{name:"读取配置与部署计划"})).not.toBeInTheDocument();
 });
});

it("reveals the first real handoff action inside the existing exchange scroll owner, keeping summary focus", () => {
  render(<div data-testid="outer"><div className="dock-business-host" data-testid="business-host" style={{scrollPaddingBlockEnd:"12px"}}>
    <SpaceView {...props} spaceId="exchange" uiPageId="16"/>
  </div></div>);
  const outer = screen.getByTestId("outer");
  const owner = screen.getByTestId("business-host");
  const summary = screen.getByText("项目交接资料");
  const details = summary.closest("details")!;
  const first = details.querySelector<HTMLElement>(":scope > section > button[aria-haspopup=dialog]")!;
  expect(first.textContent).toBe("预览跨项目引用");
  Object.defineProperties(owner, {
    clientHeight:{value:710, configurable:true},
    scrollHeight:{value:757, configurable:true},
    clientTop:{value:0, configurable:true},
  });
  outer.scrollTop=31;
  owner.scrollTop=2;
  const ro=vi.spyOn(owner,"getBoundingClientRect").mockReturnValue(new DOMRect(0,90,1280,710));
  const rs=vi.spyOn(summary,"getBoundingClientRect").mockImplementation(()=>new DOMRect(39,741.4-(owner.scrollTop-2),1202,34));
  const rf=vi.spyOn(first,"getBoundingClientRect").mockImplementation(()=>new DOMRect(39,775.4-(owner.scrollTop-2),129,36));
  try {
    summary.focus();
    details.open=true;
    fireEvent(details,new Event("toggle"));
    expect(owner.scrollTop).toBe(26);
    expect(first.getBoundingClientRect().bottom).toBeLessThanOrEqual(788);
    expect(summary.getBoundingClientRect().top).toBeGreaterThanOrEqual(90);
    expect(document.activeElement).toBe(summary);
    expect(outer.scrollTop).toBe(31);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent(details,new Event("toggle"));
    expect(owner.scrollTop).toBe(26);
    details.open=false;
    fireEvent(details,new Event("toggle"));
    expect(owner.scrollTop).toBe(26);
    expect(outer.scrollTop).toBe(31);
  } finally {ro.mockRestore();rs.mockRestore();rf.mockRestore();}
});
