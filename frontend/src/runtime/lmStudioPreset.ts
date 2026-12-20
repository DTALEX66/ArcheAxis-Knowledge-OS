import type { ModelConfiguration, ModelLane, ModelProfile, ModelPurpose } from "../api/generated/model-configuration-contract";

// Inventory is a list of choices. It does not encode priority or capability.
export type LocalChoices = Record<ModelLane, string>;
export const LM_STUDIO_DEFAULT_MAX_TOKENS = 4096;
const purposes: ModelPurpose[] = ["answer", "retest", "material", "companion"];
const lanes: ModelLane[] = ["fast", "deep"];

export function missingLocalLanes(configuration: ModelConfiguration): ModelLane[] {
  return lanes.filter(lane => purposes.some(purpose =>
    !configuration.bindings.some(binding => binding.purpose === purpose && binding.lane === lane)));
}

/** Only explicitly selected identities can fill a gap. Never rewrite existing choices. */
export function addLmStudioPreset(configuration: ModelConfiguration, inventory: readonly string[], choices: LocalChoices): ModelConfiguration {
  return fillLmStudioBindings(configuration, inventory, choices, { fast: "lmstudio-fast", deep: "lmstudio-deep" });
}

export function addLmStudioQuickConnection(configuration: ModelConfiguration, inventory: readonly string[], choices: LocalChoices): ModelConfiguration {
  return fillLmStudioBindings(configuration, inventory, choices,
    { fast: "lmstudio", deep: choices.deep === choices.fast ? "lmstudio" : "lmstudio-deep" });
}

function fillLmStudioBindings(configuration: ModelConfiguration, inventory: readonly string[], models: Record<ModelLane, string>, preferredIds: Record<ModelLane, string>): ModelConfiguration {
  if (Object.keys(configuration.profiles).length > 32) throw Error("配置已超过 32 个模型上限，请先整理现有配置。");
  const profiles = { ...configuration.profiles };
  const bindings = [...configuration.bindings];
  for (const lane of lanes) {
    const missing = purposes.filter(purpose => !bindings.some(binding => binding.purpose === purpose && binding.lane === lane));
    if (!missing.length) continue;
    if (!models[lane]?.trim()) throw Error("请先为缺少的用途选择模型。");
    if (!inventory.includes(models[lane])) throw Error(`本地服务尚未提供 ${models[lane]}，请先加载相应模型。`);
    const profile: ModelProfile = {
      endpoint: "http://127.0.0.1:1234/v1", protocol: "openai", model: models[lane],
      credential_ref: null, max_tokens: LM_STUDIO_DEFAULT_MAX_TOKENS, timeout_s: 120,
    };
    let id = preferredIds[lane];
    for (let suffix = 2; profiles[id] && !Object.entries(profile).every(([key, value]) => profiles[id][key as keyof ModelProfile] === value); suffix++) id = `${preferredIds[lane]}-${suffix}`;
    if (!profiles[id] && Object.keys(profiles).length >= 32) throw Error("配置已达到 32 个模型上限，请先整理现有配置。");
    profiles[id] ??= profile;
    bindings.push(...missing.map(purpose => ({ purpose, lane, profile_id: id })));
  }
  return { ...configuration, profiles, bindings };
}
