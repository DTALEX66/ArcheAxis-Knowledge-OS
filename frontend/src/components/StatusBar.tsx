import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { workspaceDialogOpen } from "../presentation/focus";
import type { SpaceId } from "../spaces/spaces";
import { CommandPalette } from "./CommandPalette";
import { ThemePicker } from "./ThemePicker";
import { DiagnosticCenterTrigger } from "./DiagnosticConsole";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { AaosIcon } from "./AaosIcon";
import { AAOS_THEME_REGISTRY } from "../design-system/theme";
import { useAaosTheme } from "../design-system/ThemeProvider";
import type { ObjectReference } from "../api/generated/research-contract";
import "./StitchWindowToolbar.css";

export type BackendDisplayState = "checking" | "available" | "unavailable" | "web";
interface StatusBarProps {
  auxiliaryActions?: ReactNode;
  mastActions?: ReactNode;
  /** Actual workspace state only: summaries/links, never a second job ledger. */
  workspaceStatus?: { summary: string; alert: boolean; urgent: boolean; autoOpen?: boolean; hasDraft: boolean; content: ReactNode };
  commandPaletteOpen?: boolean;
  activeSpace: SpaceId;
  backendState: BackendDisplayState;
  externalDev?: boolean;
  onPage?: (id: string) => void;
  onOpenObject?: (reference: ObjectReference, contentSha?: string) => void;
  onNavigate?: (id: SpaceId) => void;
  onOpenCapability?: (id: string) => void;
  selectedCapabilityId?: string | null;
  onCommandPaletteOpenChange?: (open: boolean) => void;
  commandPaletteOpenRequest?: number;
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
}
const BACKEND_LABELS: Record<BackendDisplayState, string> = {
  checking: "正在检查本地连接…", available: "本地连接可用", unavailable: "本地连接不可用", web: "浏览器预览",
};

/** App still owns readiness, recovery, commands and guarded navigation. No parallel state. */
export function StatusBar({ auxiliaryActions, mastActions, workspaceStatus, commandPaletteOpen = false, backendState, externalDev = false, onNavigate = () => {}, onPage, onOpenObject, onOpenCapability, selectedCapabilityId, onCommandPaletteOpenChange, commandPaletteOpenRequest, inspectorOpen = true, onToggleInspector = () => {} }: StatusBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const statusCenter=useRef<HTMLDetailsElement>(null);
  const hasStatus=Boolean(workspaceStatus);
  // Status urgency is an announcement, not permission to cover the active page.
  // Keep the existing disclosure mounted; only the user opens it via its
  // summary or shortcut. The legacy autoOpen input is intentionally ignored.
  useEffect(()=>{
    if(!hasStatus)return;
    const shortcut=(event:KeyboardEvent)=>{
      if(commandPaletteOpen||event.defaultPrevented||event.repeat||event.isComposing||event.keyCode===229||event.getModifierState("AltGraph")||workspaceDialogOpen())return;
      if(!event.ctrlKey||!event.altKey||event.shiftKey||event.metaKey||event.key.toLowerCase()!=="j")return;
      const center=statusCenter.current;if(!center)return;
      event.preventDefault();
      // Inspect the status while editing without dropping a caret or an IME target.
      const writing = document.activeElement?.matches('[aria-label="文档草稿编辑器"] .tiptap[contenteditable="true"]');
      center.open=!center.open;
      if (!writing) center.querySelector("summary")?.focus();
    };
    window.addEventListener("keydown",shortcut);return()=>window.removeEventListener("keydown",shortcut);
  },[hasStatus,commandPaletteOpen]);
  const hasTools=hasStatus||Boolean(auxiliaryActions);
  useEffect(()=>{
    const center=statusCenter.current;
    if(!hasTools||!center)return;
    // ActivityDock uses a portal. Its DOM lives here but React's blur and
    // key events bubble through the rendering owner, outside this menu.
    const inOverlay=(node:EventTarget|null)=>node instanceof Element && node.closest(
      '[role="dialog"],[role="alertdialog"],[role="listbox"],[role="option"],[data-radix-popper-content-wrapper]');
    const outside=(event:Event)=>{
      const next=event.target;
      if(!center.open||!(next instanceof Node)||center.contains(next)||inOverlay(next)||workspaceDialogOpen())return;
      center.open=false;
    };
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=="Escape"||event.defaultPrevented||event.isComposing||event.keyCode===229||!center.open||
        inOverlay(event.target)||workspaceDialogOpen())return;
      event.preventDefault();
      event.stopPropagation();
      center.open=false;
      center.querySelector("summary")?.focus();
    };
    center.addEventListener("keydown",escape);
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("focusin",outside,true);
    return ()=>{
      center.removeEventListener("keydown",escape);
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("focusin",outside,true);
    };
  },[hasTools]);
  useEffect(()=>{
    if(commandPaletteOpen&&statusCenter.current)statusCenter.current.open=false;
  },[commandPaletteOpen]);
  const { theme } = useAaosTheme();
  const connection = <span className="stitch-connection-state" data-state={backendState} role="status" title={BACKEND_LABELS[backendState]}>{BACKEND_LABELS[backendState]}{externalDev ? " · 开发" : ""}</span>;
  const inspector = !selectedCapabilityId ? <button type="button" className="inspector-trigger stitch-window-icon" aria-keyshortcuts="Control+Alt+I" aria-label={inspectorOpen ? "收起相关资料" : "显示相关资料"} aria-expanded={inspectorOpen} onClick={onToggleInspector} title="相关资料（Ctrl+Alt+I）"><AaosIcon name="Panel" size={18} /><span className="research-inspector-caption">相关资料</span></button> : null;
  const settings = <AaosDialog brief title="界面与工具" description="选择主题或打开设置。" open={settingsOpen} onOpenChange={setSettingsOpen} trigger={<button type="button" className="stitch-window-tool-settings" aria-label="界面与工具设置" title="主题与设置"><SlidersHorizontal size={18}/>{auxiliaryActions && "主题与设置"}</button>} contentClassName="stitch-window-settings-dialog"><ThemePicker/><button type="button" onClick={()=>setSettingsOpen(false)}>关闭工具</button><button type="button" onClick={() => { setSettingsOpen(false); onPage?.("19"); }}>打开设置</button></AaosDialog>;
  const label = backendState === "available" ? "本机空间" : backendState === "web" ? "浏览预览" : backendState === "unavailable" ? "本机离线" : "连接中";
  const visibleLabel=backendState==="unavailable"?"本机离线":workspaceStatus?.urgent?"待确认":workspaceStatus?.alert?"状态异常":workspaceStatus?.hasDraft?"有草稿":label;
  const centerLabel=workspaceStatus?.summary&&(workspaceStatus.alert||workspaceStatus.urgent||workspaceStatus.hasDraft)?`${label}，更多工具；${workspaceStatus.summary}`:`${label}，更多工具`;
  return <div className="stitch-window-tools" role="group" aria-label="搜索与工作空间工具">
    <span className="status-bar-brand" aria-hidden="true" style={{display:"none"}}><img src={AAOS_THEME_REGISTRY[theme].brandMark} alt=""/></span>
    <CommandPalette openRequest={commandPaletteOpenRequest} onPage={onPage} onOpenObject={onOpenObject} onNavigate={onNavigate} onOpenCapability={onOpenCapability} onOpenChange={onCommandPaletteOpenChange}/>
    {mastActions}
    {!auxiliaryActions&&!workspaceStatus && <>{connection}{inspector}</>}
    {workspaceStatus?.summary?<span className="sr-only" role={workspaceStatus.alert||workspaceStatus.urgent?"alert":"status"}>{workspaceStatus.summary}</span>:null}
    {auxiliaryActions||workspaceStatus ? <details className="orbit-utilities" ref={statusCenter} data-workspace-status-center={workspaceStatus?true:undefined} data-state-attention={workspaceStatus?.urgent?"urgent":workspaceStatus?.alert?"alert":workspaceStatus?.hasDraft?"draft":undefined}
      >
      <summary title="更多" aria-label={centerLabel} aria-keyshortcuts={workspaceStatus?"Control+Alt+J":undefined}><i aria-hidden="true"/>{visibleLabel}{externalDev && " · 开发"}<ChevronDown size={14} aria-hidden="true"/></summary>
      <div>{workspaceStatus?<section className="workspace-status-overview" aria-label="工作状态与任务">{connection}{workspaceStatus.content}</section>:null}{auxiliaryActions}{inspector}{settings}<DiagnosticCenterTrigger showLabel/>{!workspaceStatus&&connection}</div>
    </details> : <><DiagnosticCenterTrigger/>{settings}</>}
  </div>;
}
