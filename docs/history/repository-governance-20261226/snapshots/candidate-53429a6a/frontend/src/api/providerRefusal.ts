import { assertModelProviderDto, type Rejection } from "../../../packages/contracts/generated/model-provider-contract";
import { ApiError } from "./client";

const reasons = new Map<string, string>([
  ["409:NEEDS_INDEX_REBUILD", "向量模型与现有索引身份不一致。需另行核对并重建索引，本次未迁移。"],
  ["503:MODEL_CONFIGURATION_UNAVAILABLE", "模型配置尚未初始化或暂时无法读取。请先检查已保存的配置。"],
  ["503:MODEL_CAPABILITY_GATE_UNAVAILABLE", "无法读取能力开关，暂时不能预览。"],
  ["422:MODEL_RESOLVE_REQUEST_INVALID", "预览条件不符合要求，请重新选择。"],
  ["422:MODEL_CAPABILITY_MISMATCH", "模型不支持这项用途，请重新选择。"],
  ["422:MODEL_UNKNOWN", "模型已不在目录中，请重新读取。"],
  ["422:MODEL_PROVIDER_UNKNOWN", "供应商已不在目录中，请重新读取。"],
  ...["FALLBACK_CYCLE", "FALLBACK_DUPLICATE", "IMPLICIT_FALLBACK_REFUSED", "FALLBACK_CANDIDATES_REQUIRED",
    "FALLBACK_CAPABILITY_MISMATCH", "FALLBACK_UNKNOWN_MODEL", "FALLBACK_UNKNOWN_PROVIDER"]
    .map((code): [string, string] => ["422:" + code, "备用模型与当前计划不兼容，请更换或取消备用模型。"]),
]);

// Never forward the Core message, which can contain configuration details.
export function providerRefusal(status: number, body: unknown): ApiError {
  let reason: string | undefined;
  try {
    const rejection = assertModelProviderDto<Rejection>("Rejection", body);
    reason = reasons.get(status + ":" + rejection.error);
  } catch { /* Old hosts may return an unstructured refusal. */ }
  return new ApiError(status, reason ?? (status === 404 ? "当前版本未提供模型预览。" :
    status === 403 || status === 401 ? "没有读取模型计划的权限。" :
    "暂时无法读取模型计划，请检查本地服务后重试。"));
}
