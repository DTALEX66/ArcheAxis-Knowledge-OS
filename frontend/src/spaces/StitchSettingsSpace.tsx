import * as TabsPrimitive from "@radix-ui/react-tabs";
import { GlassSurface } from "../design-system/GlassSurface";
import { PageHeader, SecondaryRail } from "../design-system/shell";
import { Palette, Cpu, Cable, Puzzle, Database, ShieldCheck, Activity } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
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
export function StitchSettingsSpace({ hasUnsavedDrafts = false, entry, onOpenPage }: { hasUnsavedDrafts?: boolean; entry?: SettingsEntry; onOpenPage?: (page:string)=>boolean|void|"pending" }) {
  const [active, setActive] = useState<SettingsSection>(entry?.section ?? "general");
  useEffect(() => { setActive(entry?.section ?? "general"); }, [entry]);
  const [sampleRail,setSampleRail]=useState(false);
  const [appearanceVisited, setAppearanceVisited] = useState(active === "general");
  useEffect(() => { if (active === "general") setAppearanceVisited(true); }, [active]);
  const id = useId();
  const shortcut=(page:string,label:string)=>onOpenPage?<button type="button" onClick={()=>onOpenPage(page)}>{label}</button>:null;
  const panels: Record<SettingsSection, ReactNode> = {
    general: <><section aria-labelledby={id + "-appearance"}><h3 id={id + "-appearance"}>外观</h3>{(active === "general" || appearanceVisited) && <div className="aaos-appearance-layout sideglass-full-appearance">
      <aside className="aaos-appearance-preview" aria-label="当前外观实时预览"><div className="appearance-sample-heading">
          <strong>工作台预览</strong>
          <button type="button" aria-pressed={sampleRail} onClick={()=>setSampleRail(value=>!value)}>预览左侧导航</button>
        </div>
        <div className="appearance-sample" role="img" aria-label="工作台布局样板，跟随主题和真实背景，非业务记录或可操作控件">
          {active === "general" && <OpticalBackdropPreview/>}
          <div className="appearance-sample-shell" aria-hidden="true">
            <div className="appearance-sample-brand">星环知识系统</div>
            <div className="appearance-sample-nav"><canvas className="appearance-sample-rim" aria-hidden="true"/><b>工作台</b><span>资料库</span><span>学习库</span><span>研究库</span><span>AI 库</span><span>协作</span></div>
            <div className="appearance-sample-rail" hidden={!sampleRail}><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>工作台</strong><b>今日概览</b><span>资料处理</span><span>知识笔记</span><span>学习课堂</span><span>复用记录</span></div>
            <div className="appearance-sample-hero"><strong>今天想探索什么？</strong><div className="appearance-sample-search"><canvas className="appearance-sample-rim" aria-hidden="true"/><AaosIcon name="Search" size={16}/>搜索本地知识与资料</div><span>导入资料　·　知识笔记　·　继续学习</span></div>
            <div className="appearance-sample-recent" data-workbench-pane="recent"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>最近资料</strong><span>按导入时间排列</span></div>
            <div className="appearance-sample-plan" data-workbench-pane="plan"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>今日安排与待办</strong><span>复习与学习</span></div>
          </div>
        </div>
        <p>外观与当前窗口同步预览。样板不读取个人记录。</p>
      </aside>
      <div className="appearance-preference-controls"><ThemePicker showLabel/><AppearanceEditor active={active === "general"}/><SurfaceAppearanceEditor active={active === "general"}/></div>
    </div>}<p>动效跟随系统的减少动态效果设置。</p></section><UsageGuidePanel /></>,
    models: <><p>本地和云端分别配置。云端请求须经过对应授权。</p>
      {active === "models" && <ProviderPreview />}<ModelConfigurationPanel /></>,
    materials: <><p>导入资料、查看来源与版本、发起检索分别在对应工作区完成。</p>
      {onOpenPage && <div className="stitch-settings-shortcuts" role="group" aria-label="资料业务入口">{shortcut("16","导入导出与互通")}{shortcut("20","版本、来源与历史")}{shortcut("05","研究空间与检索")}</div>}
      <p>此处尚不能编辑解析规则、检索来源或外部资料库连接。</p></>,
    extensions: <><p>这里可查看配置计划。计划不代表已安装或已启用，此分区当前不执行插件启停。</p>
      {onOpenPage && <div className="stitch-settings-shortcuts" role="group" aria-label="扩展与能力入口">{shortcut("15","资源与扩展")}{shortcut("17","全部能力与未来蓝图")}</div>}
      <ConfigurationPlanPanel /></>,
    workspace: <BackupPanel hasUnsavedDrafts={hasUnsavedDrafts} />,
    privacy: <><p>全局联网、外发与日志策略的编辑入口尚未接入此分区。</p><p>可在 AI 库的「授权上下文」管理可用知识、用途、操作与时限。查看诊断不会修改授权。</p>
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
            <PageHeader sideglassStage sideglassCompact="navigation" eyebrow="设置" title={section.label} />
            {panels[section.id]}
          </GlassSurface>
        </TabsPrimitive.Content>)}
      </div>
    </TabsPrimitive.Root>
  </section>;
}
