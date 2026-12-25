// GENERATED from packages/contracts/v1/public-research-egress.schema.json. Do not hand edit.
// Schema SHA256: 259f5e9366406f86c75a592e845f4efc81d473457b402d75dee4192c8a671a4a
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
export type PublicResearchEgressRefusal = { "reason_code": "human_authorization_required" | "public_egress_grant_body_invalid" | "public_egress_destination_unsupported" | "public_egress_ttl_invalid" | "public_egress_purpose_invalid" | "public_egress_grant_unavailable" | "public_egress_grant_write_failed" | "public_egress_revoke_body_invalid" | "public_egress_revoke_unavailable" | "public_query_egress_required" | "public_query_egress_unknown" | "public_query_egress_scope_changed" | "public_query_egress_destination_mismatch" | "public_query_egress_binding_mismatch" | "public_query_egress_revoked" | "public_query_egress_consumed" | "public_query_egress_expired" | "public_query_egress_purpose_invalid" | "public_query_egress_unavailable" | "public_query_bounds" | "workspace_identity_or_restore_changed" | "workspace_read_unavailable" | "public_query_identity_conflict" | "public_query_prior_execution_unknown" | "public_query_receipt_unconfirmed" | "public_query_receipt_invalid" | "public_query_write_unavailable" | "public_query_write_unconfirmed" | "public_query_read_unavailable" | "request_encoding_failed" | "public_query_admission_unavailable" | "public_query_registry_conflict" | "public_query_registry_unknown" | "public_query_result_unknown_retain_request"; "knowledge_admission": "not_executed" };
export type PublicResearchEgressDtoByName = { EgressFamily: EgressFamily; EgressCommunitySite: EgressCommunitySite; EgressPurpose: EgressPurpose; EgressQueryText: EgressQueryText; EgressGrantId: EgressGrantId; EgressWorkspaceId: EgressWorkspaceId; EgressRestoreEpoch: EgressRestoreEpoch; EgressSha256: EgressSha256; EgressUnixSeconds: EgressUnixSeconds; EgressGrantCreateRequest: EgressGrantCreateRequest; EgressGrantRecord: EgressGrantRecord; EgressGrantIssued: EgressGrantIssued; EgressGrantRevokeRequest: EgressGrantRevokeRequest; EgressGrantRevoked: EgressGrantRevoked; PublicResearchSearchEgressExtension: PublicResearchSearchEgressExtension; PublicResearchEgressRefusal: PublicResearchEgressRefusal };
const definitions: Record<string,Schema> = {"EgressFamily":{"type":"string","enum":["encyclopedia","community","research"],"description":"Fixed public search family. Ordered families participate in binding_sha256."},"EgressCommunitySite":{"type":"string","enum":["academia","stats"],"description":"Effective community site; Core defaults an absent request field to academia and records the effective value."},"EgressPurpose":{"type":"string","minLength":1,"maxLength":128,"pattern":"^(?![\\u0009-\\u000d\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000])[^\\u0000-\\u001f\\u007f-\\u009f\\ud800-\\udfff](?:[^\\u0000-\\u001f\\u007f-\\u009f\\ud800-\\udfff]*[^\\u0009-\\u000d\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\u0000-\\u001f\\u007f-\\u009f\\ud800-\\udfff])?$(?!\\n)","x-aaos-well-formed-unicode":true,"x-aaos-max-utf8-bytes":128,"description":"Free-form reason for the explicit public query, mirroring valid_purpose in the Rust domain: nonblank after trim, at most 128 UTF-8 bytes, equal to its own trim (no leading or trailing Unicode White_Space) and free of C0/C1 control characters (U+0000-U+001F, U+007F-U+009F) and lone UTF-16 surrogates. Interior whitespace, including U+00A0 and U+3000, is allowed. No enumerated list exists in Core and none is invented here. The pattern lists the Unicode White_Space set explicitly and ends with $ followed by a negative newline lookahead, $(?!\\n), so Python re (where a bare $ also matches before a trailing newline) and JavaScript RegExp(\"u\") agree with Rust trim and with each other; it does not use \\S, because \\S matches NUL/C0/C1 and treats U+FEFF (not Rust White_Space) as blank. JSON Schema maxLength counts code points (128); x-aaos-max-utf8-bytes (128) and x-aaos-well-formed-unicode are enforced by the generated DTO validator and by the extended Python contract validator (plain Draft 2020-12 validators ignore x-* annotations); Rust Core and the Tauri preflight independently enforce the 128-byte bound at runtime, so e.g. 42 three-byte CJK + 2 ASCII (128 B) is valid while 43 CJK (129 B) is refused."},"EgressQueryText":{"type":"string","minLength":1,"maxLength":1000,"pattern":"^(?=[^\\u0000-\\u001f\\u007f-\\u009f\\ud800-\\udfff]*[^\\u0009-\\u000d\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000])[^\\u0000-\\u001f\\u007f-\\u009f\\ud800-\\udfff]*$(?!\\n)","x-aaos-well-formed-unicode":true,"x-aaos-max-utf8-bytes":4000,"description":"Explicit public query text, mirroring Request::validate in crates/archeaxis-domain/src/public_research.rs: non-empty after Rust str::trim (Unicode White_Space), at most 1000 Unicode code points and 4000 UTF-8 bytes, with no C0/C1 control characters (char::is_control: U+0000-U+001F, U+007F-U+009F) and no lone UTF-16 surrogates (well-formed Unicode scalar values only). Leading, interior and trailing Unicode White_Space are allowed whenever at least one non-whitespace character remains, so \"  spaced repetition  \" is valid; an all-whitespace query (including U+00A0 or U+3000 only) is not. The pattern lists the Unicode White_Space set explicitly and ends with $ followed by a negative newline lookahead, $(?!\\n), so Python re (where a bare $ also matches before a trailing newline) and JavaScript RegExp(\"u\") agree with Rust trim and with each other; it does not use \\S, because \\S matches NUL/C0/C1 and treats U+FEFF (not Rust White_Space) as blank. JSON Schema maxLength counts code points; x-aaos-max-utf8-bytes (4000) and x-aaos-well-formed-unicode are enforced by the generated DTO validator and by the extended Python contract validator (plain Draft 2020-12 validators ignore x-* annotations). For query the byte bound is implied by maxLength (1000 code points <= 4000 UTF-8 bytes) and is declared for parity with Rust/Tauri."},"EgressGrantId":{"type":"string","pattern":"^eg_[a-f0-9]{32}$","description":"Core-issued grant id: literal eg_ followed by exactly 32 lowercase hexadecimal characters (egress_id in the Rust domain)."},"EgressWorkspaceId":{"type":"string","pattern":"^[a-f0-9]{32}$","description":"Core UI workspace identity: 32 lowercase hexadecimal characters."},"EgressRestoreEpoch":{"type":"string","pattern":"^(initial|[a-f0-9]{32})$","description":"Core restore epoch: the literal initial before any restore, otherwise 32 lowercase hexadecimal characters."},"EgressSha256":{"type":"string","pattern":"^[0-9a-f]{64}$","description":"Lowercase SHA-256 hex digest over the canonical JSON binding of the query plan."},"EgressUnixSeconds":{"type":"integer","minimum":0,"description":"Core-clock Unix timestamp in seconds."},"EgressGrantCreateRequest":{"type":"object","additionalProperties":false,"required":["workspace_id","restore_epoch","query","families","limit","purpose","destination","ttl_seconds"],"properties":{"workspace_id":{"$ref":"#/$defs/EgressWorkspaceId"},"restore_epoch":{"$ref":"#/$defs/EgressRestoreEpoch"},"query":{"$ref":"#/$defs/EgressQueryText"},"families":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"$ref":"#/$defs/EgressFamily"},"description":"Ordered unique families; 1..3 entries."},"limit":{"type":"integer","minimum":1,"maximum":3},"community_site":{"$ref":"#/$defs/EgressCommunitySite"},"purpose":{"$ref":"#/$defs/EgressPurpose"},"destination":{"const":"public_research"},"ttl_seconds":{"type":"integer","minimum":1,"maximum":3600,"description":"Core-clock grant lifetime in seconds; EGRESS_TTL_MAX_SECONDS is 3600."}},"description":"Strict body of POST /api/v1/research/public/egress-grants (R275, human only, 201 on success). community_site is optional and defaults to academia in the persisted record. The body is a plan definition only: it cannot name a URL, host, endpoint or header. Core rejects unknown fields (public_egress_grant_body_invalid), bad plans (public_query_bounds), unsupported destinations (public_egress_destination_unsupported), out-of-range TTL (public_egress_ttl_invalid) and invalid purpose (public_egress_purpose_invalid) with 422; stale workspace/restore scope is 409 workspace_identity_or_restore_changed. Issuing a grant performs no query and starts no worker."},"EgressGrantRecord":{"anyOf":[{"$ref":"#/$defs/EgressGrantIssued"},{"$ref":"#/$defs/EgressGrantRevoked"}],"description":"Persisted archeaxis.public-research-egress-grant/v1 record as returned by grant creation (state granted) or revocation (state revoked)."},"EgressGrantIssued":{"type":"object","additionalProperties":false,"required":["schema","grant_id","workspace_id","restore_epoch","query","families","limit","community_site","purpose","destination","binding_sha256","issued_at","expires_at","state","request_id"],"properties":{"schema":{"const":"archeaxis.public-research-egress-grant/v1"},"grant_id":{"$ref":"#/$defs/EgressGrantId"},"workspace_id":{"$ref":"#/$defs/EgressWorkspaceId"},"restore_epoch":{"$ref":"#/$defs/EgressRestoreEpoch"},"query":{"$ref":"#/$defs/EgressQueryText"},"families":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"$ref":"#/$defs/EgressFamily"}},"limit":{"type":"integer","minimum":1,"maximum":3},"community_site":{"$ref":"#/$defs/EgressCommunitySite"},"purpose":{"$ref":"#/$defs/EgressPurpose"},"destination":{"const":"public_research"},"binding_sha256":{"$ref":"#/$defs/EgressSha256"},"issued_at":{"$ref":"#/$defs/EgressUnixSeconds"},"expires_at":{"$ref":"#/$defs/EgressUnixSeconds"},"state":{"const":"granted"},"request_id":{"type":"null"}},"description":"201 response of POST /api/v1/research/public/egress-grants. The newly issued record has state granted and request_id null. It is stored in Core-owned workspace_meta under public_research_egress_<grant_id> and is never a generic browser credential."},"EgressGrantRevokeRequest":{"type":"object","additionalProperties":false,"required":["grant_id"],"properties":{"grant_id":{"$ref":"#/$defs/EgressGrantId"}},"description":"Strict body of POST /api/v1/research/public/egress-grants/revoke (R276, human only). Unknown or malformed ids are 404 public_query_egress_unknown; a malformed JSON body is 422 public_egress_revoke_body_invalid."},"EgressGrantRevoked":{"type":"object","additionalProperties":false,"$comment":"if/then/else mirrors admit_egress_grant: request_id and consumed_at are written together; an unconsumed revocation leaves both absent.","required":["schema","grant_id","workspace_id","restore_epoch","query","families","limit","community_site","purpose","destination","binding_sha256","issued_at","expires_at","state","request_id","revoked_at"],"properties":{"schema":{"const":"archeaxis.public-research-egress-grant/v1"},"grant_id":{"$ref":"#/$defs/EgressGrantId"},"workspace_id":{"$ref":"#/$defs/EgressWorkspaceId"},"restore_epoch":{"$ref":"#/$defs/EgressRestoreEpoch"},"query":{"$ref":"#/$defs/EgressQueryText"},"families":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"$ref":"#/$defs/EgressFamily"}},"limit":{"type":"integer","minimum":1,"maximum":3},"community_site":{"$ref":"#/$defs/EgressCommunitySite"},"purpose":{"$ref":"#/$defs/EgressPurpose"},"destination":{"const":"public_research"},"binding_sha256":{"$ref":"#/$defs/EgressSha256"},"issued_at":{"$ref":"#/$defs/EgressUnixSeconds"},"expires_at":{"$ref":"#/$defs/EgressUnixSeconds"},"state":{"const":"revoked"},"request_id":{"type":["string","null"],"minLength":1,"maxLength":128,"pattern":"^[A-Za-z0-9_-]+$","description":"The consumed query request id, or null when the grant was revoked before use."},"consumed_at":{"$ref":"#/$defs/EgressUnixSeconds","description":"Present only when the grant had been consumed by a query before revocation; accompanies a non-null request_id."},"revoked_at":{"$ref":"#/$defs/EgressUnixSeconds"}},"if":{"properties":{"request_id":{"type":"string"}},"required":["request_id"]},"then":{"required":["consumed_at"]},"else":{"not":{"required":["consumed_at"]}},"description":"200 response of POST /api/v1/research/public/egress-grants/revoke (idempotent for an already revoked grant). Revocation is monotonic: state is revoked with revoked_at recorded, and re-enabling research.public never revives the grant. A grant consumed by a running request carries its request_id and consumed_at and the runtime cancels that request; a late result is refused again inside the publication transaction. Old receipts are never altered."},"PublicResearchSearchEgressExtension":{"type":"object","additionalProperties":false,"required":["purpose","egress_grant"],"properties":{"purpose":{"$ref":"#/$defs/EgressPurpose"},"egress_grant":{"$ref":"#/$defs/EgressGrantId"}},"description":"The two egress fields that every new POST /api/v1/research/public/search body must add to the legacy R206 plan {request_id, workspace_id, restore_epoch, query, families, limit, community_site?}. Core Request::validate/begins require both for a new request identity: missing values are 403 public_query_egress_required, invalid purpose is 403 public_query_egress_purpose_invalid, and an unknown/bound/revoked/consumed/expired grant is refused before any worker starts. A terminal request-id replay returns the stored receipt without new network I/O and is not a new egress. This definition validates only the extension fields; a full request body is the legacy core-document PublicResearchRequest fields plus these two keys."},"PublicResearchEgressRefusal":{"type":"object","additionalProperties":false,"required":["reason_code","knowledge_admission"],"properties":{"reason_code":{"type":"string","enum":["human_authorization_required","public_egress_grant_body_invalid","public_egress_destination_unsupported","public_egress_ttl_invalid","public_egress_purpose_invalid","public_egress_grant_unavailable","public_egress_grant_write_failed","public_egress_revoke_body_invalid","public_egress_revoke_unavailable","public_query_egress_required","public_query_egress_unknown","public_query_egress_scope_changed","public_query_egress_destination_mismatch","public_query_egress_binding_mismatch","public_query_egress_revoked","public_query_egress_consumed","public_query_egress_expired","public_query_egress_purpose_invalid","public_query_egress_unavailable","public_query_bounds","workspace_identity_or_restore_changed","workspace_read_unavailable","public_query_identity_conflict","public_query_prior_execution_unknown","public_query_receipt_unconfirmed","public_query_receipt_invalid","public_query_write_unavailable","public_query_write_unconfirmed","public_query_read_unavailable","request_encoding_failed","public_query_admission_unavailable","public_query_registry_conflict","public_query_registry_unknown","public_query_result_unknown_retain_request"],"description":"Exact 34-code union of the handler refusal bodies of grant creation (R275, 10 reachable codes), revocation (R276, 5 reachable codes) and search admission (R206, 26 reachable codes), extracted from crates/archeaxis-api/src/runtime/public_research.rs and crates/archeaxis-domain/src/public_research.rs. It includes workspace_identity_or_restore_changed, workspace_read_unavailable and public_query_bounds, which the earlier representative 19-code enum omitted. Codes reachable only from read/list/cancel/materialize are not part of this R3 egress envelope; they belong to P05Refusal / P05RefusalReasonCode (49 codes), which is the seven-route authority. public_query_egress_not_admitted and public_research_* / publication-time codes are durable failed-receipt reason_code values (HTTP 200), not handler refusal bodies, and are intentionally not listed. Unknown reasons are rejected (fail-closed), never coerced to success."},"knowledge_admission":{"const":"not_executed"}},"description":"Complete refusal envelope for the R3 egress endpoints: the {reason_code, knowledge_admission} JSON bodies of POST /api/v1/research/public/egress-grants (R275), POST /api/v1/research/public/egress-grants/revoke (R276) and search admission on POST /api/v1/research/public/search (R206). The reason_code enum is the exact union of those three routes' real handler codes (34), a strict subset of the 49-code P05Refusal used by all seven P05 routes. Read/list/cancel/materialize never consult egress and their refusals are covered only by P05Refusal; a consumer validating R207-R210 or the full P05 surface must use public-research-p05.schema.json and P05Refusal, not this R3 envelope. A refused authorization never starts a worker and never records knowledge admission; an unknown reason_code is rejected, never mapped to success. Publication-time egress failures become durable failed receipts (HTTP 200) with public_query_egress_* reason_code, not this envelope. The HTTP status is route- and cause-specific (403 authorization, 404 unknown grant on revoke, 409 stale workspace/restore scope or identity/state conflict, 422 invalid body/plan, 503 unreadable authority/store); see docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md and the R206/R275/R276 OpenAPI entries."}};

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
// Vendor bounds declared by x-aaos-well-formed-unicode / x-aaos-max-utf8-bytes: reject unpaired
// UTF-16 surrogates (JSON cannot faithfully carry them) and enforce Rust's UTF-8 byte bound.
function isWellFormedText(value: string): boolean {
  for(let i=0;i<value.length;i++) {
    const unit=value.charCodeAt(i);
    if(unit>=0xD800&&unit<=0xDBFF) {
      const next=value.charCodeAt(i+1);
      if(!(next>=0xDC00&&next<=0xDFFF))return false;
      i++;
    } else if(unit>=0xDC00&&unit<=0xDFFF)return false;
  }
  return true;
}
function utf8ByteLength(value: string): number {
  let bytes=0;
  for(const ch of value) {
    const point=ch.codePointAt(0) as number;
    bytes+=point<=0x7F?1:point<=0x7FF?2:point<=0xFFFF?3:4;
  }
  return bytes;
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
    if(node["x-aaos-well-formed-unicode"]===true&&!isWellFormedText(value))return false;
    if(node["x-aaos-max-utf8-bytes"]!==undefined&&utf8ByteLength(value)>node["x-aaos-max-utf8-bytes"])return false;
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
