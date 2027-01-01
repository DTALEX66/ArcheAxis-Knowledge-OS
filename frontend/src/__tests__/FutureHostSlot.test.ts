import { describe, expect, it } from "vitest";
import { FUTURE_SLOTS } from "../api/generated/future-slot-projection";
import { futureHostContract, futureHostSlotsAt, reserveFutureHostSlot, type FutureHostContext, type FutureHostAnchor } from "../presentation/futureHostSlot";

const scope={workspaceId:"test-workspace",restoreEpoch:"epoch-1"};
const digest="a".repeat(64);
const fixed:FutureHostContext={
  page:"P05",anchor:"research.publicLookup",scope,objectScope:scope,
  object:{kind:"research-topic",id:"topic-1",version:{state:"fixed",revision:"v1",sha256:digest}},
  permission:{state:"not-read"},workspaceSetting:"confirmed-enabled",observedAtMs:100,
};
const grant={
  state:"observed-scope" as const,grantId:"observed-1",scope,objectKind:"research-topic" as const,
  objectId:"topic-1",revision:"v1",sha256:digest,allowedSlots:["research.sourceProvider"] as const,expiresAtMs:200,
};
describe("static canonical future object host reservations",()=>{
 it("binds every one of 26 unique projected slots to the exact planned primary page and one existing host",()=>{
  expect(FUTURE_SLOTS).toHaveLength(26);
  expect(new Set(FUTURE_SLOTS.map(p=>p.slot)).size).toBe(26);
  const counts:Record<string,number>={};
  for(const plan of FUTURE_SLOTS){
   const contract=futureHostContract(plan.slot)!;
   expect(contract.plan).toBe(plan);
   expect(contract.binding.accepts.length).toBeGreaterThan(0);
   expect(futureHostSlotsAt(plan.landing_page,contract.binding.anchor).filter(x=>x.plan.id===plan.id)).toHaveLength(1);
   counts[plan.landing_page]=(counts[plan.landing_page]??0)+1;
  }
  expect(counts).toEqual({"P05":9,"P02":1,"P13":2,"P19":3,"GLOBAL-COLLAB":3,"P22":1,"P15":6,"P16":1});
  const anchors=new Set<FutureHostAnchor>(FUTURE_SLOTS.map(x=>futureHostContract(x.slot)!.binding.anchor));
  for(const anchor of anchors){expect(futureHostSlotsAt("P17",anchor)).toEqual([]);expect(futureHostSlotsAt("P18",anchor)).toEqual([]);}
  expect(futureHostContract("anything.else")).toBeUndefined();
 });
 it("links graph cross-entries without duplicate canonical feature slots or a new library",()=>{
  expect(futureHostContract("graph.relationInspector")?.plan.landing_page).toBe("P05");
  expect(futureHostSlotsAt("P04","research.tools")).toEqual([]);
  expect(futureHostSlotsAt("P21","research.tools")).toEqual([]);
  expect(futureHostSlotsAt("P05","research.tools").map(x=>x.plan.id)).toEqual(["F04","F05","F07","F08"]);
 });
 it("never treats current workspace switch, even a fixed object, as permission",()=>{
  const r=reserveFutureHostSlot("research.sourceProvider",fixed)!;
  expect(r.contextState).toBe("fixed-object");
  expect(r.permissionObservation).toBe("not-read");
  expect(r.workspaceSetting).toBe("confirmed-enabled");
  expect(r).toMatchObject({lifecycle:"planned-not-integrated",installed:false,enabled:false,authorized:false,uiActionAllowed:false,renderSlot:false,fallback:"existing-business-surface"});
 });
 it("distinguishes missing, wrong, version-unknown and stale object contexts, with no empty slot rendered",()=>{
  const attempts:ReadonlyArray<[FutureHostContext,string]>=[
   [{...fixed,page:"P17"},"wrong-host"],
   [{...fixed,anchor:"research.notes"},"wrong-host"],
   [{...fixed,scope:null},"scope-unknown"],
   [{...fixed,objectScope:null},"scope-unbound"],
   [{...fixed,objectScope:{...scope,restoreEpoch:"other"}},"scope-stale"],
   [{...fixed,object:null},"no-object"],
   [{...fixed,object:{...fixed.object!,kind:"resource-entry"}},"wrong-object"],
   [{...fixed,object:{...fixed.object!,version:{state:"not-read"}}},"version-unknown"],
   [{...fixed,object:{...fixed.object!,version:{state:"fixed",revision:"v1",sha256:"wrong"}}},"version-unknown"],
   [{...fixed,object:{...fixed.object!,version:{state:"fixed",revision:"v1"}}},"version-unknown"],
   [{...fixed,object:{...fixed.object!,version:{state:"stale"}}},"version-stale"],
   [{...fixed,object:{...fixed.object!,version:{state:"unavailable"}}},"version-unavailable"],
  ];
  for(const [c,state] of attempts){const r=reserveFutureHostSlot("research.sourceProvider",c)!;expect(r.contextState).toBe(state);expect(r.renderSlot).toBe(false);}
  expect(reserveFutureHostSlot("unregistered",fixed)).toBeUndefined();
 });
 it("a matching observed grant remains planned; mismatched object version, epoch, destination slot or expiry cannot authorize",()=>{
  const contexts:ReadonlyArray<[FutureHostContext,string]>=[
   [{...fixed,permission:grant},"matching-observation"],
   [{...fixed,permission:{...grant,revision:"v2"}},"different-scope"],
   [{...fixed,permission:{...grant,sha256:"b".repeat(64)}},"different-scope"],
   [{...fixed,permission:{...grant,scope:{...scope,restoreEpoch:"new-epoch"}}},"different-scope"],
   [{...fixed,permission:{...grant,allowedSlots:["research.agentTask"]}},"different-scope"],
   [{...fixed,permission:{...grant,expiresAtMs:100}},"expired"],
   [{...fixed,permission:{state:"revoked"}},"revoked"],
   [{...fixed,permission:{state:"denied"}},"denied"],
  ];
  for(const [c,state] of contexts){const r=reserveFutureHostSlot("research.sourceProvider",c)!;expect(r.permissionObservation).toBe(state);expect(r.authorized).toBe(false);expect(r.uiActionAllowed).toBe(false);expect(r.renderSlot).toBe(false);}
 });
 it("a P22 historical receipt supplies identity only, not current authorization",()=>{
  const r=reserveFutureHostSlot("job.receiptView",{...fixed,page:"P22",anchor:"ai.taskInspector",object:{kind:"task-receipt",id:"task1",version:{state:"not-read"}},permission:{state:"not-read"}})!;
  expect(r.contextState).toBe("version-unknown");expect(r.permissionObservation).toBe("not-read");expect(r.authorized).toBe(false);expect(r.fallback).toBe("existing-business-surface");
 });
});
