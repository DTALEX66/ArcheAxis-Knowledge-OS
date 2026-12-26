import { describe, expect, it } from "vitest";
import { createKnowledgeReadGate, filterKnowledge, knowledgeBrowseOutcome, knowledgeRetryKind, mergeKnowledgeLedger } from "../spaces/learningKnowledgeBrowse";
import type { KnowledgeLedgerDto, KnowledgeLedgerItemDto } from "../api/generated/core-contract";

const row = (knowledge_id: string, status: string, active: boolean, currentness: KnowledgeLedgerItemDto["currentness"]): KnowledgeLedgerItemDto =>
  ({ knowledge_id, status, active, currentness, head: knowledge_id, created_at: "2026-12-23T00:00:00Z" });
const a = row("a", "accepted", true, "current");
const b = row("b", "accepted", false, "not_current");
const c = row("c", "candidate", false, "not_current");
const d = row("d", "accepted", false, "superseded");
const e = row("e", "rejected", false, "not_current");
const f = row("f", "accepted", true, "unavailable");
function page(items: KnowledgeLedgerItemDto[], next_cursor: string | null, snapshot_count: number): KnowledgeLedgerDto {
  return { schema: "archeaxis.knowledge-ledger/v1", items, next_cursor, snapshot_count };
}
describe("learning knowledge browse", () => {
  it("filters current, accepted, candidate, rejected and superseded without changing identities", () => {
    const rows = [a,b,c,d,e,f];
    expect(filterKnowledge(rows,"all")).toEqual(rows);
    expect(filterKnowledge(rows,"current")).toEqual([a]);
    expect(filterKnowledge(rows,"accepted")).toEqual([a,b,d,f]);
    expect(filterKnowledge(rows,"candidate")).toEqual([c]);
    expect(filterKnowledge(rows,"rejected")).toEqual([e]);
    expect(filterKnowledge(rows,"history")).toEqual([d]);
  });
  it("keeps exact paged ledger identities and rejects stale or duplicate cursors", () => {
    const first = mergeKnowledgeLedger(undefined,page([a,b],"next",3));
    expect(mergeKnowledgeLedger(first,page([c],null,3),"next").items).toEqual([a,b,c]);
    expect(() => mergeKnowledgeLedger(first,page([c],"next",3),"next")).toThrow();
    expect(() => mergeKnowledgeLedger(first,page([a],null,3),"next")).toThrow();
    expect(() => mergeKnowledgeLedger(first,page([c],null,4),"next")).toThrow();
    expect(() => mergeKnowledgeLedger(first,page([],null,3),"next")).toThrow();
    expect(() => mergeKnowledgeLedger(first,page([c],null,3),"other")).toThrow();
  });
  it("distinguishes loading, read failure, actual empty, filtered no-match and bounded no-match", () => {
    const state = { loading:false, failed:false, ready:true, rowCount:0, sourceCount:0, bounded:false, filtered:false };
    expect(knowledgeBrowseOutcome({...state,loading:true})).toBe("loading");
    expect(knowledgeBrowseOutcome({...state,failed:true})).toBe("failed");
    expect(knowledgeBrowseOutcome({...state,ready:false})).toBe("idle");
    expect(knowledgeBrowseOutcome(state)).toBe("empty");
    expect(knowledgeBrowseOutcome({...state,filtered:true})).toBe("empty");
    expect(knowledgeBrowseOutcome({...state,sourceCount:2,filtered:true})).toBe("no-match");
    expect(knowledgeBrowseOutcome({...state,bounded:true})).toBe("partial-no-match");
    expect(knowledgeBrowseOutcome({...state,rowCount:1,sourceCount:2})).toBe("results");
  });
});

it("invalidates stale responses and restarts rejected or inconsistent snapshots instead of retrying old cursor", async () => {
  const gate = createKnowledgeReadGate();
  const first = gate.begin();
  const newer = gate.begin();
  expect(gate.current(first)).toBe(false);
  expect(gate.current(newer)).toBe(true);
  gate.invalidate();
  expect(gate.current(newer)).toBe(false);
  const final = gate.begin();
  expect(gate.current(final)).toBe(true);
  expect(knowledgeRetryKind("old",409)).toBe("restart");
  expect(knowledgeRetryKind("old",400)).toBe("restart");
  expect(knowledgeRetryKind("old",undefined)).toBe("restart");
  expect(knowledgeRetryKind("old",502)).toBe("page");
  expect(knowledgeRetryKind(undefined,502)).toBe("restart");
});
