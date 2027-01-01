// Read-only desktop command. The native location window returns no path to the WebView.
export interface WorkspaceUsage {
  schema: "archeaxis.workspace-storage/v1";
  database_bytes: number;
  wal_bytes: number;
  shm_bytes: number;
  original_files: number;
  original_bytes: number;
}

const fields = ["database_bytes", "wal_bytes", "shm_bytes", "original_files", "original_bytes"] as const;

export function measuredBytes(value: WorkspaceUsage): number {
  return value.database_bytes + value.wal_bytes + value.shm_bytes + value.original_bytes;
}

function isSummary(value: unknown): value is WorkspaceUsage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (item.schema !== "archeaxis.workspace-storage/v1" || Object.keys(item).length !== fields.length + 1
      || !fields.every(key => Object.prototype.hasOwnProperty.call(item, key)
        && typeof item[key] === "number" && Number.isSafeInteger(item[key]) && item[key] >= 0)) return false;
  const usage = value as WorkspaceUsage;
  return usage.database_bytes > 0 && usage.original_files <= 20_000
    && (usage.original_files > 0 || usage.original_bytes === 0)
    && Number.isSafeInteger(measuredBytes(usage));
}

export function hasNativeStorage(): boolean {
  return typeof window.__TAURI__?.core?.invoke === "function";
}

export async function readWorkspaceUsage(): Promise<WorkspaceUsage> {
  const result = await window.__TAURI__?.core?.invoke("workspace_storage", { view: "summary" });
  if (!isSummary(result)) throw new Error("WORKSPACE_STORAGE_UNAVAILABLE");
  return result;
}

export async function showWorkspaceLocation(): Promise<void> {
  const result = await window.__TAURI__?.core?.invoke("workspace_storage", { view: "location" });
  if (result !== null) throw new Error("WORKSPACE_STORAGE_UNAVAILABLE");
}
