import { useId, useRef, useState, type KeyboardEvent } from "react";
import { BackupPanel } from "../components/BackupPanel";
import { ModelConfigurationPanel } from "../components/ModelConfigurationPanel";
import { ConfigurationPlanPanel } from "../components/ConfigurationPlanPanel";
import { UsageGuidePanel } from "../components/UsageGuide";
import { DiagnosticCenterTrigger } from "../components/DiagnosticConsole";
import "./stitch-settings.css";

const sections = [
  { id: "models", label: "模型与连接" },
  { id: "guide", label: "使用引导" },
  { id: "workspace", label: "工作区与恢复" },
  { id: "plans", label: "配置计划" },
] as const;
type SettingsSection = typeof sections[number]["id"];

// Each real consumer stays mounted once. Changing the presentation never resets
// a model draft, a restore confirmation, or a read receipt.
export function StitchSettingsSpace({ hasUnsavedDrafts = false }: { hasUnsavedDrafts?: boolean }) {
  const [active, setActive] = useState<SettingsSection>("models");
  const id = useId();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % sections.length;
    else if (event.key === "ArrowLeft") next = (index + sections.length - 1) % sections.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = sections.length - 1;
    else return;
    event.preventDefault();
    setActive(sections[next].id);
    tabs.current[next]?.focus();
  }

  return <section className="stitch-settings" aria-label="系统与可靠性" data-section="backup" tabIndex={-1}>
    <header className="stitch-settings-topic">
      <h2>设置</h2>
      <DiagnosticCenterTrigger showLabel />
    </header>
    <div className="stitch-settings-subnav">
      <div role="tablist" aria-label="设置分组">
        {sections.map((section, index) => <button
          key={section.id} type="button" role="tab"
          id={`${id}-tab-${section.id}`} aria-controls={`${id}-panel-${section.id}`}
          aria-selected={active === section.id} tabIndex={active === section.id ? 0 : -1}
          ref={element => { tabs.current[index] = element; }}
          onClick={() => setActive(section.id)} onKeyDown={event => moveTab(event, index)}
        >{section.label}</button>)}
      </div>
    </div>
    <div className="stitch-settings-content">
      <section className="stitch-settings-pane stitch-settings-models" role="tabpanel"
        id={`${id}-panel-models`} aria-labelledby={`${id}-tab-models`} hidden={active !== "models"} tabIndex={0}>
        <ModelConfigurationPanel />
      </section>
      <section className="stitch-settings-pane" role="tabpanel"
        id={`${id}-panel-guide`} aria-labelledby={`${id}-tab-guide`} hidden={active !== "guide"} tabIndex={0}>
        <UsageGuidePanel />
      </section>
      <section className="stitch-settings-pane stitch-settings-workspace" role="tabpanel"
        id={`${id}-panel-workspace`} aria-labelledby={`${id}-tab-workspace`} hidden={active !== "workspace"} tabIndex={0}>
        <BackupPanel hasUnsavedDrafts={hasUnsavedDrafts} />
      </section>
      <section className="stitch-settings-pane stitch-settings-plans" role="tabpanel"
        id={`${id}-panel-plans`} aria-labelledby={`${id}-tab-plans`} hidden={active !== "plans"} tabIndex={0}>
        <ConfigurationPlanPanel />
      </section>
    </div>
  </section>;
}
