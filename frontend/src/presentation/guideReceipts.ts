/** Only validated responses from the owning business component reach this observer.
 * Do not persist titles, IDs, content or inferred success in the guide preference. */
export type GuideReceipt =
  | { kind: "import"; duplicate: boolean }
  | { kind: "write" | "research"; version: number }
  | { kind: "ask"; status: "answered" | "failed" | "cancelled" };
type Observer = (receipt: GuideReceipt) => void;
const observers = new Set<Observer>();
export function observeGuideReceipts(observer: Observer) {
  observers.add(observer);
  return () => { observers.delete(observer); };
}
export function reportGuideReceipt(receipt: GuideReceipt) {
  for (const observer of observers) {
    try { observer(receipt); } catch { /* Help must never interrupt a confirmed operation. */ }
  }
}
export function receiptLabel(receipt: GuideReceipt) {
  switch (receipt.kind) {
    case "import": return receipt.duplicate ? "已核对相同原件，未重复导入" : "已确认原件保存，识别状态另查";
    case "write": return "已确认正文保存至第 " + receipt.version + " 版";
    case "research": return "已读回研究草稿第 " + receipt.version + " 版，判断仍待核对";
    case "ask": return receipt.status === "answered" ? "已收到回答，内容仍待核对"
      : receipt.status === "failed" ? "提问失败，请核对原任务" : "提问已取消，提供方是否停止待核对";
  }
}
