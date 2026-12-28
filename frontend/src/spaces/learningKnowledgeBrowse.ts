import type { KnowledgeLedgerDto, KnowledgeLedgerItemDto, SearchDto } from "../api/generated/core-contract";

export type KnowledgeFilter = "all" | "current" | "accepted" | "candidate" | "rejected" | "history";
export type KnowledgeHit = SearchDto["items"][number] & { currentness?: KnowledgeLedgerItemDto["currentness"] };

const knowledgeStatus: Record<string, string> = { accepted: "已接受", candidate: "待审核", rejected: "已拒绝",
  deprecated: "已弃用", superseded: "历史版本" };
export function describeKnowledge(row: KnowledgeHit) {
  const label = knowledgeStatus[row.status] ?? "状态待核对";
  if (row.currentness === "unavailable") return label + " · 有效状态待核对";
  if (row.currentness === "superseded") return label + " · 已被后继版本替代";
  if (row.status === "accepted") return label + (row.active && (row.currentness === undefined || row.currentness === "current") ? " · 当前有效" : " · 非当前");
  return label;
}

export const KNOWLEDGE_FILTERS: readonly { value: KnowledgeFilter; label: string }[] = [
  { value: "all", label: "全部状态" },
  { value: "current", label: "当前有效" },
  { value: "accepted", label: "已接受（含非当前）" },
  { value: "candidate", label: "待审核候选" },
  { value: "rejected", label: "已拒绝" },
  { value: "history", label: "历史／弃用" },
];

export function filterKnowledge<T extends KnowledgeHit>(rows: readonly T[], filter: KnowledgeFilter): T[] {
  return rows.filter(row => {
    switch (filter) {
      case "current": return row.status === "accepted" && row.active === true &&
        (row.currentness === undefined || row.currentness === "current");
      case "accepted": return row.status === "accepted";
      case "candidate": return row.status === "candidate";
      case "rejected": return row.status === "rejected";
      case "history": return row.status === "deprecated" || row.status === "superseded" ||
        row.currentness === "superseded";
      default: return true;
    }
  });
}

// The ledger cursor represents a fixed snapshot, not a fresh search results list.
export function mergeKnowledgeLedger(previous: KnowledgeLedgerDto | undefined, incoming: KnowledgeLedgerDto,
  cursor?: string): KnowledgeLedgerDto {
  if (incoming.schema !== "archeaxis.knowledge-ledger/v1" || !Array.isArray(incoming.items) ||
      !Number.isSafeInteger(incoming.snapshot_count) || incoming.snapshot_count < 0 ||
      (incoming.next_cursor !== null && (typeof incoming.next_cursor !== "string" || !incoming.next_cursor || !incoming.items.length)))
    throw Error("invalid knowledge ledger page");
  if (cursor && (!previous || previous.next_cursor !== cursor || incoming.next_cursor === cursor ||
      incoming.snapshot_count !== previous.snapshot_count)) throw Error("invalid knowledge ledger continuation");
  const items = cursor && previous ? [...previous.items, ...incoming.items] : incoming.items;
  if (items.some(row => !row.knowledge_id || typeof row.head !== "string" ||
      typeof row.status !== "string" || typeof row.active !== "boolean") ||
      new Set(items.map(row => row.knowledge_id)).size !== items.length || items.length > incoming.snapshot_count ||
      (incoming.next_cursor === null && items.length !== incoming.snapshot_count)) throw Error("invalid knowledge ledger identity");
  return { ...incoming, items };
}

// A bounded Core search or incomplete ledger can only establish a local no-match.
export function knowledgeBrowseOutcome(args: {
  loading: boolean; failed: boolean; ready: boolean; rowCount: number;
  sourceCount: number; bounded: boolean; filtered: boolean;
}): "loading" | "failed" | "idle" | "results" | "empty" | "no-match" | "partial-no-match" {
  if (args.failed) return "failed";
  if (args.loading) return "loading";
  if (!args.ready) return "idle";
  if (args.rowCount > 0) return "results";
  if (args.bounded) return "partial-no-match";
  return args.sourceCount === 0 ? "empty" : "no-match";
}


// A superseded request never commits into a newer search/filter/workspace view.
export function createKnowledgeReadGate() {
  let epoch = 0;
  return {
    begin: () => ++epoch,
    invalidate: () => { ++epoch; },
    current: (token: number) => token === epoch,
  };
}

export function knowledgeRetryKind(cursor: string | undefined, status: number | undefined): "page" | "restart" {
  // Cursor rejection or an inconsistent readback needs a fresh snapshot.
  return cursor && status !== undefined && status !== 400 && status !== 409 ? "page" : "restart";
}
