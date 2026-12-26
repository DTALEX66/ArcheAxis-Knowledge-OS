export type CapabilityHandshake = { capability: string; enabled?: boolean; enabled_known?: boolean; health?: string; [key: string]: unknown };
export const CAPABILITY_ENABLED_BASIS = "the workspace's capability record; an absent record means enabled";
/**
 * Compatibility denial signal only. A missing flag is valid for legacy Core,
 * but false or malformed can never establish the current enabled setting.
 * This frontend does not define a new Core schema.
 */
export function capabilitySettingKnownFlag(value: unknown): boolean {
  return value === undefined || value === true;
}
export function hasConfirmedCapabilitySetting(row: CapabilityHandshake | undefined): row is CapabilityHandshake & { enabled: boolean } {
  return !!row && typeof row.enabled === "boolean" && capabilitySettingKnownFlag(row.enabled_known)
    && row.enabled_basis === CAPABILITY_ENABLED_BASIS;
}
/** Reject malformed/duplicate rows instead of accepting a partial permission list. */
export function readResourceHandshake(value: unknown): CapabilityHandshake[] {
  if (!value || typeof value !== "object" || !Array.isArray((value as { capabilities?: unknown }).capabilities)) throw new Error("invalid capability list");
  const ids = new Set<string>();
  return (value as { capabilities: unknown[] }).capabilities.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("invalid capability row");
    const item = row as Record<string, unknown>;
    if (typeof item.capability !== "string" || !item.capability || ids.has(item.capability)) throw new Error("invalid/duplicate capability identity");
    if (item.enabled !== undefined && typeof item.enabled !== "boolean") throw new Error("invalid capability permission");
    if (item.enabled_known !== undefined && typeof item.enabled_known !== "boolean") throw new Error("invalid capability permission confidence");
    if (item.health !== undefined && typeof item.health !== "string") throw new Error("invalid capability health");
    ids.add(item.capability);
    return item as CapabilityHandshake;
  });
}
export function readCapabilityDecision(value: unknown, capability: string, enabled: boolean): CapabilityHandshake {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid capability decision");
  const [decision] = readResourceHandshake({ capabilities: [(value as { capability?: unknown }).capability] });
  if (decision.capability !== capability || !hasConfirmedCapabilitySetting(decision) || decision.enabled !== enabled) throw new Error("unconfirmed capability decision");
  return decision;
}
export function readCapabilityPermission(value: unknown, capability: string): boolean {
  const row = readResourceHandshake(value).find(item => item.capability === capability);
  if (!hasConfirmedCapabilitySetting(row)) throw new Error("capability permission readback unavailable");
  return row.enabled;
}
