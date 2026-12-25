// GENERATED from packages/contracts/v1/public-research-egress.schema.json. Do not hand edit.
// Schema SHA256: 3a036d9e228a8bc813d22a9b4f72b855a4b41d4bb0c298091b995e7e545e7a3d
export type EgressFamily = "encyclopedia" | "community" | "research";
export type EgressCommunitySite = "academia" | "stats";
export type EgressPurpose = string;
export type EgressQueryText = string;
export type EgressGrantId = string;
export type EgressWorkspaceId = string;
export type EgressRestoreEpoch = string;
export type EgressSha256 = string;
export type EgressUnixSeconds = number;
export type EgressGrantCreateRequest = { "workspace_id": EgressWorkspaceId; "restore_epoch": EgressRestoreEpoch; "query": EgressQueryText; "families": Array<EgressFamily>; "limit": number; "community_site"?: EgressCommunitySite; "purpose": EgressPurpose; "destination": "public_research"; "ttl_seconds": number };
export type EgressGrantRecord = EgressGrantIssued | EgressGrantRevoked;
export type EgressGrantIssued = { "schema": "archeaxis.public-research-egress-grant/v1"; "grant_id": EgressGrantId; "workspace_id": EgressWorkspaceId; "restore_epoch": EgressRestoreEpoch; "query": EgressQueryText; "families": Array<EgressFamily>; "limit": number; "community_site": EgressCommunitySite; "purpose": EgressPurpose; "destination": "public_research"; "binding_sha256": EgressSha256; "issued_at": EgressUnixSeconds; "expires_at": EgressUnixSeconds; "state": "granted"; "request_id": null };
export type EgressGrantRevokeRequest = { "grant_id": EgressGrantId };
export type EgressGrantRevoked = { "schema": "archeaxis.public-research-egress-grant/v1"; "grant_id": EgressGrantId; "workspace_id": EgressWorkspaceId; "restore_epoch": EgressRestoreEpoch; "query": EgressQueryText; "families": Array<EgressFamily>; "limit": number; "community_site": EgressCommunitySite; "purpose": EgressPurpose; "destination": "public_research"; "binding_sha256": EgressSha256; "issued_at": EgressUnixSeconds; "expires_at": EgressUnixSeconds; "state": "revoked"; "request_id": string | null; "consumed_at"?: EgressUnixSeconds; "revoked_at": EgressUnixSeconds };
export type PublicResearchSearchEgressExtension = { "purpose": EgressPurpose; "egress_grant": EgressGrantId };
export type PublicResearchEgressRefusal = { "reason_code": "human_authorization_required" | "public_egress_grant_body_invalid" | "public_egress_destination_unsupported" | "public_egress_ttl_invalid" | "public_egress_purpose_invalid" | "public_egress_grant_unavailable" | "public_egress_grant_write_failed" | "public_egress_revoke_body_invalid" | "public_egress_revoke_unavailable" | "public_query_egress_required" | "public_query_egress_unknown" | "public_query_egress_scope_changed" | "public_query_egress_destination_mismatch" | "public_query_egress_binding_mismatch" | "public_query_egress_revoked" | "public_query_egress_consumed" | "public_query_egress_expired" | "public_query_egress_purpose_invalid" | "public_query_egress_unavailable"; "knowledge_admission": "not_executed" };
export type PublicResearchEgressDtoByName = { EgressFamily: EgressFamily; EgressCommunitySite: EgressCommunitySite; EgressPurpose: EgressPurpose; EgressQueryText: EgressQueryText; EgressGrantId: EgressGrantId; EgressWorkspaceId: EgressWorkspaceId; EgressRestoreEpoch: EgressRestoreEpoch; EgressSha256: EgressSha256; EgressUnixSeconds: EgressUnixSeconds; EgressGrantCreateRequest: EgressGrantCreateRequest; EgressGrantRecord: EgressGrantRecord; EgressGrantIssued: EgressGrantIssued; EgressGrantRevokeRequest: EgressGrantRevokeRequest; EgressGrantRevoked: EgressGrantRevoked; PublicResearchSearchEgressExtension: PublicResearchSearchEgressExtension; PublicResearchEgressRefusal: PublicResearchEgressRefusal };
const definitions: Record<string,Schema> = {"EgressFamily":{"type":"string","enum":["encyclopedia","community","research"],"description":"Fixed public search family. Ordered families participate in binding_sha256."},"EgressCommunitySite":{"type":"string","enum":["academia","stats"],"description":"Effective community site; Core defaults an absent request field to academia and records the effective value."},"EgressPurpose":{"type":"string","minLength":1,"maxLength":128,"pattern":"^\\S(?:[^\\u0000-\\u001f\\u007f-\\u009f]*\\S)?$","description":"Free-form reason for the explicit public query (valid_purpose in the Rust domain): nonblank after trim, equal to its own trim and free of control characters. No enumerated list exists in Core and none is invented here. JSON Schema maxLength counts Unicode code points (128), mirroring the OpenAPI maxLength; Core additionally bounds the UTF-8 byte length to 128 and refuses a multi-byte purpose over that byte bound at runtime."},"EgressQueryText":{"type":"string","minLength":1,"maxLength":1000,"pattern":"^[^\\u0000-\\u001f\\u007f-\\u009f]*\\S[^\\u0000-\\u001f\\u007f-\\u009f]*$","description":"Explicit public query text: nonblank after trim, at most 1000 Unicode code points and 4000 UTF-8 bytes, without control characters. Leading/trailing spaces are allowed by Core when the trimmed text is non-empty, so they are allowed here."},"EgressGrantId":{"type":"string","pattern":"^eg_[a-f0-9]{32}$","description":"Core-issued grant id: literal eg_ followed by exactly 32 lowercase hexadecimal characters (egress_id in the Rust domain)."},"EgressWorkspaceId":{"type":"string","pattern":"^[a-f0-9]{32}$","description":"Core UI workspace identity: 32 lowercase hexadecimal characters."},"EgressRestoreEpoch":{"type":"string","pattern":"^(initial|[a-f0-9]{32})$","description":"Core restore epoch: the literal initial before any restore, otherwise 32 lowercase hexadecimal characters."},"EgressSha256":{"type":"string","pattern":"^[0-9a-f]{64}$","description":"Lowercase SHA-256 hex digest over the canonical JSON binding of the query plan."},"EgressUnixSeconds":{"type":"integer","minimum":0,"description":"Core-clock Unix timestamp in seconds."},"EgressGrantCreateRequest":{"type":"object","additionalProperties":false,"required":["workspace_id","restore_epoch","query","families","limit","purpose","destination","ttl_seconds"],"properties":{"workspace_id":{"$ref":"#/$defs/EgressWorkspaceId"},"restore_epoch":{"$ref":"#/$defs/EgressRestoreEpoch"},"query":{"$ref":"#/$defs/EgressQueryText"},"families":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"$ref":"#/$defs/EgressFamily"},"description":"Ordered unique families; 1..3 entries."},"limit":{"type":"integer","minimum":1,"maximum":3},"community_site":{"$ref":"#/$defs/EgressCommunitySite"},"purpose":{"$ref":"#/$defs/EgressPurpose"},"destination":{"const":"public_research"},"ttl_seconds":{"type":"integer","minimum":1,"maximum":3600,"description":"Core-clock grant lifetime in seconds; EGRESS_TTL_MAX_SECONDS is 3600."}},"description":"Strict body of POST /api/v1/research/public/egress-grants (R275, human only, 201 on success). community_site is optional and defaults to academia in the persisted record. The body is a plan definition only: it cannot name a URL, host, endpoint or header. Core rejects unknown fields (public_egress_grant_body_invalid), bad plans (public_query_bounds), unsupported destinations (public_egress_destination_unsupported), out-of-range TTL (public_egress_ttl_invalid) and invalid purpose (public_egress_purpose_invalid) with 422; stale workspace/restore scope is 409 workspace_identity_or_restore_changed. Issuing a grant performs no query and starts no worker."},"EgressGrantRecord":{"anyOf":[{"$ref":"#/$defs/EgressGrantIssued"},{"$ref":"#/$defs/EgressGrantRevoked"}],"description":"Persisted archeaxis.public-research-egress-grant/v1 record as returned by grant creation (state granted) or revocation (state revoked)."},"EgressGrantIssued":{"type":"object","additionalProperties":false,"required":["schema","grant_id","workspace_id","restore_epoch","query","families","limit","community_site","purpose","destination","binding_sha256","issued_at","expires_at","state","request_id"],"properties":{"schema":{"const":"archeaxis.public-research-egress-grant/v1"},"grant_id":{"$ref":"#/$defs/EgressGrantId"},"workspace_id":{"$ref":"#/$defs/EgressWorkspaceId"},"restore_epoch":{"$ref":"#/$defs/EgressRestoreEpoch"},"query":{"$ref":"#/$defs/EgressQueryText"},"families":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"$ref":"#/$defs/EgressFamily"}},"limit":{"type":"integer","minimum":1,"maximum":3},"community_site":{"$ref":"#/$defs/EgressCommunitySite"},"purpose":{"$ref":"#/$defs/EgressPurpose"},"destination":{"const":"public_research"},"binding_sha256":{"$ref":"#/$defs/EgressSha256"},"issued_at":{"$ref":"#/$defs/EgressUnixSeconds"},"expires_at":{"$ref":"#/$defs/EgressUnixSeconds"},"state":{"const":"granted"},"request_id":{"type":"null"}},"description":"201 response of POST /api/v1/research/public/egress-grants. The newly issued record has state granted and request_id null. It is stored in Core-owned workspace_meta under public_research_egress_<grant_id> and is never a generic browser credential."},"EgressGrantRevokeRequest":{"type":"object","additionalProperties":false,"required":["grant_id"],"properties":{"grant_id":{"$ref":"#/$defs/EgressGrantId"}},"description":"Strict body of POST /api/v1/research/public/egress-grants/revoke (R276, human only). Unknown or malformed ids are 404 public_query_egress_unknown; a malformed JSON body is 422 public_egress_revoke_body_invalid."},"EgressGrantRevoked":{"type":"object","additionalProperties":false,"$comment":"if/then/else mirrors admit_egress_grant: request_id and consumed_at are written together; an unconsumed revocation leaves both absent.","required":["schema","grant_id","workspace_id","restore_epoch","query","families","limit","community_site","purpose","destination","binding_sha256","issued_at","expires_at","state","request_id","revoked_at"],"properties":{"schema":{"const":"archeaxis.public-research-egress-grant/v1"},"grant_id":{"$ref":"#/$defs/EgressGrantId"},"workspace_id":{"$ref":"#/$defs/EgressWorkspaceId"},"restore_epoch":{"$ref":"#/$defs/EgressRestoreEpoch"},"query":{"$ref":"#/$defs/EgressQueryText"},"families":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"$ref":"#/$defs/EgressFamily"}},"limit":{"type":"integer","minimum":1,"maximum":3},"community_site":{"$ref":"#/$defs/EgressCommunitySite"},"purpose":{"$ref":"#/$defs/EgressPurpose"},"destination":{"const":"public_research"},"binding_sha256":{"$ref":"#/$defs/EgressSha256"},"issued_at":{"$ref":"#/$defs/EgressUnixSeconds"},"expires_at":{"$ref":"#/$defs/EgressUnixSeconds"},"state":{"const":"revoked"},"request_id":{"type":["string","null"],"minLength":1,"maxLength":128,"pattern":"^[A-Za-z0-9_-]+$","description":"The consumed query request id, or null when the grant was revoked before use."},"consumed_at":{"$ref":"#/$defs/EgressUnixSeconds","description":"Present only when the grant had been consumed by a query before revocation; accompanies a non-null request_id."},"revoked_at":{"$ref":"#/$defs/EgressUnixSeconds"}},"if":{"properties":{"request_id":{"type":"string"}},"required":["request_id"]},"then":{"required":["consumed_at"]},"else":{"not":{"required":["consumed_at"]}},"description":"200 response of POST /api/v1/research/public/egress-grants/revoke (idempotent for an already revoked grant). Revocation is monotonic: state is revoked with revoked_at recorded, and re-enabling research.public never revives the grant. A grant consumed by a running request carries its request_id and consumed_at and the runtime cancels that request; a late result is refused again inside the publication transaction. Old receipts are never altered."},"PublicResearchSearchEgressExtension":{"type":"object","additionalProperties":false,"required":["purpose","egress_grant"],"properties":{"purpose":{"$ref":"#/$defs/EgressPurpose"},"egress_grant":{"$ref":"#/$defs/EgressGrantId"}},"description":"The two egress fields that every new POST /api/v1/research/public/search body must add to the legacy R206 plan {request_id, workspace_id, restore_epoch, query, families, limit, community_site?}. Core Request::validate/begins require both for a new request identity: missing values are 403 public_query_egress_required, invalid purpose is 403 public_query_egress_purpose_invalid, and an unknown/bound/revoked/consumed/expired grant is refused before any worker starts. A terminal request-id replay returns the stored receipt without new network I/O and is not a new egress. This definition validates only the extension fields; a full request body is the legacy core-document PublicResearchRequest fields plus these two keys."},"PublicResearchEgressRefusal":{"type":"object","additionalProperties":false,"required":["reason_code","knowledge_admission"],"properties":{"reason_code":{"type":"string","enum":["human_authorization_required","public_egress_grant_body_invalid","public_egress_destination_unsupported","public_egress_ttl_invalid","public_egress_purpose_invalid","public_egress_grant_unavailable","public_egress_grant_write_failed","public_egress_revoke_body_invalid","public_egress_revoke_unavailable","public_query_egress_required","public_query_egress_unknown","public_query_egress_scope_changed","public_query_egress_destination_mismatch","public_query_egress_binding_mismatch","public_query_egress_revoked","public_query_egress_consumed","public_query_egress_expired","public_query_egress_purpose_invalid","public_query_egress_unavailable"],"description":"Representative egress refusal codes emitted by the Rust handlers. public_query_egress_* belong to the search admission/publication boundary (403, except unavailable which is 503); public_egress_* belong to grant issuance/revocation (mostly 422, unavailable 503); human_authorization_required is 403 on every human-only public research route. public_query_egress_not_admitted exists only as a durable failed-receipt reason_code and is not an HTTP refusal body, so it is intentionally not listed here."},"knowledge_admission":{"const":"not_executed"}},"description":"Representative refusal envelope shared by public research egress grant/revoke and search handlers: {reason_code, knowledge_admission: not_executed}. A refused authorization never starts a worker and never records knowledge admission. The HTTP status is route- and cause-specific (403 authorization, 404 unknown grant on revoke, 409 stale workspace/restore scope, 422 invalid body/plan, 503 unreadable authority/store); see docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md and the R206/R275/R276 OpenAPI entries."}};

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
function validate(node: Schema, value: unknown, refs = definitions): boolean {
  if (node===true) return true;
  if (node===false) return false;
  if (node.$ref) {
    const name=node.$ref.replace(/^#\/\$defs\//,"");
    if (!own(refs,name) || !validate(refs[name],value,refs)) return false;
  }
  if (own(node,"const") && !sameJson(node.const,value)) return false;
  if (node.enum && !node.enum.some((v:unknown)=>sameJson(v,value))) return false;
  if (node.anyOf && !node.anyOf.some((child:Schema)=>validate(child,value,refs))) return false;
  if (node.oneOf && node.oneOf.filter((child:Schema)=>validate(child,value,refs)).length!==1) return false;
  if (node.allOf && !node.allOf.every((child:Schema)=>validate(child,value,refs))) return false;
  if (node.not && validate(node.not,value,refs)) return false;
  if (node.if) {
    const branch=validate(node.if,value,refs)?node.then:node.else;
    if (branch && !validate(branch,value,refs)) return false;
  }
  if (Array.isArray(node.type)) {
    if (!node.type.some((type:string)=>validate({...node,type},value,refs))) return false;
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
      for(let i=0;i<node.prefixItems.length;i++) { if(i<value.length && !validate(node.prefixItems[i],value[i],refs)) return false; }
    }
    if(node.items===false) {
      if(value.length>((Array.isArray(node.prefixItems))?node.prefixItems.length:0)) return false;
    } else if(node.items!==undefined && !value.every(v=>validate(node.items,v,refs))) return false;
    if(node.uniqueItems&&value.some((v,i)=>value.slice(0,i).some(p=>sameJson(v,p)))) return false;
  }
  if(value&&typeof value==="object"&&!Array.isArray(value)) {
    const keys=Object.keys(value),properties=node.properties??{};
    if(node.minProperties!==undefined&&keys.length<node.minProperties)return false;
    if(node.maxProperties!==undefined&&keys.length>node.maxProperties)return false;
    if(node.required&&!node.required.every((k:string)=>own(value,k)))return false;
    for (const key of keys) {
      const item=(value as Record<string,unknown>)[key];
      if(own(properties,key)) {if(!validate(properties[key],item,refs))return false;}
      else if(node.additionalProperties===false)return false;
      else if(typeof node.additionalProperties==="object"&&!validate(node.additionalProperties,item,refs))return false;
    }
  }
  return true;
}
export function assertPublicResearchEgressDto<T>(name: keyof PublicResearchEgressDtoByName, value: unknown): T {
  let valid=false;
  try { valid=own(definitions,name)&&isJson(value)&&validate(definitions[name],value); } catch { valid=false; }
  if(!valid) throw new Error(`Invalid public research egress contract: ${name}`);
  return value as T;
}
