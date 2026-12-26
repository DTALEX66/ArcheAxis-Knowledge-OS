import type {EgressGrantCreateRequest, EgressGrantIssued, P05SearchRequest} from "../../../packages/contracts/generated/public-research-p05";
export function issuedGrant({ttl_seconds,...plan}:EgressGrantCreateRequest):EgressGrantIssued{
 const issued_at=Math.floor(Date.now()/1000);
 return {schema:"archeaxis.public-research-egress-grant/v1",...plan,community_site:plan.community_site??"academia",
  grant_id:"eg_"+"a".repeat(32),binding_sha256:"b".repeat(64),state:"granted",issued_at,expires_at:issued_at+ttl_seconds,request_id:null};
}
export function receiptFields({purpose:_purpose,egress_grant:_grant,...fields}:Partial<P05SearchRequest>){
 return fields;
}
