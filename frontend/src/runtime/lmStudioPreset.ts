import {candidateForPurpose,ruleFor} from "./modelPurposeCategories";
import type { ModelConfiguration, ModelLane, ModelProfile, ModelPurpose } from "../api/generated/model-configuration-contract";

// Inventory is a list of choices. It does not encode priority or capability.
export type LocalChoices = Record<ModelLane, string>;
export const LM_STUDIO_DEFAULT_MAX_TOKENS = 4096;
export type LocalService = { endpoint: string; protocol: "openai" | "ollama"; label: string; prefix: string };
export type LocalOption = { service: LocalService; model: string; key: string };
export const lmStudio: LocalService = {
  endpoint: "http://127.0.0.1:1234/v1", protocol: "openai", label: "LM Studio", prefix: "lmstudio",
};
const ollama: LocalService = {
  endpoint: "http://127.0.0.1:11434", protocol: "ollama", label: "Ollama", prefix: "ollama",
};

/** Match the directory reader's base without rewriting an existing worker route. */
export function localDirectoryBase(endpoint: string, protocol: ModelProfile["protocol"]): string | null {
  if (protocol !== "openai" && protocol !== "ollama") return null;
  const match = /^http:\/\/(127\.0\.0\.1|\[::1\]):([0-9]+)(\/v1)?\/?$/.exec(endpoint);
  if (!match || +match[2] < 1 || +match[2] > 65535) return null;
  return `http://${match[1]}:${+match[2]}` + (protocol === "openai" ? "/v1" : match[3] ?? "");
}

/** Only saved, credential-free local routes can extend the two explicit defaults. */
export function localServices(profiles: ModelConfiguration["profiles"]): LocalService[] {
  const services = [lmStudio, ollama];
  for (const { endpoint, protocol, credential_ref } of Object.values(profiles)) {
    if ((protocol !== "openai" && protocol !== "ollama") || credential_ref != null) continue;
    const base = localDirectoryBase(endpoint, protocol);
    if (!base) continue;
    if (!services.some(item => item.endpoint === base && item.protocol === protocol)) {
      services.push({ endpoint: base, protocol, label: protocol === "openai" ? "OpenAI 兼容" : "Ollama", prefix: protocol });
    }
  }
  return services;
}

export function localOption(service: LocalService, model: string): LocalOption {
  return { service, model, key: JSON.stringify([service.protocol, service.endpoint, model]) };
}
const purposes: ModelPurpose[] = ["answer", "retest", "material", "companion"];
const lanes: ModelLane[] = ["fast", "deep"];

export function missingLocalLanes(configuration: ModelConfiguration): ModelLane[] {
  return lanes.filter(lane => purposes.some(purpose =>
    !ruleFor(configuration,purpose,lane) && !configuration.bindings.some(binding => binding.purpose === purpose && binding.lane === lane)));
}

/** Only explicitly selected identities can fill a gap. Never rewrite existing choices. */
export function addLocalProfile(profiles: ModelConfiguration["profiles"], option: LocalOption, suffix = "", canShare?: (id: string) => boolean) {
  const { model, service: { endpoint, protocol, prefix } } = option;
  const profile: ModelProfile = {
    endpoint, protocol, model, credential_ref: null, max_tokens: LM_STUDIO_DEFAULT_MAX_TOKENS, timeout_s: 120,
  };
  // Share only an identical route and budget. Same-name models on another
  // endpoint, or a custom timeout/token allowance, are distinct choices.
  const same = Object.keys(profiles).find(id => (!canShare || canShare(id)) &&
    Object.entries(profile).every(([key, value]) => profiles[id][key as keyof ModelProfile] === value));
  if (same !== undefined) return same;
  const preferred = prefix + suffix;
  let id = preferred;
  for (let i = 2; Object.hasOwn(profiles, id); i++) {
    id = `${preferred}-${i}`;
  }
  if (Object.keys(profiles).length >= 32) throw Error("配置已达到 32 个模型上限，请先整理现有配置。");
  profiles[id] = profile;
  return id;
}

export class IncompatibleLocalModel extends Error {}

export function fillLocalBindings(configuration: ModelConfiguration, inventory: readonly LocalOption[], models: LocalChoices, draftOnly: boolean): ModelConfiguration {
  if (Object.keys(configuration.profiles).length > 32) throw Error("配置已超过 32 个模型上限，请先整理现有配置。");
  const profiles = { ...configuration.profiles };
  const bindings = [...configuration.bindings];
  for (const lane of lanes) {
    const missing = purposes.filter(purpose => !ruleFor(configuration,purpose,lane) && !bindings.some(binding => binding.purpose === purpose && binding.lane === lane));
    if (!missing.length) continue;
    if (!models[lane]?.trim()) throw Error("请先为缺少的用途选择模型。");
    const option = inventory.find(item => item.key === models[lane]);
    if (!option) throw Error("所选模型已不在目录中，请先加载相应模型并重新查找。");
    const suffix = draftOnly ? "-" + lane : lane === "deep" && models.deep !== models.fast ? "-deep" : "";
    // A directory name cannot override an existing non-text capability declaration.
    // Only share a profile that can actually take every requested binding.
    const current = { ...configuration, profiles };
    const canShare = (id: string) => missing.every(purpose => candidateForPurpose(current, id, purpose));
    const matching = Object.keys(profiles).filter(id => {
      const p = profiles[id];
      return p.model === option.model && p.protocol === option.service.protocol &&
        p.endpoint === option.service.endpoint && p.credential_ref === null;
    });
    if (matching.length && !matching.some(canShare)) {
      throw new IncompatibleLocalModel("所选模型的已有配置不支持这些对话用途。请选择兼容模型或单独核对能力。");
    }
    const id = addLocalProfile(profiles, option, suffix, canShare);
    bindings.push(...missing.map(purpose => ({ purpose, lane, profile_id: id })));
  }
  return { ...configuration, profiles, bindings };
}

// Preserve the original single-service helpers for callers with an LM Studio name list.
function lmOptions(inventory: readonly string[]) {
  return inventory.map(model => ({ service: lmStudio, model, key: model }));
}
export function addLmStudioPreset(configuration: ModelConfiguration, inventory: readonly string[], choices: LocalChoices) {
  return fillLocalBindings(configuration, lmOptions(inventory), choices, true);
}
export function addLmStudioQuickConnection(configuration: ModelConfiguration, inventory: readonly string[], choices: LocalChoices) {
  return fillLocalBindings(configuration, lmOptions(inventory), choices, false);
}
