import { futureSlotFor } from "../api/generated/future-slot-projection";
import { capabilityTasks } from "../spaces/CapabilityTaskIndex";
import { guideTask } from "./guideTasks";

// Reuse the same 535 searchable entries as the capability directory. A host
// associates a detail with reading material, never with execution permission.
const destinations: Readonly<Record<string, string>> = {
  "GLOBAL-COLLAB":"handoff", P01:"resume", P02:"organize", P03:"write", P04:"graph", P05:"compare",
  P06:"study", P07:"course", P08:"goal", P09:"lesson", P10:"reuse", P11:"practice", P12:"review",
  P13:"asset", P14:"retest", P15:"extensions", P16:"export", P17:"catalog", P18:"details",
  P19:"diagnostics", P20:"versions", P21:"canvas", P22:"jobs", P23:"index",
};
function related(page: string, host: string, section: string) {
  if (page === "P03") {
    if (host.includes("引用")) return "cite";
    if (host.includes("原件")) return "proofread";
  }
  if (page === "P05") {
    if (host.includes("研究问题")) return "question";
    if (host.includes("导出")) return "research-export";
    if (/判断|结论/.test(host)) return "conclusion";
    if (/文献与批注中的引用|更正和撤稿/.test(host)) return "pin";
    if (/检索|研究对话/.test(host)) return "papers";
    if (/假设|实验|方法/.test(host)) return "method";
  }
  if (page === "P13") {
    if (host.includes("授权")) return "scope";
    if (host.includes("冲突")) return "adopt";
  }
  if (page === "P16" && host.includes("原件与转换")) return host.includes("导入") ? "import" : "convert";
  if (page === "P19") {
    if (section.includes("模型")) return "models";
    if (section.includes("外观")) return "look";
    if (section.includes("备份")) return "backup";
    if (section.includes("隐私")) return "privacy";
  }
  return destinations[page];
}

// The three learning pages were renamed. Keep the original map names discoverable
// without displaying the retired terminology as navigation or adding duplicate IDs.
const legacyLabels: Readonly<Record<string, string>> = {
  "UI-08": "教学需求", "UI-09": "表达方案审阅", "UI-10": "交付登记与版本",
};
export const guideDirectory = capabilityTasks.flatMap(group => group.rows.map(row => {
  const position = row.business;
  const future = futureSlotFor(row.id);
  const topic = position && guideTask(related(position.page, position.host, position.secondary));
  return { id: row.id, source:row.source, label: row.label, note: row.note, position, future, topic, search: legacyLabels[row.id] ? row.search + " " + legacyLabels[row.id] : row.search };
}));

export function searchGuideDetails(query: string) {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const exact = guideDirectory.find(row => row.id.toLowerCase() === text);
  if (exact) return [exact];
  const parts = text.split(/\s+/);
  return guideDirectory.filter(row => parts.every(part => row.search.includes(part)));
}
