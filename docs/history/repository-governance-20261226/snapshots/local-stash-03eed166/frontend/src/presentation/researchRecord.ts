import type { ObjectReference, ResearchCitation, ResearchDocument } from "../api/generated/research-contract";

const bytes = (s: string) => new TextEncoder().encode(s).length;
function object(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v); }
function keys(v: Record<string, unknown>, allowed: string[]) { return Object.keys(v).every(k => allowed.includes(k)); }
function token(v: unknown, max = 256): v is string { return typeof v === "string" && v.length > 0 && v.length <= max && v !== "." && v !== ".." && /^[A-Za-z0-9_.-]+$/.test(v); }
export function isResearchReference(v: unknown): v is ObjectReference {
  if (!object(v)) return false;
  if (v.kind === "document") return keys(v,["kind","document_id","version","block_id"]) && token(v.document_id) && Number.isSafeInteger(v.version) && Number(v.version) > 0 && (v.block_id == null || token(v.block_id));
  if (v.kind === "source") return keys(v,["kind","source_id","sha256"]) && token(v.source_id) && typeof v.sha256 === "string" && /^[a-f0-9]{64}$/.test(v.sha256);
  return v.kind === "knowledge" && keys(v,["kind","knowledge_id"]) && token(v.knowledge_id);
}
function citation(v: unknown): v is ResearchCitation {
  if (!object(v) || !keys(v,["schema","anchor_id","source_sha256","anchor_position_sha256","quote","quote_sha256","read_snapshot_sha256"])) return false;
  return v.schema === "archeaxis.research-citation/v1" && token(v.anchor_id) && typeof v.quote === "string" && bytes(v.quote)>0 && bytes(v.quote)<=16384
    && [v.source_sha256,v.anchor_position_sha256,v.quote_sha256,v.read_snapshot_sha256].every(x=>typeof x==="string" && /^[a-f0-9]{64}$/.test(x));
}
export function parseResearch(v: unknown): ResearchDocument | null {
  const fields = ["schema","question","materials","hypotheses","methods","experiments","counterevidence","conclusions","unresolved"];
  if (!object(v) || !keys(v,fields) || v.schema !== "archeaxis.research/v1" || typeof v.question !== "string" || bytes(v.question) > 16384 || !fields.slice(2).every(k=>Array.isArray(v[k]))) return null;
  const ids = new Set<string>(); let refCount = 0; let count = 0;
  function id(item: Record<string, unknown>) { count++; if (!token(item.id,128) || !/^[A-Za-z0-9_-]+$/.test(item.id) || ids.has(item.id)) return false; ids.add(item.id); return true; }
  function refs(value: unknown) { if (!Array.isArray(value)) return false; refCount += value.length; return value.every(isResearchReference); }
  for (const item of v.materials as unknown[]) if (!object(item) || !keys(item,["id","note","reference","citation"]) || !id(item) || typeof item.note !== "string" || bytes(item.note)>16384 || !refs([item.reference]) || (item.citation!==undefined && !citation(item.citation))) return null;
  for (const section of ["hypotheses","methods","experiments","counterevidence","unresolved"]) for (const item of v[section] as unknown[]) if (!object(item) || !keys(item,["id","text","references"]) || !id(item) || typeof item.text !== "string" || bytes(item.text)>16384 || !refs(item.references)) return null;
  for (const item of v.conclusions as unknown[]) if (!object(item) || !keys(item,["id","text","sources","basis"]) || !id(item) || typeof item.text !== "string" || bytes(item.text)>16384 || !refs(item.sources) || !refs(item.basis)) return null;
  return count<=256 && refCount<=256 ? v as unknown as ResearchDocument : null;
}
