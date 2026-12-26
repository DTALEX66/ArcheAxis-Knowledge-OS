import { assertAiAssetDto, type AiAsset, type AssetContextGrant, type AssetPacketRequest, type AssetPacketResponse } from "./generated/ai-asset-contract";
import { coreCommand } from "./core";
import { sameValue, sha256 } from "../presentation/exchangeProof";
export function parseAiAsset(value: unknown): AiAsset | null { try { return assertAiAssetDto<AiAsset>("AiAsset",value); } catch { return null; } }
export function parseAssetGrant(value: unknown): AssetContextGrant | null { try { return assertAiAssetDto<AssetContextGrant>("AssetContextGrant",value); } catch { return null; } }

// Rust hashes serde_json::Value. Emit object keys in Unicode scalar order,
// including integer-like keys that JSON.stringify would reorder. Keep arrays ordered.
function packetJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(packetJson).join(",") + "]";
  if (!value || typeof value !== "object") return JSON.stringify(value);
  const fields = Object.entries(value).sort(([a],[b]) => {
    const left=Array.from(a),right=Array.from(b);
    for (let i=0;i<Math.min(left.length,right.length);i++){
      const diff=left[i].codePointAt(0)!-right[i].codePointAt(0)!;
      if (diff) return diff;
    }
    return left.length-right.length;
  });
  return "{"+fields.map(([key,item])=>JSON.stringify(key)+":"+packetJson(item)).join(",")+"}";
}
function requestHash(value: AssetPacketRequest | string | AssetPacketResponse["packet"]) {
  return sha256(new TextEncoder().encode(packetJson(value)));
}

function checkPacketItems({ items, asset }: AssetPacketResponse["packet"]) {
  if (!items.length || !sameValue(items[0].snapshot,asset)) return false;
  const seen = new Set<string>();
  const hasStates = items[0].reference_states !== undefined;
  for (const item of items) {
    if (seen.has(item.snapshot.document_id)) return false;
    seen.add(item.snapshot.document_id);
    const states = item.reference_states;
    if ((states !== undefined) !== hasStates) return false;
    if (!states) continue; // Older Core responses carry no reference currentness.
    const references = [...item.scope, ...item.provenance];
    if (states.length !== references.length) return false;
    for (const [index,state] of states.entries()) {
      if (!sameValue(state.reference,references[index])) return false;
      if (state.readable && state.currentness !== "not_applicable") {
        if (state.active !== (state.currentness === "current")
          || (state.successor_count > 0) !== (state.currentness === "superseded")
          || (state.superseded_by !== null) !== (state.successor_count > 0)) return false;
      }
    }
  }
  return true;
}

/** Manual packets never dispatch model operations or infer permission from a prior packet. */
export async function prepareAssetPacket(request: AssetPacketRequest): Promise<AssetPacketResponse> {
  const frozen = structuredClone(assertAiAssetDto<AssetPacketRequest>("AssetPacketRequest",request));
  if (frozen.consumer !== "manual-context-packet" || frozen.operation !== "read_packet" || !frozen.purpose.trim())
    throw new Error("请先核对手工包的使用端、用途和读取授权。");
  const [requestSha,idSha] = await Promise.all([requestHash(frozen),requestHash(frozen.request_id)]);
  const result = await coreCommand<AssetPacketResponse>("ai_asset_packet",{body:structuredClone(frozen)});
  const {packet,receipt} = result;
  if (receipt.request_id !== frozen.request_id || receipt.request_sha256 !== requestSha
    || result.audit_task_id !== `context_packet_${idSha}` || result.packet_sha256 !== receipt.packet_sha256
    || [packet,receipt].some(part => !sameValue(part.grant,frozen.grant) || !sameValue(part.asset,frozen.asset)
      || part.consumer !== frozen.consumer || part.purpose !== frozen.purpose || part.operation !== frozen.operation)
    || !checkPacketItems(packet) || await requestHash(packet)!==receipt.packet_sha256)
    throw new Error("手工包与原请求、引用状态或审计回执不符。");
  return result;
}
