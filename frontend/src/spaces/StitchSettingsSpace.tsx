import { FutureHostBoundary, useFutureHostReadBasis, settingsHostObject } from "../components/FutureHostBoundary";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { WORKBENCH_ENTRIES } from "./OrbitReading";
import { AAOS_THEME_REGISTRY } from "../design-system/theme";
import { useAaosTheme } from "../design-system/ThemeProvider";
import { GlassSurface } from "../design-system/GlassSurface";
import { PageHeader, SecondaryRail } from "../design-system/shell";
import { Palette, Cpu, Cable, Puzzle, Database, ShieldCheck, Activity } from "lucide-react";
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

export const ORBIT_SETTINGS_SECTIONS = [
  {id:"general", Icon:Palette, label:"通用与外观"}, {id:"models", Icon:Cpu, label:"模型与匹配"},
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
  const [sampleRail,setSampleRail]=useState(false);
  const { sideglassLayout, theme }=useAaosTheme();
  const [appearanceVisited, setAppearanceVisited] = useState(active === "general");
  useEffect(() => { if (active === "general") setAppearanceVisited(true); }, [active]);
  const id = useId();
  const backgroundSettings=useRef<HTMLDivElement>(null);
  const appearanceScroll=useRef<HTMLDivElement>(null);
  const shortcut=(page:string,label:string)=>onOpenPage?<button type="button" onClick={()=>onOpenPage(page)}>{label}</button>:null;
  const panels: Record<SettingsSection, ReactNode> = {
    general: <><section className="sideglass-appearance-region" aria-labelledby={id + "-appearance"}><h3 id={id + "-appearance"}>外观</h3>{(active === "general" || appearanceVisited) && <div className="aaos-appearance-layout sideglass-full-appearance">
      <GlassSurface as="aside" material="pane" lens={false} className="aaos-appearance-preview sideglass-appearance-pane" aria-label="当前外观实时预览">
        <PageHeader sideglassStage sideglassCompact="navigation" eyebrow="设置" title={ORBIT_SETTINGS_SECTIONS[0].label}/>
        <div className="appearance-sample-heading">
          <h3 className="appearance-preview-heading" tabIndex={-1}>工作台预览</h3>
          <button type="button" aria-pressed={sampleRail} onClick={()=>setSampleRail(value=>!value)}>
            <MotionCue kind="panel" expanded={sampleRail}/>预览左侧导航
          </button>
        </div>
        <div className="appearance-sample" data-sample-dock={sampleRail && sideglassLayout==="fixed" ? "split" : "overlay"} role="img" aria-label="工作台布局样板，跟随主题和真实背景，非业务记录或可操作控件">
          {active === "general" && <OpticalBackdropPreview/>}
          <div className="appearance-sample-shell" aria-hidden="true">
            <span className="appearance-sample-brand" data-aaos-wall-readable="brand">
              <img className="aaos-brand-mark" src={AAOS_THEME_REGISTRY[theme].brandMark} width={592} height={354} alt=""/>
            </span>
            <div className="appearance-sample-nav"><canvas className="appearance-sample-rim" aria-hidden="true"/><b>工作台</b><span>我的资源</span><span>资料库</span><span>学习库</span><span>研究库</span><span>AI 库</span><span>协作</span></div>
            <div className="appearance-sample-rail" hidden={!sampleRail}><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>工作台</strong><b>今日概览</b>{WORKBENCH_ENTRIES.map(([label])=><span key={label}>{label}</span>)}</div>
            <div className="appearance-sample-hero"><strong data-aaos-wall-readable="">今天想探索什么？</strong><div className="appearance-sample-search"><canvas className="appearance-sample-rim" aria-hidden="true"/><AaosIcon name="Search" size={16}/><span>搜索本地知识与资料</span>
              <span className="appearance-sample-import"><AaosIcon name="ImportDocument" size={13}/>导入资料</span>
            </div></div>
            <div className="appearance-sample-recent" data-workbench-pane="recent"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>最近资料</strong><span className="appearance-sample-plan-row"><AaosIcon name="Knowledge" size={13}/>继续阅读 · 样板</span><div className="appearance-sample-file-grid">{["SRT","ODS","TXT"].map(format=><div key={format} data-sample-format={format}><AaosIcon name="Source" size={14}/>{format}</div>)}</div></div>
            <div className="appearance-sample-plan" data-workbench-pane="plan"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>今日安排与待办</strong><span className="appearance-sample-plan-row"><AaosIcon name="Review" size={13}/>复习与学习 · 样板</span><span className="appearance-sample-plan-row"><AaosIcon name="Source" size={13}/>已保存文档 · 样板</span></div>
          </div>
        </div>
        <p>外观与当前窗口同步。固定导航预览为宽屏布局；窄窗继续浮出。样板不读取个人记录。</p>
      </GlassSurface>
      <GlassSurface as="section" material="pane" lens={false} className="appearance-preference-controls sideglass-appearance-pane" aria-label="外观设置操作">
        <div className="appearance-preference-heading">
          <h3 className="appearance-preference-title">外观</h3>
          <button type="button" aria-controls={id+"-background-settings"} onClick={()=>{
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
        </div><div ref={appearanceScroll} className="appearance-preference-scroll" aria-label="可滚动外观选项" role="region" tabIndex={0}><ThemePicker showLabel/>
        <SurfaceAppearanceEditor active={active === "general"}/>
        <div id={id+"-background-settings"} ref={backgroundSettings} tabIndex={-1} className="appearance-background-destination"><AppearanceEditor active={active === "general"}/></div>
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
    extensions: <><p>在「资源与扩展」管理已登记资源、连接状态与工作区开关。具体任务是否可用仍需在对应业务页核对。</p>
      {onOpenPage && <div className="stitch-settings-shortcuts" role="group" aria-label="扩展与能力入口">{shortcut("15","资源与扩展")}{shortcut("17","全部能力与未来蓝图")}</div>}
      <p>尚未接入的扩展可在能力目录查看计划位置，不会在此提供虚假安装或启停操作。</p></>,
    workspace: <BackupPanel hasUnsavedDrafts={hasUnsavedDrafts} />,
    privacy: <><FutureHostBoundary page="P19" anchor="settings.privacy" active={futureHostActive&&active==="privacy"}
      scope={futureHost.scope} object={settingsHostObject(futureHost.scope)} objectScope={futureHost.scope}/>
      <p>全局联网、外发与日志策略的编辑入口尚未接入此分区。</p><p>可在 AI 库的「授权上下文」管理可用知识、用途、操作与时限。查看诊断不会修改授权。</p>
      <div className="stitch-settings-shortcuts" role="group" aria-label="权限与诊断入口">{shortcut("13","打开项目记忆与上下文")}<DiagnosticCenterTrigger showLabel /></div></>,
    diagnostics: <><p>查看现有服务和工作区诊断，状态以实际回执为准。</p><DiagnosticCenterTrigger showLabel /></>,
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
          hidden={active!==section.id} tabIndex={0}>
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
