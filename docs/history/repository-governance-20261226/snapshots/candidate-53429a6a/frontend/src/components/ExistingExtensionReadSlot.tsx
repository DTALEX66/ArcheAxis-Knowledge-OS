import type { ResourceReadSlot, ReceiptReadSlot, WorkspaceSettingObservation } from "../presentation/existingExtensionReadSlot";
import { RawReceiptButton } from "./DiagnosticConsole";

export const WORKSPACE_SETTING_LABEL:Record<WorkspaceSettingObservation,string>={
  "confirmed-enabled":"工作区开关已确认启用",
  "confirmed-disabled":"工作区开关已确认禁用",
  "unknown":"工作区开关状态未知，暂不可变更或据此执行"
};

const observations:Record<Exclude<ResourceReadSlot["state"],"observed">,string>={
  "not-read":"本轮尚未读取运行状态。",
  "reading":"正在读取运行状态。",
  "read-failed":"读取失败，当前运行状态未知。",
  "unregistered":"未登记唯一运行路径，不能按相似名称判断。",
  "not-observed":"返回列表没有对应运行路径，连接尚未确认。",
  "ambiguous":"对应运行路径存在重复，拒绝推断连接状态。",
};

/** Reuses the resource detail area. No new action, permission grant or entry. */
export function ExistingResourceReadSlot({slot,healthLabel}:{slot:ResourceReadSlot;healthLabel:(health:string|undefined)=>string}) {
  return <section aria-label="资源连接状态">
    <h4>资源连接状态</h4>
    {slot.state==="observed"?<p>{WORKSPACE_SETTING_LABEL[slot.setting]}；连接状态{healthLabel(slot.health)}。</p>:<p>{observations[slot.state]}</p>}
    <details><summary>查看说明</summary>
      {slot.route?<RawReceiptButton label="资源连接详细信息" category="runtime" payload={{route:slot.route,state:slot.state,setting:slot.setting,health:slot.health}}/>:null}
      <p>版本、许可与权限依据见历史登记。运行状态与工作区开关不能授予具体任务的执行权限。</p>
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
