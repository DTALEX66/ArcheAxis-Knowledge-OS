import { coreCommand } from "../api/core";
import type { ModelConfiguration, ModelLane, ModelPurpose, ResolvedModel } from "../api/generated/model-configuration-contract";

export class ModelBindingRequiredError extends Error {
  constructor(message = "DEEP 尚未配置，请先在设置保存本地模型与用途绑定。") { super(message); }
}

/** Resolve once before preview/admission. Replays must use the frozen result. */
export async function resolveProductModel(purpose: ModelPurpose, lane: ModelLane): Promise<ResolvedModel | null> {
  const configuration = await coreCommand<ModelConfiguration>("model_configuration_get");
  if (configuration.routing?.rules.some(rule=>rule.purpose===purpose&&rule.lane===lane&&rule.assignment==="disabled")) {
    throw new ModelBindingRequiredError("当前用途已禁用。可在设置 → 模型与连接中更改，不会自动切换模型。");
  }
  if (configuration.routing?.rules.some(rule=>rule.purpose===purpose&&rule.lane===lane&&rule.assignment==="manual_empty")) {
    throw new ModelBindingRequiredError("当前用途已留空。请在设置 → 模型与连接中选择模型，不会自动切换模型。");
  }
  if (configuration.revision === 0) {
    if (purpose === "research") throw new ModelBindingRequiredError("科研模型未配置，请在设置 → 模型与连接中绑定科研模型或兼容主模型。");
    if (lane === "deep") throw new ModelBindingRequiredError();
    return null;
  }
  const resolved = await coreCommand<ResolvedModel>("model_configuration_resolve", {body:{purpose,lane}});
  if (resolved.purpose !== purpose || resolved.lane !== lane || resolved.configuration_revision !== configuration.revision
      || typeof configuration.workspace_id !== "string" || resolved.workspace_id !== configuration.workspace_id
      || typeof configuration.restore_epoch !== "string" || resolved.restore_epoch !== configuration.restore_epoch) {
    throw Error("MODEL_CONFIGURATION_IDENTITY_CHANGED");
  }
  return resolved;
}

/** Transport protocol is not an authorization or proof of inference location. */
export function configuredDestination(model: ResolvedModel | null | undefined): "local"|"self_hosted"|"cloud" {
 return model?.provider?.destination??(model?.profile.protocol==="openai-buffered"?"cloud":"local");
}
export function materialNeedsAsync(model: ResolvedModel | null | undefined): boolean {
 return !!model&&(!!model.options||configuredDestination(model)!=="local");
}
export function materialConsented(model:ResolvedModel|null|undefined, upload:boolean|undefined, cost:boolean|undefined):boolean {
 const destination=configuredDestination(model);
 return destination==="local"||!!upload&&(destination!=="cloud"||!!cost);
}
