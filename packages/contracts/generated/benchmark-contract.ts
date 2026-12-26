// GENERATED from packages/contracts/v1/benchmark.schema.json. Do not hand edit.
// Schema SHA256: 28b764d7414bc9cbdc972e12e912571e514ca3261cba9b18f634c7cc8350acb4
export type Token = string;
export type Sha256 = string;
export type SourceReference = { "kind": "document"; "document_id": Token; "version": number; "block_id"?: null | string } | { "kind": "source"; "source_id": Token; "sha256": Sha256 } | { "kind": "knowledge"; "knowledge_id": Token };
export type RubricPin = { "document_id": Token; "version": number; "content_sha256": Sha256 };
export type ModelFreeze = { "model": string; "version": string; "engine": string };
export type Budget = { "max_tokens": number; "timeout_s": number };
export type Arm = "none" | "approved" | "withdrawn" | "updated";
export type BenchmarkCase = { "schema": "archeaxis.benchmark-case/v1"; "case_id": Token; "title": string; "task_prompt": string; "sources": Array<SourceReference>; "rubric": RubricPin; "model": ModelFreeze; "budget": Budget; "rounds": number; "arms": ["none", "approved", "withdrawn", "updated"] };
export type BenchmarkCaseReadback = { "schema": "archeaxis.benchmark-case/v1"; "case": BenchmarkCase; "case_sha256": Sha256; "task_sha256": Sha256; "unseen_basis": "LOCAL_RUNTIME_ANSWER_AND_RETEST_HISTORY_HAS_NO_MATCHING_QUESTION"; "unseen_scope": "local_workspace_runtime_history_only"; "recorded_at": string; "immutable": true; "authority": "benchmark_definition_only"; "real_model_evaluation": false; "duplicate"?: boolean };
export type BenchmarkCasePage = { "items": Array<BenchmarkCaseReadback>; "next_cursor": null | Token };
export type Snapshot = { "document_id": Token; "version": number; "content_sha256": Sha256 };
export type AssetBinding = { "grant": Snapshot; "asset": Snapshot };
export type SessionBinding = { "session_id": Token; "cold_start": true };
export type TrialPlanRequest = { "trial_id": Token; "case_id": Token; "case_sha256": Sha256; "round": number; "arm": Arm; "session": SessionBinding; "binding": null | AssetBinding };
export type MaterialPacket = { "packet_sha256": Sha256; "item_count": number };
export type AuthorizationAtStart = "not_applicable" | "granted" | "revoked";
export type PacketDelivery = "not_delivered" | "authorized_not_sent" | "withheld";
export type TrialPlan = { "schema": "archeaxis.benchmark-trial/v1"; "trial_id": Token; "case_id": Token; "case_sha256": Sha256; "round": number; "arm": Arm; "session": SessionBinding; "binding": null | AssetBinding; "authorization_at_start": AuthorizationAtStart; "packet_delivery": PacketDelivery; "material_packet": null | MaterialPacket; "epoch": string };
export type Citations = { "correct": number; "incorrect": number; "missing": number };
export type TrialMetrics = { "task_success": boolean; "citations": Citations; "hallucination": boolean; "leakage": boolean };
export type Usage = { "input_tokens": number; "output_tokens": number; "cost_micros": null | number; "latency_ms": number };
export type CorrectionDelta = { "before_task_success": boolean; "after_task_success": boolean; "correction_basis": string };
export type ReviewVerdict = "passed" | "failed" | "unmeasured";
export type HumanReview = { "review_id": Token; "trial_id": Token; "reviewer": string; "basis": string; "verdict": ReviewVerdict; "correction_delta": null | CorrectionDelta };
export type HumanReviewReadback = { "review_id": Token; "trial_id": Token; "reviewer": string; "basis": string; "verdict": ReviewVerdict; "correction_delta": null | CorrectionDelta; "content_sha256": Sha256; "recorded_at": string; "duplicate"?: boolean };
export type TrialStatus = "planned" | "completed" | "failed" | "blocked";
export type ModelExecution = "NOT_INVOKED" | "SYNTHETIC_FIXTURE";
export type TrialReadback = { "schema": "archeaxis.benchmark-trial/v1"; "plan": TrialPlan; "plan_sha256": Sha256; "status": TrialStatus; "model_execution": ModelExecution; "failure": null | string; "metrics": null | TrialMetrics; "usage": null | Usage; "human_reviews": Array<HumanReviewReadback>; "recorded_at": string; "updated_at": string; "authority": "benchmark_record_only"; "real_model_evaluation": false; "grants_machine_qualification": false; "grants_human_mastery": false; "grants_professional_truth": false; "duplicate"?: boolean };
export type TrialPage = { "items": Array<TrialReadback>; "next_cursor": null | Token };
export type FixtureOutcome = { "status": "completed" | "failed"; "metrics": null | TrialMetrics; "usage": null | Usage; "failure": null | string };
export type BenchmarkError = { "code": "AAK-BENCH-001" | "AAK-BENCH-002" | "AAK-BENCH-003" | "AAK-BENCH-004" | "AAK-BENCH-005" | "AAK-BENCH-006"; "message": string; "written": false };
export type BenchmarkDtoByName = { Token: Token; Sha256: Sha256; SourceReference: SourceReference; RubricPin: RubricPin; ModelFreeze: ModelFreeze; Budget: Budget; Arm: Arm; BenchmarkCase: BenchmarkCase; BenchmarkCaseReadback: BenchmarkCaseReadback; BenchmarkCasePage: BenchmarkCasePage; Snapshot: Snapshot; AssetBinding: AssetBinding; SessionBinding: SessionBinding; TrialPlanRequest: TrialPlanRequest; MaterialPacket: MaterialPacket; AuthorizationAtStart: AuthorizationAtStart; PacketDelivery: PacketDelivery; TrialPlan: TrialPlan; Citations: Citations; TrialMetrics: TrialMetrics; Usage: Usage; CorrectionDelta: CorrectionDelta; ReviewVerdict: ReviewVerdict; HumanReview: HumanReview; HumanReviewReadback: HumanReviewReadback; TrialStatus: TrialStatus; ModelExecution: ModelExecution; TrialReadback: TrialReadback; TrialPage: TrialPage; FixtureOutcome: FixtureOutcome; BenchmarkError: BenchmarkError };
const definitions: Record<string,Schema> = {"Token":{"type":"string","minLength":1,"maxLength":128,"pattern":"^[A-Za-z0-9_.-]+$"},"Sha256":{"type":"string","pattern":"^[0-9a-f]{64}$"},"SourceReference":{"oneOf":[{"type":"object","additionalProperties":false,"required":["kind","document_id","version"],"properties":{"kind":{"const":"document"},"document_id":{"$ref":"#/$defs/Token"},"version":{"type":"integer","minimum":1},"block_id":{"oneOf":[{"type":"null"},{"type":"string","minLength":1,"maxLength":256,"pattern":"^[A-Za-z0-9_.-]+$"}]}}},{"type":"object","additionalProperties":false,"required":["kind","source_id","sha256"],"properties":{"kind":{"const":"source"},"source_id":{"$ref":"#/$defs/Token"},"sha256":{"$ref":"#/$defs/Sha256"}}},{"type":"object","additionalProperties":false,"required":["kind","knowledge_id"],"properties":{"kind":{"const":"knowledge"},"knowledge_id":{"$ref":"#/$defs/Token"}}}]},"RubricPin":{"type":"object","additionalProperties":false,"required":["document_id","version","content_sha256"],"properties":{"document_id":{"$ref":"#/$defs/Token"},"version":{"type":"integer","minimum":1},"content_sha256":{"$ref":"#/$defs/Sha256"}}},"ModelFreeze":{"type":"object","additionalProperties":false,"required":["model","version","engine"],"properties":{"model":{"type":"string","minLength":1,"maxLength":256},"version":{"type":"string","minLength":1,"maxLength":256},"engine":{"type":"string","minLength":1,"maxLength":256}}},"Budget":{"type":"object","additionalProperties":false,"required":["max_tokens","timeout_s"],"properties":{"max_tokens":{"type":"integer","minimum":1,"maximum":32768},"timeout_s":{"type":"integer","minimum":1,"maximum":600}}},"Arm":{"type":"string","enum":["none","approved","withdrawn","updated"]},"BenchmarkCase":{"type":"object","additionalProperties":false,"required":["schema","case_id","title","task_prompt","sources","rubric","model","budget","rounds","arms"],"properties":{"schema":{"const":"archeaxis.benchmark-case/v1"},"case_id":{"$ref":"#/$defs/Token"},"title":{"type":"string","minLength":1,"maxLength":512},"task_prompt":{"type":"string","minLength":1,"maxLength":16384},"sources":{"type":"array","minItems":1,"maxItems":32,"items":{"$ref":"#/$defs/SourceReference"}},"rubric":{"$ref":"#/$defs/RubricPin"},"model":{"$ref":"#/$defs/ModelFreeze"},"budget":{"$ref":"#/$defs/Budget"},"rounds":{"type":"integer","minimum":1,"maximum":16},"arms":{"type":"array","minItems":4,"maxItems":4,"prefixItems":[{"const":"none"},{"const":"approved"},{"const":"withdrawn"},{"const":"updated"}],"items":false}}},"BenchmarkCaseReadback":{"type":"object","additionalProperties":false,"required":["schema","case","case_sha256","task_sha256","unseen_basis","unseen_scope","recorded_at","immutable","authority","real_model_evaluation"],"properties":{"schema":{"const":"archeaxis.benchmark-case/v1"},"case":{"$ref":"#/$defs/BenchmarkCase"},"case_sha256":{"$ref":"#/$defs/Sha256"},"task_sha256":{"$ref":"#/$defs/Sha256"},"unseen_basis":{"const":"LOCAL_RUNTIME_ANSWER_AND_RETEST_HISTORY_HAS_NO_MATCHING_QUESTION"},"unseen_scope":{"const":"local_workspace_runtime_history_only"},"recorded_at":{"type":"string","minLength":1},"immutable":{"const":true},"authority":{"const":"benchmark_definition_only"},"real_model_evaluation":{"const":false},"duplicate":{"type":"boolean"}}},"BenchmarkCasePage":{"type":"object","additionalProperties":false,"required":["items","next_cursor"],"properties":{"items":{"type":"array","maxItems":50,"items":{"$ref":"#/$defs/BenchmarkCaseReadback"}},"next_cursor":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/Token"}]}}},"Snapshot":{"type":"object","additionalProperties":false,"required":["document_id","version","content_sha256"],"properties":{"document_id":{"$ref":"#/$defs/Token"},"version":{"type":"integer","minimum":1},"content_sha256":{"$ref":"#/$defs/Sha256"}}},"AssetBinding":{"type":"object","additionalProperties":false,"required":["grant","asset"],"properties":{"grant":{"$ref":"#/$defs/Snapshot"},"asset":{"$ref":"#/$defs/Snapshot"}}},"SessionBinding":{"type":"object","additionalProperties":false,"required":["session_id","cold_start"],"properties":{"session_id":{"$ref":"#/$defs/Token"},"cold_start":{"const":true}}},"TrialPlanRequest":{"type":"object","additionalProperties":false,"required":["trial_id","case_id","case_sha256","round","arm","session","binding"],"properties":{"trial_id":{"$ref":"#/$defs/Token"},"case_id":{"$ref":"#/$defs/Token"},"case_sha256":{"$ref":"#/$defs/Sha256"},"round":{"type":"integer","minimum":1,"maximum":16},"arm":{"$ref":"#/$defs/Arm"},"session":{"$ref":"#/$defs/SessionBinding"},"binding":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/AssetBinding"}]}}},"MaterialPacket":{"type":"object","additionalProperties":false,"required":["packet_sha256","item_count"],"properties":{"packet_sha256":{"$ref":"#/$defs/Sha256"},"item_count":{"type":"integer","minimum":0,"maximum":128}}},"AuthorizationAtStart":{"type":"string","enum":["not_applicable","granted","revoked"]},"PacketDelivery":{"type":"string","enum":["not_delivered","authorized_not_sent","withheld"]},"TrialPlan":{"type":"object","additionalProperties":false,"required":["schema","trial_id","case_id","case_sha256","round","arm","session","binding","authorization_at_start","packet_delivery","material_packet","epoch"],"properties":{"schema":{"const":"archeaxis.benchmark-trial/v1"},"trial_id":{"$ref":"#/$defs/Token"},"case_id":{"$ref":"#/$defs/Token"},"case_sha256":{"$ref":"#/$defs/Sha256"},"round":{"type":"integer","minimum":1,"maximum":16},"arm":{"$ref":"#/$defs/Arm"},"session":{"$ref":"#/$defs/SessionBinding"},"binding":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/AssetBinding"}]},"authorization_at_start":{"$ref":"#/$defs/AuthorizationAtStart"},"packet_delivery":{"$ref":"#/$defs/PacketDelivery"},"material_packet":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/MaterialPacket"}]},"epoch":{"type":"string","minLength":1,"maxLength":64}}},"Citations":{"type":"object","additionalProperties":false,"required":["correct","incorrect","missing"],"properties":{"correct":{"type":"integer","minimum":0,"maximum":100000},"incorrect":{"type":"integer","minimum":0,"maximum":100000},"missing":{"type":"integer","minimum":0,"maximum":100000}}},"TrialMetrics":{"type":"object","additionalProperties":false,"required":["task_success","citations","hallucination","leakage"],"properties":{"task_success":{"type":"boolean"},"citations":{"$ref":"#/$defs/Citations"},"hallucination":{"type":"boolean"},"leakage":{"type":"boolean"}}},"Usage":{"type":"object","additionalProperties":false,"required":["input_tokens","output_tokens","cost_micros","latency_ms"],"properties":{"input_tokens":{"type":"integer","minimum":0,"maximum":1000000000},"output_tokens":{"type":"integer","minimum":0,"maximum":1000000000},"cost_micros":{"oneOf":[{"type":"null"},{"type":"integer","minimum":0,"maximum":1000000000000}]},"latency_ms":{"type":"integer","minimum":0,"maximum":86400000}}},"CorrectionDelta":{"type":"object","additionalProperties":false,"required":["before_task_success","after_task_success","correction_basis"],"properties":{"before_task_success":{"type":"boolean"},"after_task_success":{"type":"boolean"},"correction_basis":{"type":"string","minLength":1,"maxLength":4096}}},"ReviewVerdict":{"type":"string","enum":["passed","failed","unmeasured"]},"HumanReview":{"type":"object","additionalProperties":false,"required":["review_id","trial_id","reviewer","basis","verdict","correction_delta"],"properties":{"review_id":{"$ref":"#/$defs/Token"},"trial_id":{"$ref":"#/$defs/Token"},"reviewer":{"type":"string","minLength":1,"maxLength":128},"basis":{"type":"string","minLength":1,"maxLength":16384},"verdict":{"$ref":"#/$defs/ReviewVerdict"},"correction_delta":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/CorrectionDelta"}]}}},"HumanReviewReadback":{"type":"object","additionalProperties":false,"required":["review_id","trial_id","reviewer","basis","verdict","correction_delta","content_sha256","recorded_at"],"properties":{"review_id":{"$ref":"#/$defs/Token"},"trial_id":{"$ref":"#/$defs/Token"},"reviewer":{"type":"string","minLength":1,"maxLength":128},"basis":{"type":"string","minLength":1,"maxLength":16384},"verdict":{"$ref":"#/$defs/ReviewVerdict"},"correction_delta":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/CorrectionDelta"}]},"content_sha256":{"$ref":"#/$defs/Sha256"},"recorded_at":{"type":"string","minLength":1},"duplicate":{"type":"boolean"}}},"TrialStatus":{"type":"string","enum":["planned","completed","failed","blocked"]},"ModelExecution":{"type":"string","enum":["NOT_INVOKED","SYNTHETIC_FIXTURE"]},"TrialReadback":{"type":"object","additionalProperties":false,"required":["schema","plan","plan_sha256","status","model_execution","failure","metrics","usage","human_reviews","recorded_at","updated_at","authority","real_model_evaluation","grants_machine_qualification","grants_human_mastery","grants_professional_truth"],"properties":{"schema":{"const":"archeaxis.benchmark-trial/v1"},"plan":{"$ref":"#/$defs/TrialPlan"},"plan_sha256":{"$ref":"#/$defs/Sha256"},"status":{"$ref":"#/$defs/TrialStatus"},"model_execution":{"$ref":"#/$defs/ModelExecution"},"failure":{"oneOf":[{"type":"null"},{"type":"string","minLength":1,"maxLength":4096}]},"metrics":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/TrialMetrics"}]},"usage":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/Usage"}]},"human_reviews":{"type":"array","maxItems":32,"items":{"$ref":"#/$defs/HumanReviewReadback"}},"recorded_at":{"type":"string","minLength":1},"updated_at":{"type":"string","minLength":1},"authority":{"const":"benchmark_record_only"},"real_model_evaluation":{"const":false},"grants_machine_qualification":{"const":false},"grants_human_mastery":{"const":false},"grants_professional_truth":{"const":false},"duplicate":{"type":"boolean"}}},"TrialPage":{"type":"object","additionalProperties":false,"required":["items","next_cursor"],"properties":{"items":{"type":"array","maxItems":50,"items":{"$ref":"#/$defs/TrialReadback"}},"next_cursor":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/Token"}]}}},"FixtureOutcome":{"type":"object","additionalProperties":false,"required":["status","metrics","usage","failure"],"properties":{"status":{"type":"string","enum":["completed","failed"]},"metrics":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/TrialMetrics"}]},"usage":{"oneOf":[{"type":"null"},{"$ref":"#/$defs/Usage"}]},"failure":{"oneOf":[{"type":"null"},{"type":"string","minLength":1,"maxLength":4096}]}}},"BenchmarkError":{"type":"object","additionalProperties":false,"required":["code","message","written"],"properties":{"code":{"type":"string","enum":["AAK-BENCH-001","AAK-BENCH-002","AAK-BENCH-003","AAK-BENCH-004","AAK-BENCH-005","AAK-BENCH-006"]},"message":{"type":"string","minLength":1},"written":{"const":false}}}};

type Schema = { [key: string]: any } | boolean;
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => sameJson(v,b[i]));
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const keys=Object.keys(a); return keys.length===Object.keys(b).length && keys.every(k=>own(b,k)&&sameJson((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k]));
  }
  return false;
}
// Reject values JSON cannot faithfully carry (non-finite numbers, cycles, non-plain objects).
function isJson(value: unknown, stack = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object" || stack.has(value) || Object.getOwnPropertySymbols(value).length) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null) return false;
  stack.add(value);
  let valid: boolean;
  if (Array.isArray(value)) valid=Object.keys(value).length===value.length && Object.getOwnPropertyNames(value).length===value.length+1 && Array.from({length:value.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(value,String(i));return !!d&&own(d,"value")&&isJson(d.value,stack);}).every(Boolean);
  else valid=Object.keys(value).length===Object.getOwnPropertyNames(value).length && Object.keys(value).every(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return !!d&&own(d,"value")&&isJson(d.value,stack);});
  stack.delete(value); return valid;
}
function validate(node: Schema, value: unknown): boolean {
  if (node===true) return true;
  if (node===false) return false;
  if (node.$ref) {
    const name=node.$ref.replace(/^#\/\$defs\//,"");
    if (!own(definitions,name) || !validate(definitions[name],value)) return false;
  }
  if (own(node,"const") && !sameJson(node.const,value)) return false;
  if (node.enum && !node.enum.some((v:unknown)=>sameJson(v,value))) return false;
  if (node.anyOf && !node.anyOf.some((child:Schema)=>validate(child,value))) return false;
  if (node.oneOf && node.oneOf.filter((child:Schema)=>validate(child,value)).length!==1) return false;
  if (node.allOf && !node.allOf.every((child:Schema)=>validate(child,value))) return false;
  if (node.not && validate(node.not,value)) return false;
  if (Array.isArray(node.type)) {
    if (!node.type.some((type:string)=>validate({...node,type},value))) return false;
  } else if (node.type) {
    switch(node.type) {
      case "null": if(value!==null)return false;break;
      case "boolean": if(typeof value!=="boolean")return false;break;
      case "number": if(typeof value!=="number"||!Number.isFinite(value))return false;break;
      case "integer": if(typeof value!=="number"||!Number.isSafeInteger(value))return false;break;
      case "string": if(typeof value!=="string")return false;break;
      case "array": if(!Array.isArray(value))return false;break;
      case "object": if(!value||typeof value!=="object"||Array.isArray(value))return false;break;
      default: return false;
    }
  }
  if (typeof value==="number") {
    if(node.minimum!==undefined&&value<node.minimum)return false;
    if(node.maximum!==undefined&&value>node.maximum)return false;
    if(node.exclusiveMinimum!==undefined&&value<=node.exclusiveMinimum)return false;
    if(node.exclusiveMaximum!==undefined&&value>=node.exclusiveMaximum)return false;
    if(node.multipleOf!==undefined&&!Number.isInteger(value/node.multipleOf))return false;
  }
  if (typeof value==="string") {
    const length=Array.from(value).length;
    if(node.minLength!==undefined&&length<node.minLength)return false;
    if(node.maxLength!==undefined&&length>node.maxLength)return false;
    if(node.pattern!==undefined&&!new RegExp(node.pattern,"u").test(value))return false;
  }
  if (Array.isArray(value)) {
    if(node.minItems!==undefined&&value.length<node.minItems)return false;
    if(node.maxItems!==undefined&&value.length>node.maxItems)return false;
    if(Array.isArray(node.prefixItems)) {
      for(let i=0;i<node.prefixItems.length;i++) { if(i<value.length && !validate(node.prefixItems[i],value[i])) return false; }
    }
    if(node.items===false) {
      if(value.length>((Array.isArray(node.prefixItems))?node.prefixItems.length:0)) return false;
    } else if(node.items!==undefined && !value.every(v=>validate(node.items,v))) return false;
    if(node.uniqueItems&&value.some((v,i)=>value.slice(0,i).some(p=>sameJson(v,p)))) return false;
  }
  if(value&&typeof value==="object"&&!Array.isArray(value)) {
    const keys=Object.keys(value),properties=node.properties??{};
    if(node.minProperties!==undefined&&keys.length<node.minProperties)return false;
    if(node.maxProperties!==undefined&&keys.length>node.maxProperties)return false;
    if(node.required&&!node.required.every((k:string)=>own(value,k)))return false;
    for (const key of keys) {
      const item=(value as Record<string,unknown>)[key];
      if(own(properties,key)) {if(!validate(properties[key],item))return false;}
      else if(node.additionalProperties===false)return false;
      else if(typeof node.additionalProperties==="object"&&!validate(node.additionalProperties,item))return false;
    }
  }
  return true;
}
export function assertBenchmarkDto<T>(name: keyof BenchmarkDtoByName, value: unknown): T {
  let valid=false;
  try { valid=own(definitions,name)&&isJson(value)&&validate(definitions[name],value); } catch { valid=false; }
  if(!valid) throw new Error(`Invalid B04 benchmark contract: ${name}`);
  return value as T;
}
