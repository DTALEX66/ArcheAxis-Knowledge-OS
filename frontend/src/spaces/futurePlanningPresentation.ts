import type { FutureSlot } from "../api/generated/future-slot-projection";
import { taskGroups } from "./capabilityTaskGroups";

// Present planned outcomes in ordinary language while keeping the exact
// original scope and identifier searchable and in the authority projection.
export const futureTitles: Record<FutureSlot["id"],string> = {
  F01:"学术文献检索与全文获取", F02:"实验方法、结果与研发版本",
  F03:"科研文献与问答工作流（Zotero / PaperQA2）", F04:"科研助手与专业研究工具",
  F05:"研究线索与来源核验", F06:"文献综述与专业依据核验",
  F07:"多步知识关系检索", F08:"大型知识图谱与增量更新",
  F09:"参数实验与可复现仿真", F10:"离线知识与网页快照",
  F11:"提炼和复用 AI 经验知识", F12:"跨项目知识变化与冲突检查",
  F13:"参数训练实验与资源管理", F14:"更多模型服务与调用条件",
  F15:"联网、外发及隐私策略", F16:"跨设备同步与协作",
  F17:"任务进度、预算与中断恢复", F18:"扩展与工具的版本及资格",
  F19:"外部成果预览与人工审阅", F20:"应用接口适配",
  F21:"命令行工具适配", F22:"软件开发工具包适配",
  F23:"MCP 工具接入与授权", F24:"复杂任务交接与协作",
  F25:"跨平台完整交换与冲突处理", F26:"扩展下载、校验与升级",
};

// Original planned scope already present once in the existing task index.
const scopeById = new Map(taskGroups.flatMap(group => group.items.filter(([,source]) => source === "未来扩展").map(([id,,scope]) => [id,scope] as const)));
export const futurePlanningScope = (id: FutureSlot["id"]): string => scopeById.get(id) ?? "规划范围未登记";
