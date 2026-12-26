import { useCallback, useEffect, useId, useRef, useState } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { Cable, GraduationCap } from "lucide-react";
import { coreCommand } from "../api/core";
import { RESOURCE_CATALOG, type ResourceClass, type ResourceEntry, type ResourceEvidence } from "../api/generated/resource-catalog";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { AaosField } from "../design-system/AaosPrimitives";
import { AaosSelect } from "../design-system/AaosSelect";
import { Button, PageHeader, PageShell, SecondaryRail } from "../design-system/shell";
import { SURFACE_CLASS_LABEL } from "../templates/capabilityRequirements";
import { TemplateWorkspace } from "../templates/TemplateWorkspace";
import { T3LifecycleControls } from "../templates/T3LifecycleControls";
import { changeTemplate, type Definition, type TemplateAction, type TemplateState } from "../templates/templateLifecycle";
import { capabilityHealthLabel, coreFailureReason, jobKindLabel } from "../presentation/labels";
import { capabilityOperationName } from "../presentation/capabilityCenter";
import { readResourceHandshake, readCapabilityDecision, hasConfirmedCapabilitySetting, type CapabilityHandshake as Handshake } from "../api/capabilitySettings";
import { projectResourceReadSlot, workspaceSettingObservation, type ResourceReadSlot } from "../presentation/existingExtensionReadSlot";
import { ExistingResourceReadSlot, WORKSPACE_SETTING_LABEL } from "../components/ExistingExtensionReadSlot";
import "./resources.css";

export { readResourceHandshake, readCapabilityDecision } from "../api/capabilitySettings";
type Read = { state: "not_read" } | { state: "reading" } | { state: "failed"; reason: string; cause: unknown; changed?: string } | { state: "read"; rows: Handshake[] };

const evidenceStateLabel: Record<string,string> = { FORMAT_REFERENCE:"格式说明", HISTORICAL_SOURCE_NOT_CURRENT:"仅有历史记录", LOCK_PINNED:"版本已记录", SOURCE_CONTRACT:"来源要求已记录", UNVERIFIED:"尚未核实", DECLARED_NOT_REQUALIFIED:"已有声明，尚未重新核实", LOCAL_DECLARATION_WITH_OFFICIAL_READBACK:"本机声明已核对", OFFICIAL_READBACK_NOT_EXACT_SNAPSHOT:"已查到公开资料，版本仍待核对", DECLARED_INHERITED:"沿用已有声明", NOT_RUN:"尚未运行核对", INHERITED_ONLY:"仅有历史依据" };
const dispositionLabel: Record<string,string> = { CURRENT_PAGE_SELECTED:"当时选用", FROZEN_NOT_SELECTED:"当时未选用", "REJECT-CORE":"当时不适用", "REVIEW-BLOCK":"当时等待审核" };
const absorptionLabel: Record<string,string> = { ALGORITHM_DONOR:"参考处理方法", CONTRACT_ADAPTER:"通过适配器接入", DIRECT_DEPENDENCY:"作为基础组件", PYTHON_WORKER:"通过文件处理服务接入", REFERENCE_ONLY:"仅供参考", SELF_BUILD_GAP:"功能仍待实现", SIDECAR:"通过独立服务接入", UX_DONOR:"参考交互设计" };
const capabilityName = (capability: string) => capability === "text.extract" ? jobKindLabel(capability) : capabilityOperationName(capability);

const directoryStatusOptions = [
  {value:"all",label:"全部状态"},
  {value:"enabled",label:"开关已确认启用"},
  {value:"disabled",label:"开关已确认禁用"},
  {value:"responsive",label:"开关启用且连接有响应"},
  {value:"unknown",label:"登记路径状态待核"},
  {value:"unregistered",label:"未登记运行路径"},
] as const;
type DirectoryStatusFilter = typeof directoryStatusOptions[number]["value"];
const connectionResponded = (slot:ResourceReadSlot) => slot.state==="observed" && (slot.health==="healthy" || slot.health==="handshake_ready");
function matchesDirectoryStatus(slot:ResourceReadSlot,filter:DirectoryStatusFilter):boolean {
  if(filter==="all")return true;
  if(filter==="unregistered")return slot.state==="unregistered";
  if(filter==="unknown")return slot.state!=="unregistered" && (slot.state!=="observed" || slot.setting==="unknown" || !connectionResponded(slot));
  if(slot.state!=="observed")return false;
  if(filter==="disabled")return slot.setting==="confirmed-disabled";
  if(filter==="enabled")return slot.setting==="confirmed-enabled";
  return slot.setting==="confirmed-enabled" && connectionResponded(slot);
}
function directoryStatusLabel(slot:ResourceReadSlot):string {
  if(slot.state==="unregistered")return "未登记运行路径";
  if(slot.state==="reading")return "正在读取 · 当前状态待核";
  if(slot.state==="read-failed")return "读取失败 · 当前状态待核";
  if(slot.state!=="observed")return "当前状态待核";
  const setting=slot.setting==="confirmed-enabled"?"开关已确认启用":slot.setting==="confirmed-disabled"?"开关已确认禁用":"开关状态未知";
  return setting+" · "+(connectionResponded(slot)?"连接有响应":"连接状态待核");
}

function resourceTitle(entry: ResourceEntry) {
  switch (entry.stable_key) {
    case "deeptutor": return "练习与教学反馈";
    case "openmaic": return "互动课件与讲解";
    default: return entry.display_names[0] || entry.stable_key;
  }
}

function Evidence({ title, evidence }: { title: string; evidence: ResourceEvidence }) {
  return <section aria-label={title} className="resources-evidence">
    <h5>{title} · {evidenceStateLabel[evidence.state] ?? "尚未核实"}</h5>
    <span>{evidence.source_refs.length ? `${evidence.source_refs.length} 条依据` : "未登记依据"}</span>
    <RawReceiptButton visibleLabel={`查看${title}`} label={`${title}来源与原始登记`} payload={evidence}/>
  </section>;
}

export function CanonicalResourcesSpace({ parentReturn, onOpenDocument, onOpenCapability, onDirtyChange }: {
  parentReturn?:import("react").ReactNode;
  onOpenDocument?: (id: string) => void;
  onOpenCapability?: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [tab, setTab] = useState("templates");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ResourceClass | "all">("all");
  const [statusFilter,setStatusFilter]=useState<DirectoryStatusFilter>("all");
  const [selected, setSelected] = useState<ResourceEntry | null>(null);
  const [read, setRead] = useState<Read>({ state: "not_read" });
  const [message, setMessage] = useState("");
  const [changing, setChanging] = useState<string | null>(null);
  const [decisionNotice, setDecisionNotice] = useState<{ failed: false; text: string } | { failed: true; text: string; cause: unknown } | null>(null);
  const writePending = useRef(false);
  const generation = useRef(0), mounted = useRef(true), templateDirty = useRef(false);
  const owner = useId();
  const callbacks = useRef({ onDirtyChange, onOpenDocument });
  callbacks.current = { onDirtyChange, onOpenDocument };

  const onTemplateDirty = useCallback((dirty: boolean) => {
    templateDirty.current = dirty;
    callbacks.current.onDirtyChange?.(dirty);
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty } }));
  }, [owner]);
  async function refresh(changed?: string) {
    const epoch = ++generation.current;
    setRead({ state: "reading" });
    try {
      const rows = readResourceHandshake(await coreCommand("capabilities_list"));
      if (mounted.current && epoch === generation.current) {
        setRead({ state: "read", rows });
        return rows;
      }
    } catch (reason) {
      if (mounted.current && epoch === generation.current) setRead({ state: "failed", reason: coreFailureReason(reason) ?? "UNKNOWN", cause: reason, changed });
    }
  }
  async function changeEnabled(row: Handshake) {
    if (writePending.current || !hasConfirmedCapabilitySetting(row) || templateDirty.current) return;
    writePending.current = true;
    const enabled = !row.enabled;
    const epoch = ++generation.current;
    setChanging(row.capability);
    setDecisionNotice(null);
    setRead({ state: "reading" });
    let readbackRequested = false;
    try {
      readCapabilityDecision(await coreCommand("capability_set_enabled", { capability: row.capability, enabled }), row.capability, enabled);
      if (!mounted.current || epoch !== generation.current) return;
      readbackRequested = true;
      const rows = await refresh(capabilityName(row.capability));
      if (!mounted.current || !rows) return;
      const actual = rows.find(item => item.capability === row.capability);
      if (!hasConfirmedCapabilitySetting(actual) || actual.enabled !== enabled) throw new Error("decision readback unavailable");
      setDecisionNotice({ failed: false, text: `${capabilityName(row.capability)}已${enabled ? "启用" : "禁用"}，工作区设置已确认。实际运行与结果质量仍须单独验证。` });
    } catch (cause) {
      if (!mounted.current) return;
      setDecisionNotice({ failed: true, cause, text: `${capabilityName(row.capability)}的变更未获确认，可能已保存，请先核对当前设置。` });
      if (!readbackRequested) await refresh();
    } finally {
      writePending.current = false;
      if (mounted.current) setChanging(null);
    }
  }
  async function changeT3(state:TemplateState,action:TemplateAction,target=state.definition) {
    if(writePending.current||templateDirty.current)return;
    writePending.current=true;setChanging("template.T3");setDecisionNotice(null);
    try {
      const next=await changeTemplate(state,action,target);
      if(!mounted.current)return;
      setRead(old=>old.state==="read"?{state:"read",rows:old.rows.map(row=>row.capability==="template.T3"?next:row)}:old);
      setDecisionNotice({failed:false,text:`学习与实践模板变更已保存并读回：v${next.definition.version}，${next.installed?(next.enabled?"已启用":"已停用"):"已卸载"}；已有对象保留。`});
    } catch (cause) {
      if(!mounted.current)return;
      setDecisionNotice({failed:true,cause,text:"模板变更未确认或状态已变化；不自动重发，请核对当前读回。"});
      await refresh();
    } finally {writePending.current=false;if(mounted.current)setChanging(null);}
  }
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; generation.current++; onTemplateDirty(false); };
  }, [onTemplateDirty]);

  function changeTab(next: string) {
    if (templateDirty.current) { setMessage("模板有未保存修改或待确认操作；请先保存或检查结果，再切换目录。"); return; }
    setMessage(""); setTab(next);
  }
  const term = query.trim().toLocaleLowerCase();
  const projected = RESOURCE_CATALOG.entries.map(entry => ({entry,slot:projectResourceReadSlot(entry,read)}));
  const visible = projected.filter(({entry,slot}) => (category === "all" || entry.surface_class === category)
    && matchesDirectoryStatus(slot,statusFilter)
    && (!term || JSON.stringify({ names: [resourceTitle(entry), ...entry.display_names], key: entry.stable_key, mode: entry.absorption_mode, reason: entry.classification_reason, qualification: entry.qualification.reason, conflicts: entry.original_surface.conflicts }).toLocaleLowerCase().includes(term)));
  const connection = selected ? projectResourceReadSlot(selected, read) : null;
  const originalConflicts = selected?.original_surface.conflicts;
  const conflicts = Array.isArray(originalConflicts) ? originalConflicts : [];

  const directory = <section aria-label="资源目录">
    <p>历史登记 {RESOURCE_CATALOG.entries.length} 项来源 · {String(RESOURCE_CATALOG.crosswalk_metadata.conflict_count)} 条原冲突。开关与连接仅依据本轮读回；具体任务的执行与当前授权未核实。</p>
    <div className="resources-controls"><AaosField label="查找资源与原冲突" value={query} onChange={event => setQuery(event.currentTarget.value)}/>
      <div><label htmlFor={`${owner}-resource-class`}>来源类别</label><select id={`${owner}-resource-class`} value={category} onChange={event => setCategory(event.currentTarget.value as ResourceClass | "all")}><option value="all">全部来源</option>{Object.entries(SURFACE_CLASS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      <AaosSelect label="状态筛选" value={statusFilter} options={directoryStatusOptions} onValueChange={setStatusFilter}/>
    </div>
    <p>筛选结果 {visible.length} 项。浏览不会安装、升级、授权或启动组件。</p>
    <div className="stitch-resource-browser resources-directory">
      <ul className="resources-list" aria-label="来源列表">{visible.map(({entry,slot}) => <li key={entry.stable_key}><button aria-pressed={selected?.stable_key === entry.stable_key} onClick={() => setSelected(entry)}>
        <strong>{resourceTitle(entry)}</strong><span>{SURFACE_CLASS_LABEL[entry.surface_class]} · {absorptionLabel[entry.absorption_mode] ?? "待确认"}</span>
        <span className="resource-directory-observation">{directoryStatusLabel(slot)}</span>
      </button></li>)}</ul>
      <aside aria-label="资源来源详情" className="stitch-resource-details">{selected ? <>
        <h3>{resourceTitle(selected)}</h3>
        {!visible.some(({entry})=>entry.stable_key===selected.stable_key)?<p>已选来源不在当前筛选结果，仍保留其详情。</p>:null}
        <p>来源类别：{SURFACE_CLASS_LABEL[selected.surface_class]}；接入方式：{absorptionLabel[selected.absorption_mode] ?? "待确认"}</p>
        <p>登记时选择：{dispositionLabel[selected.qualification.disposition] ?? "当时尚未核实"}</p>
        <section aria-label="启用条件"><h4>登记时启用条件 · {selected.qualification.activation.state === "FROZEN" ? "当时冻结" : "仅供参考"}</h4>
          <p>历史登记不授予执行权限，实际启用条件可能已变。</p>
        </section>
        <section aria-label="原始登记冲突"><h4>原始登记冲突 · {conflicts.length}</h4>
          {conflicts.length ? <><p>来源有分歧，需逐项核对。</p></> : <p>未登记冲突，资格仍需核实。</p>}
        </section>
        {connection?<ExistingResourceReadSlot slot={connection} healthLabel={capabilityHealthLabel}/>:null}
        <details key={selected.stable_key} className="resources-technical">
          <summary>版本、许可、权限与运行依据</summary>
          <p>从下列入口在统一的系统与诊断中核对所选来源登记，浏览不会安装、运行或授权组件。</p>
          <div className="resources-diagnostic-actions">
            <RawReceiptButton visibleLabel="查看来源分类依据" label="资源分类与选择依据详细信息" category="data" payload={{stable_key:selected.stable_key,absorption_mode:selected.absorption_mode,classification_reason:selected.classification_reason,qualification:selected.qualification}}/>
            <RawReceiptButton visibleLabel="查看登记启用条件" label="资源启用条件详细信息" category="data" payload={selected.qualification.activation}/>
            {conflicts.length?<RawReceiptButton visibleLabel="查看来源冲突原记录" label="资源来源冲突详细信息" category="data" payload={conflicts}/>:null}
            <RawReceiptButton visibleLabel="查看完整来源登记" label="完整供体与历史冲突登记" payload={selected}/>
          </div>
          <Evidence title="版本证据" evidence={selected.qualification.evidence.version}/>
          <Evidence title="许可证证据" evidence={selected.qualification.evidence.license}/>
          <Evidence title="权限证据" evidence={selected.qualification.evidence.permissions}/>
          <Evidence title="运行证据" evidence={selected.qualification.evidence.runtime}/>
          <Evidence title="实测资格" evidence={selected.qualification.evidence.qualification}/>
        </details>
      </> : <p>选择来源，查看接入条件和冲突。</p>}</aside>
    </div>
    <section aria-label="工作区能力设置与连接"><h3>工作区能力设置与连接</h3>
      <Button variant="secondary" disabled={changing !== null} onClick={() => { setDecisionNotice(null); void refresh(); }}>刷新工作区能力设置</Button>
      <p>开关只影响当前工作区，不安装组件或更改模型、服务设置。禁用后，已启动的任务仍会继续。</p>
      {changing ? <p role="status">正在更新 {changing === "template.T3" ? "学习与实践模板" : capabilityName(changing)}，等待保存结果…</p> : null}
      {decisionNotice ? <>
        <p role={decisionNotice.failed ? "alert" : "status"}>{decisionNotice.text}</p>
        {decisionNotice.failed ? <RawReceiptButton visibleLabel="查看变更未确认详情" label="能力变更未确认" payload={decisionNotice.cause}/> : null}
      </> : null}
      {read.state === "reading" ? <p role="status">正在读取宿主能力…</p> : read.state === "failed" ? <p role="alert">{read.changed ? `${read.changed}的变更未获确认，可能已保存，请刷新工作区能力设置。` : "无法确认工作区能力设置与连接，请刷新工作区能力设置。"}</p> : read.state === "not_read" ? <p>本次尚未检查。</p> : <>
        {read.rows.length ? <p>已读取 {read.rows.length} 项能力状态；不代表 {RESOURCE_CATALOG.entries.length} 项来源均已接入。</p> : null}
        {read.rows.length ? <ul>{read.rows.map(row => <li key={row.capability}>{row.capability==="template.T3"?<T3LifecycleControls row={row} disabled={changing!==null||templateDirty.current} onChange={(state:TemplateState,action:TemplateAction,target?:Definition)=>void changeT3(state,action,target)}/>:<>{capabilityName(row.capability)} · {WORKSPACE_SETTING_LABEL[workspaceSettingObservation(row)]} · 连接状态 {capabilityHealthLabel(row.health)} {hasConfirmedCapabilitySetting(row) ? <Button variant="secondary" disabled={changing !== null} aria-label={`${row.enabled === false ? "启用" : "禁用"}${capabilityName(row.capability)}`} onClick={() => void changeEnabled(row)}>{row.enabled === false ? "启用" : "禁用"}</Button> : <span> · 执行设置未确认，无法变更</span>}</>}</li>)}</ul> : <p>宿主返回空能力列表，可刷新工作区能力设置。</p>}
      </>}
      <RawReceiptButton visibleLabel="查看运行详情" label="能力运行详细信息"
        failure={read.state === "failed" ? read.cause : undefined}
        payload={read.state === "failed" ? { state: read.state, reason: read.reason } : read}/>
    </section>
    <details className="resources-technical"><summary>资源目录登记与启用规则</summary>
      <RawReceiptButton visibleLabel="查看目录原始登记" label="资源来源与启用规则详情" payload={{ sources: RESOURCE_CATALOG.sources, original: RESOURCE_CATALOG.crosswalk_metadata, overlay: RESOURCE_CATALOG.qualification_metadata, freeze: RESOURCE_CATALOG.freeze_register }}/>
    </details>
  </section>;
  return <TabsPrimitive.Root orientation="vertical" value={tab} onValueChange={changeTab} activationMode="manual">
    <PageShell sideglassStage label="资源与扩展内容" rail={<SecondaryRail className="tide-section-rail">
      <TabsPrimitive.List className="aaos-rail-list" aria-label="资源与模板工作区" aria-orientation="vertical">
        <TabsPrimitive.Trigger className="aaos-tab" value="templates"><GraduationCap size={18} aria-hidden/>学科模板</TabsPrimitive.Trigger>
        <TabsPrimitive.Trigger className="aaos-tab" value="resources"><Cable size={18} aria-hidden/>接入来源与运行设置</TabsPrimitive.Trigger>
      </TabsPrimitive.List>
    </SecondaryRail>}>
      <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="设置" title="资源与扩展" actions={parentReturn} />
      <div className="stitch-resources">
        <TabsPrimitive.Content value="templates"><div className="template-launcher"><TemplateWorkspace resourceOverview onOpen={id => {
          if (callbacks.current.onOpenDocument) callbacks.current.onOpenDocument(id);
          else setMessage("当前宿主未提供文档阅读入口；已保存模板仍保留。");
        }} onOpenCapability={onOpenCapability} onDirtyChange={onTemplateDirty}/></div></TabsPrimitive.Content>
        <TabsPrimitive.Content value="resources">{directory}</TabsPrimitive.Content>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </PageShell>
  </TabsPrimitive.Root>;
}
