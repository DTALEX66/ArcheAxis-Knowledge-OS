import { GlassSurface } from "../design-system/GlassSurface";
import { PageHeader, SecondaryRail } from "../design-system/shell";
import { Palette, Cpu, Cable, Puzzle, Database, ShieldCheck, Activity } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { BackupPanel } from "../components/BackupPanel";
import { ModelConfigurationPanel } from "../components/ModelConfigurationPanel";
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
  const id = useId();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const length = ORBIT_SETTINGS_SECTIONS.length;
    let next: number;
    switch (event.key) {
      case "ArrowDown": case "ArrowRight": next = (index + 1) % length; break;
      case "ArrowUp": case "ArrowLeft": next = (index + length - 1) % length; break;
      case "Home": next = 0; break;
      case "End": next = length - 1; break;
      default: return;
    }
    event.preventDefault();
    setActive(ORBIT_SETTINGS_SECTIONS[next].id);
    tabs.current[next]?.focus();
  }

  const shortcut=(page:string,label:string)=>onOpenPage?<button type="button" onClick={()=>onOpenPage(page)}>{label}</button>:null;
  const panels: Record<SettingsSection, ReactNode> = {
    general: <><section aria-labelledby={id + "-appearance"}><h3 id={id + "-appearance"}>外观</h3>{active === "general" && <div className="aaos-appearance-layout sideglass-full-appearance">
      <aside className="aaos-appearance-preview" aria-label="当前外观实时预览"><strong>整个工作台 · 实时外观样板</strong>
        <div className="appearance-sample" role="img" aria-label="工作台布局样板，跟随主题和真实背景，非业务记录或可操作控件">
          <OpticalBackdropPreview/>
          <div className="appearance-sample-shell" aria-hidden="true">
            <div className="appearance-sample-brand">星环知识系统</div>
            <div className="appearance-sample-nav"><canvas className="appearance-sample-rim" aria-hidden="true"/><b>工作台</b><span>资料库</span><span>学习库</span><span>研究库</span><span>AI 库</span><span>协作</span></div>
            <div className="appearance-sample-rail"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>工作台</strong><b>今日概览</b><span>资料处理</span><span>知识笔记</span><span>学习课堂</span><span>复用记录</span></div>
            <div className="appearance-sample-hero"><strong>今天想探索什么？</strong><div className="appearance-sample-search"><canvas className="appearance-sample-rim" aria-hidden="true"/><AaosIcon name="Search" size={16}/>搜索本地知识与资料</div><span>导入资料　·　知识笔记　·　继续学习</span></div>
            <div className="appearance-sample-recent"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>最近资料</strong><span>真实记录显示位置</span></div>
            <div className="appearance-sample-plan"><canvas className="appearance-sample-rim" aria-hidden="true"/><strong>今日安排</strong><span>真实任务显示位置</span></div>
          </div>
        </div>
        <p>同时预览整体背景、顶部导航、侧轨、操作和两块任务区；此处是外观样板，不读取或模拟业务记录。编辑时与真实窗口同步。</p>
      </aside>
      <div className="appearance-preference-controls"><ThemePicker showLabel/><SurfaceAppearanceEditor/><AppearanceEditor/></div>
    </div>}<p>动效跟随系统的减少动态效果设置。</p></section><UsageGuidePanel /></>,
    models: <><p>本地和云端分别配置。云端请求须经过对应授权。</p><ModelConfigurationPanel /></>,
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
    <div className="stitch-settings-layout">
      <SecondaryRail className="tide-section-rail" title="设置" label="设置导航">
          <div className="aaos-rail-list" role="tablist" aria-label="设置分组" aria-orientation="vertical">
            {ORBIT_SETTINGS_SECTIONS.map((section,index) => <button key={section.id} type="button" role="tab" className="aaos-rail-item"
              id={id + "-tab-" + section.id} aria-controls={id + "-panel-" + section.id}
              aria-selected={active===section.id} tabIndex={active===section.id ? 0 : -1}
              ref={element => { tabs.current[index] = element; }}
              onClick={() => setActive(section.id)} onKeyDown={event => moveTab(event,index)}><section.Icon size={18} aria-hidden/><span className="aaos-rail-label">{section.label}</span></button>)}
          </div>
        </SecondaryRail>
      <div className="stitch-settings-content">
        <PageHeader sideglassStage eyebrow="设置" title={ORBIT_SETTINGS_SECTIONS.find(section => section.id === active)?.label ?? "设置"} />
        {ORBIT_SETTINGS_SECTIONS.map(section => <GlassSurface as="section" material="pane" lens={false} key={section.id}
          className={"sideglass-stage-body stitch-settings-pane stitch-settings-" + section.id + (section.id === "extensions" ? " stitch-settings-plans" : "")}
          role="tabpanel" id={id + "-panel-" + section.id} aria-labelledby={id + "-tab-" + section.id}
          hidden={active!==section.id} tabIndex={0}>
          {panels[section.id]}
        </GlassSurface>)}
      </div>
    </div>
  </section>;
}
