import type { ResourceReadSlot, ReceiptReadSlot, WorkspaceSettingObservation } from "../presentation/existingExtensionReadSlot";
import { RawReceiptButton } from "./DiagnosticConsole";

export const WORKSPACE_SETTING_LABEL:Record<WorkspaceSettingObservation,string>={
  "confirmed-enabled":"工作区开关已确认启用",
  "confirmed-disabled":"工作区开关已确认禁用",
  "unknown":"工作区开关状态未知，暂不可变更或据此执行"
};

const observations:Record<Exclude<ResourceReadSlot["state"],"observed">,string>={
  "not-read":"尚未核对当前状态。",
  "reading":"正在核对当前状态。",
  "read-failed":"读取失败，当前状态待确认。",
  "unregistered":"没有独立操作入口；此来源可能仅用于内部组件或参考，不表示可直接使用。",
  "not-observed":"当前连接尚未确认。",
  "ambiguous":"收到不一致的连接信息，暂不能确认或变更。",
};

/** Reuses the resource detail area. No new action, permission grant or entry. */
export function ExistingResourceReadSlot({slot,healthLabel}:{slot:ResourceReadSlot;healthLabel:(health:string|undefined)=>string}) {
  return <section aria-label="资源连接状态">
    <h4>资源连接状态</h4>
    {slot.state==="observed"?<p>{WORKSPACE_SETTING_LABEL[slot.setting]}；连接状态{healthLabel(slot.health)}。</p>:<p>{observations[slot.state]}</p>}
    <details><summary>查看说明</summary>
      {slot.route?<RawReceiptButton label="资源连接详细信息" category="runtime" payload={{route:slot.route,state:slot.state,setting:slot.setting,health:slot.health}}/>:null}
      <p>版本、许可与权限历史依据可在下方查看。运行状态与工作区开关不能授予具体任务的执行权限。</p>
      <p>依赖是否齐备、当前任务是否获准、实际结果质量均尚未核实。</p>
    </details>
  </section>;
}
/** Read-only historical version facts. Never says current permissions are granted. */
export function ExistingReceiptReadSlot({slot}:{slot:ReceiptReadSlot}) {
  if(slot.state!=="historical") return <p role="alert">任务记录尚未确认。</p>;
  const v=slot.versions;
  return <details><summary>来源与版本详情</summary><dl>
    <dt>知识版本</dt><dd>{v.knowledge_version??"未绑定"}</dd><dt>模型版本</dt><dd>{v.model_version}</dd>
    <dt>方法版本</dt><dd>{v.method_version??"未记录"}</dd><dt>工具版本</dt><dd>{v.tool_version??"未记录"}</dd>
    <dt>复测关联</dt><dd>{v.retest_of?"已关联未通过的评测":"非复测"}</dd>
    <dt>当前授权</dt><dd>未读取；不得从历史记录推断</dd>
  </dl></details>;
}
