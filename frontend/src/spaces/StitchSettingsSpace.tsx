import { productEdition, productName } from "../presentation/productIdentity";
import { FutureHostBoundary, useFutureHostReadBasis, settingsHostObject } from "../components/FutureHostBoundary";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { WORKBENCH_ENTRIES } from "./OrbitReading";
import { workspaceRailEntries } from "../components/FusionWorkspaceRail";
import { brandArtwork } from "../design-system/theme";
import qiPortrait from "../assets/sideglass/qi-mascot-v1.png";
import { type ContextType } from "react";
import { AaosSelectExtras } from "../design-system/AaosSelect";
import { builtinWallpaper, builtinWallpaperAvailable, isBuiltinWallpaperId } from "../design-system/builtinWallpapers";
import { requestFirstUseGuide } from "../presentation/guideProgress";
import { useAaosTheme } from "../design-system/ThemeProvider";
import { GlassSurface } from "../design-system/GlassSurface";
import { PageHeader, SecondaryRail } from "../design-system/shell";
import { Palette, Cpu, Cable, Puzzle, Database, ShieldCheck, Activity, UsersRound, Moon, Sun, Monitor, Check, ChevronRight, CircleHelp, PanelsTopLeft, Settings2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MotionCue } from "../components/MotionCue";
import { BackupPanel } from "../components/BackupPanel";
import { ModelConfigurationPanel } from "../components/ModelConfigurationPanel";
import { ProviderPreview } from "../components/ProviderPreview";
import { ConfigurationPlanPanel } from "../components/ConfigurationPlanPanel";
import { ThemePicker } from "../components/ThemePicker";
import { AppearanceEditor } from "../components/AppearanceEditor";
import { SurfaceAppearanceEditor } from "../components/SurfaceAppearanceEditor";
import { OpticalBackdropPreview } from "../design-system/OpticalLayer";
import { AaosIcon } from "../components/AaosIcon";
import { UsageGuidePanel } from "../components/UsageGuide";
import { DiagnosticCenterTrigger } from "../components/DiagnosticConsole";
import "./stitch-settings.css";

// Keep Radix as the single source of options and changes. An unloaded asset
// cannot turn into an enabled shortcut, even when an old preference names it.
const renderAppearanceTiles: NonNullable<ContextType<typeof AaosSelectExtras>> = ({ label, options, value, disabled, choose }) => {
  if (label === "颜色方案") return <div className="settings-theme-options" role="group" aria-label="界面外观">
    {options.map(option => {
      const Icon = option.value === "white" ? Sun : option.value === "black" ? Moon : Monitor;
      return <button type="button" key={option.value} data-appearance-tone={option.value}
        aria-pressed={option.value===value} disabled={disabled||option.disabled} onClick={()=>choose(option.value)}>
        <span className="settings-theme-preview" aria-hidden="true"><span/><span/></span>
        <span><Icon size={16} aria-hidden/>{option.label}{option.value===value&&<Check size={16} aria-hidden/>}</span>
      </button>;
    })}
  </div>;
  if (label !== "内置动态背景") return null;
  const installed = options.filter(option => isBuiltinWallpaperId(option.value) && builtinWallpaperAvailable(option.value));
  if (!installed.length) return null;
  return <div className="settings-wall-options" role="group" aria-label="星环壁纸">
    {installed.map(option => <button key={option.value} type="button" aria-pressed={option.value===value}
      disabled={disabled||option.disabled} onClick={()=>choose(option.value)}>
      <img src={builtinWallpaper(option.value, "1280x800")?.poster} alt="" width={1280} height={800}/>
      <span>{option.label}{option.value===value&&<Check size={16} aria-hidden/>}</span>
    </button>)}
  </div>;
};

export const ORBIT_SETTINGS_SECTIONS = [
  {id:"general", Icon:Palette, label:"通用与外观"}, {id:"models", Icon:Cpu, label:"模型与连接"},
  {id:"materials", Icon:Cable, label:"资料处理与连接"}, {id:"extensions", Icon:Puzzle, label:"扩展与插件"},
  {id:"workspace", Icon:Database, label:"数据与备份"}, {id:"privacy", Icon:ShieldCheck, label:"隐私与权限"},
  {id:"diagnostics", Icon:Activity, label:"系统与诊断"},
] as const;
export type SettingsSection = typeof ORBIT_SETTINGS_SECTIONS[number]["id"];

export type SettingsEntry = { section: SettingsSection };
export function StitchSettingsSpace({ hasUnsavedDrafts = false, entry, onOpenPage, futureHostActive=false }: { futureHostActive?:boolean; hasUnsavedDrafts?: boolean; entry?: SettingsEntry; onOpenPage?: (page:string)=>boolean|void|"pending" }) {
  const futureHost=useFutureHostReadBasis();
  const [active, setActive] = useState<SettingsSection>(entry?.section ?? "general");
  useEffect(() => { setActive(entry?.section ?? "general"); }, [entry]);
  const [sampleCollapsed,setSampleCollapsed]=useState(false);
  const { theme }=useAaosTheme();
  const [appearanceVisited, setAppearanceVisited] = useState(active === "general");
  useEffect(() => { if (active === "general") setAppearanceVisited(true); }, [active]);
  const id = useId();
  const backgroundSettings=useRef<HTMLDivElement>(null);
  const appearanceScroll=useRef<HTMLDivElement>(null);
  const layoutPreview=useRef<HTMLElement>(null);
  const materialSettings=useRef<HTMLDivElement>(null);
  const reveal = (target: HTMLElement|null) => {
    if (!target) return;
    target.focus({preventScroll:true});
    target.scrollIntoView?.({block:"start",inline:"nearest"});
  };
  const shortcut=(page:string,label:string)=>onOpenPage?<button type="button" data-context-command="open" data-context-label={label}
    onClick={()=>onOpenPage(page)}>{label}<ChevronRight size={16} aria-hidden/></button>:null;
  const panels: Record<SettingsSection, ReactNode> = {
    general: <><section className="sideglass-appearance-region" aria-labelledby={id + "-appearance"}>{(active === "general" || appearanceVisited) && <div className="aaos-appearance-layout sideglass-full-appearance">
      <GlassSurface as="section" material="pane" lens={false} className="appearance-preference-controls sideglass-appearance-pane" aria-label="外观设置操作" data-context-surface="settings" data-context-identity="general">
        <div className="appearance-preference-heading">
          <PageHeader sideglassStage sideglassCompact="navigation" eyebrow="设置" title={ORBIT_SETTINGS_SECTIONS[0].label}/>
          <button type="button" data-context-command="inspect" data-context-label="预览工作台布局" onClick={()=>reveal(layoutPreview.current)}>
            <PanelsTopLeft size={16} aria-hidden/>布局预览
          </button>
          <button type="button" data-context-command="view" data-context-label="编辑背景与配色" aria-controls={id+"-background-settings"} onClick={()=>{
            const target=backgroundSettings.current;
            if(!target)return;
            target.focus({preventScroll:true});
            const behavior=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches?"instant":"smooth";
            const scroller=appearanceScroll.current;
            if(scroller&&scroller.scrollHeight>scroller.clientHeight+1&&typeof scroller.scrollTo==="function"){
              const top=target.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop;
              scroller.scrollTo({top:Math.max(0,top-10),behavior});
            }else target.scrollIntoView?.({block:"start",behavior});
          }}>编辑背景与配色</button>
          <button type="button" data-context-command="details" data-context-label="使用引导" onClick={()=>requestFirstUseGuide("context")}>
            <CircleHelp size={16} aria-hidden/>帮助
          </button>
        </div>
        <div ref={appearanceScroll} className="appearance-preference-scroll" aria-label="可滚动外观选项" role="region" tabIndex={0}>
          <h3 id={id + "-appearance"}>外观</h3>
          <AaosSelectExtras.Provider value={renderAppearanceTiles}>
            <ThemePicker showLabel/>
            <div className="settings-material-link">
              <span>背景与材质</span>
              <button type="button" onClick={()=>reveal(materialSettings.current)}><Settings2 size={16} aria-hidden/>色调与布局</button>
            </div>
            <div id={id+"-background-settings"} ref={backgroundSettings} tabIndex={-1} className="appearance-background-destination">
              <AppearanceEditor active={active === "general"}/>
            </div>
          </AaosSelectExtras.Provider>
          <div ref={materialSettings} tabIndex={-1} className="settings-material-controls">
            <SurfaceAppearanceEditor active={active === "general"}/>
          </div>
          <aside ref={layoutPreview} tabIndex={-1} className="aaos-appearance-preview" aria-label="当前外观实时预览">
            <div className="appearance-sample-heading">
              <h3 className="appearance-preview-heading" tabIndex={-1}>工作台预览</h3>
              <button type="button" aria-pressed={sampleCollapsed} onClick={()=>setSampleCollapsed(value=>!value)}>
                <MotionCue kind="panel" expanded={!sampleCollapsed}/>{sampleCollapsed?"预览展开主侧栏":"预览收起主侧栏"}
              </button>
            </div>
            <div className="appearance-sample" data-sample-sidebar={sampleCollapsed?"collapsed":"expanded"} role="img" aria-label="工作台布局样板，跟随主题和真实背景，非业务记录或可操作控件">
              {active === "general" && <OpticalBackdropPreview/>}
              <div className="appearance-sample-shell" aria-hidden="true">
                <div className="appearance-sample-sidebar">
                  <canvas className="appearance-sample-rim" aria-hidden="true"/>
                  <span className="appearance-sample-brand">
                    <img key={sampleCollapsed?"symbol":"full"} className="aaos-brand-mark" {...brandArtwork(sampleCollapsed)} alt=""/>
                  </span>
                  <div className="appearance-sample-primary">{workspaceRailEntries.filter(item=>item.kind==="primary").map(item=><span key={item.page} data-sample-page={item.page} data-sample-current={item.page==="01"||undefined}><AaosIcon name={item.icon} size={14}/><span>{item.label}</span></span>)}<span><UsersRound size={14} aria-hidden/><span>协作</span></span></div>
                  <div className="appearance-sample-rail" hidden={sampleCollapsed}><strong>工作台</strong><b><AaosIcon name="LayoutGrid" size={13}/>今日概览</b>{WORKBENCH_ENTRIES.map(([label,,Icon])=><span key={label}><Icon size={13} aria-hidden/>{label}</span>)}</div>
                  <div className="appearance-sample-utilities"><span className="appearance-sample-all"><AaosIcon name="Apps" size={13}/><span>全部页面</span></span><span className="appearance-sample-setting"><AaosIcon name="Settings" size={13}/><span>设置</span></span><span className="appearance-sample-collapse"><AaosIcon name="Panel" size={14}/></span></div>
                </div>
                <div className="appearance-sample-workspace">
                  <div className="appearance-sample-header"><canvas className="appearance-sample-rim" aria-hidden="true"/><b>工作台</b><div className="appearance-sample-tools"><span className="appearance-sample-qi"><img src={qiPortrait} alt="" width={1254} height={1254}/><span>知知</span></span><span><AaosIcon name="Search" size={12}/><span>全局命令</span></span><span>{theme==="black"?<Sun size={12}/>:<Moon size={12}/>}</span><span>本机空间 <AaosIcon name="Expand" size={10}/></span></div></div>
                  <div className="appearance-sample-hero"><strong data-aaos-wall-readable="">今天想探索什么？</strong><div className="appearance-sample-search"><canvas className="appearance-sample-rim" aria-hidden="true"/><AaosIcon name="Search" size={16}/><span>搜索本地知识与资料</span>
                    <span className="appearance-sample-import"><AaosIcon name="ImportDocument" size={13}/>导入资料</span>
                  </div></div>
                  <div className="appearance-sample-recent" data-workbench-pane="recent"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>最近资料</strong><span className="appearance-sample-plan-row"><AaosIcon name="Knowledge" size={13}/>继续阅读 · 样板</span><div className="appearance-sample-file-grid">{["SRT","ODS","TXT"].map(format=><div key={format} data-sample-format={format}><AaosIcon name="Source" size={14}/>{format}</div>)}</div></div>
                  <div className="appearance-sample-plan" data-workbench-pane="plan"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>今日安排与待办</strong><span className="appearance-sample-plan-row"><AaosIcon name="Review" size={13}/>复习与学习 · 样板</span><span className="appearance-sample-plan-row"><AaosIcon name="Source" size={13}/>已保存文档 · 样板</span></div>
                </div>
              </div>
            </div>
            <p>外观与当前窗口同步。主侧栏可折叠，业务目录在同一侧栏；折叠后可呼出目录覆盖层。样板不读取个人记录。</p>
          </aside>
        <p className="appearance-motion-note">动效跟随系统的减少动态效果设置。</p>
        <UsageGuidePanel scrollOwner={appearanceScroll}/>
        </div>
      </GlassSurface>
    </div>}</section></>,
    models: <><p>本地和云端分别配置。云端请求须经过对应授权。</p>
      {active === "models" && <ProviderPreview />}<ModelConfigurationPanel futureHostActive={futureHostActive&&active==="models"}/>
      <details className="settings-local-service-plan"><summary>本机服务与下载计划</summary><ConfigurationPlanPanel /></details></>,
    materials: <><p>导入资料、查看来源与版本、发起检索分别在对应工作区完成。</p>
      {onOpenPage && <div className="stitch-settings-shortcuts" role="group" aria-label="资料业务入口">{shortcut("16","导入导出与互通")}{shortcut("20","版本、来源与历史")}{shortcut("05","研究空间与检索")}</div>}
      <p>此处尚不能编辑解析规则、检索来源或外部资料库连接。</p></>,
    extensions: <><p>在「资源与扩展」查看学科模板、接入来源和本机运行设置。在能力目录查找操作位置与使用条件。</p>
      {onOpenPage && <div className="stitch-settings-shortcuts" role="group" aria-label="扩展与能力入口">{shortcut("15","资源与扩展")}{shortcut("17","全部能力与未来蓝图")}</div>}
      <p>登记的扩展可能尚未安装。使用前请分别确认组件是否就绪、当前工作区是否启用，以及是否已授权本次操作。</p></>,
    workspace: <BackupPanel hasUnsavedDrafts={hasUnsavedDrafts} />,
    privacy: <><FutureHostBoundary page="P19" anchor="settings.privacy" active={futureHostActive&&active==="privacy"}
      scope={futureHost.scope} object={settingsHostObject(futureHost.scope)} objectScope={futureHost.scope}/>
      <p>全局联网、外发与日志策略的编辑入口尚未接入此分区。</p><p>进入 AI 库后，在左侧导航抽屉中依次选择「知识与记忆」和「授权上下文」。选择要授权的知识，指定用途、允许的操作和到期时间。草稿不会授权。</p>
      <div className="stitch-settings-shortcuts" role="group" aria-label="权限入口">{shortcut("13","前往 AI 库")}</div></>,
    diagnostics: <><p>{productName} · <strong>{productEdition}</strong></p><p>查看现有服务和工作区诊断，状态以实际回执为准。</p><DiagnosticCenterTrigger showLabel />
      <div className="stitch-settings-shortcuts" role="group" aria-label="记录与帮助">
        {shortcut("22","任务与记录")}
        <button type="button" data-context-command="details" data-context-label="按任务查找帮助" onClick={()=>requestFirstUseGuide("center")}>使用引导与帮助<ChevronRight size={16} aria-hidden/></button>
      </div></>,
  };

  return <section className="stitch-settings" aria-label="系统与可靠性" data-section="backup" tabIndex={-1}>
    <TabsPrimitive.Root className="stitch-settings-layout" orientation="vertical" activationMode="automatic" value={active} onValueChange={value => {
      const section = ORBIT_SETTINGS_SECTIONS.find(item => item.id === value);
      if (section) setActive(section.id);
    }}>
      <SecondaryRail className="tide-section-rail" title="设置" label="设置导航">
          <TabsPrimitive.List className="aaos-rail-list" aria-label="设置分组">
            {ORBIT_SETTINGS_SECTIONS.map(section => <TabsPrimitive.Trigger key={section.id} value={section.id} className="aaos-rail-item"
              onKeyDownCapture={event => { if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) event.stopPropagation(); }}>
              <section.Icon size={18} aria-hidden/><span className="aaos-rail-label">{section.label}</span>
            </TabsPrimitive.Trigger>)}
          </TabsPrimitive.List>
        </SecondaryRail>
      <div className="stitch-settings-content">
        {ORBIT_SETTINGS_SECTIONS.map(section => <TabsPrimitive.Content key={section.id} value={section.id} forceMount
          hidden={active!==section.id} tabIndex={0} data-context-surface="settings" data-context-identity={section.id}>
          <GlassSurface as="section" material="pane" lens={false}
            className={"sideglass-stage-body stitch-settings-pane stitch-settings-" + section.id + (section.id === "extensions" ? " stitch-settings-plans" : "")}>
            {section.id!=="general" && <PageHeader sideglassStage sideglassCompact="navigation" eyebrow="设置" title={section.label} />}
            {panels[section.id]}
          </GlassSurface>
        </TabsPrimitive.Content>)}
      </div>
    </TabsPrimitive.Root>
  </section>;
}
