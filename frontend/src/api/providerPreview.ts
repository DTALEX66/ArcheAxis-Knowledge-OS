import {
  assertModelProviderDto, type Registry, type ResolveRequest, type ResolvedRoute,
} from "../../../packages/contracts/generated/model-provider-contract";
import { coreCommand } from "./core";
import { ApiError } from "./client";

export type { Registry, ResolveRequest, ResolvedRoute };
export const providerFailure = (error: unknown) => error instanceof ApiError ? error.message :
  "目录与预览结果不一致，请重新读取。";

export async function readProviders(): Promise<Registry> {
  const registry = assertModelProviderDto<Registry>("Registry", await coreCommand("model_providers_list", {}));
  const { providers, models, purposes } = registry;
  if (new Set(providers.map(p => p.id)).size !== providers.length ||
      new Set(models.map(m => m.id)).size !== models.length ||
      new Set(purposes.map(p => p.purpose)).size !== purposes.length ||
      models.some(m => !providers.some(p => p.id === m.provider_id) || m.id !== m.provider_id + "/" + m.model_id) ||
      !purposes.length || purposes.some(p => !Object.values(p.routes).every(id =>
        models.some(m => m.id === id && m.capabilities.includes(p.capability))))) {
    throw new ApiError(502, "模型目录不完整，暂时无法预览。", "incompatible");
  }
  return registry;
}

export async function previewProvider(registry: Registry, request: ResolveRequest) {
  const body = assertModelProviderDto<ResolveRequest>("ResolveRequest", request);
  const plan = assertModelProviderDto<ResolvedRoute>("ResolvedRoute",
    await coreCommand("model_provider_resolve", {body}));
  const route = registry.purposes.find(p => p.purpose === body.purpose);
  const model = registry.models.find(m => m.id === (body.model ?? route?.routes[body.lane]));
  const provider = registry.providers.find(p => p.id === model?.provider_id);
  const candidates = body.fallback ?? [];
  if (!route || !model || !provider || plan.purpose !== body.purpose || plan.lane !== body.lane ||
      plan.required_capability !== route.capability || plan.model.id !== model.id ||
      plan.model.model_id !== model.model_id || plan.model.provider_id !== model.provider_id ||
      plan.provider.id !== provider.id || plan.execution.state !== provider.execution ||
      plan.readiness.execution !== provider.execution || plan.readiness.sdk_pin_required !== !!plan.sdk ||
      plan.fallback.mode !== (body.fallback_mode ?? "none") || plan.fallback.attempted.length ||
      plan.fallback.candidates.length !== candidates.length || plan.fallback.candidates.some((c, i) =>
        c.model_id !== candidates[i] || c.capability !== route.capability ||
        !registry.models.some(m => m.id === c.model_id && m.provider_id === c.provider_id)) ||
      (plan.embedding_identity !== null) !== (route.purpose === "embedding")) {
    throw new ApiError(502, "预览结果与所选模型或用途不一致，请重新读取。", "incompatible");
  }
  return plan;
}
