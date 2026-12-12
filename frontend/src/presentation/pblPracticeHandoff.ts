import { coreCommand } from "../api/core";
import type { DocumentDto } from "../api/generated/core-contract";
import { assertTeachingDto, type PblPracticePreparation, type PblPracticeRequirement, type PblPracticeSnapshot, type RecordView } from "../api/generated/teaching-contract";
import { object, pinnedDocument, sameValue } from "./exchangeProof";

export const PBL_PREPARATION_ATTR = "archeaxis_pbl_practice_preparation";
const REQUIREMENT_SCHEMA = "archeaxis.pbl-practice-requirement/v1";

export function practiceSnapshot(doc: DocumentDto): PblPracticeSnapshot {
  return assertTeachingDto("PblPracticeSnapshot", {
    document_id: doc.document_id, version: doc.version, content_sha256: doc.content_sha256,
  });
}

export function pblPreparation(doc: DocumentDto): PblPracticePreparation | undefined {
  const value = object(doc.editor_json).attrs;
  if (value === undefined) return;
  const attrs = object(value);
  return PBL_PREPARATION_ATTR in attrs ? assertTeachingDto("PblPracticePreparation", attrs[PBL_PREPARATION_ATTR]) : undefined;
}

export function practiceRequirement(content: string): PblPracticeRequirement | undefined {
  let value: unknown;
  try { value = JSON.parse(content); } catch { return; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { schema } = object(value);
  if (typeof schema !== "string" || !schema.startsWith("archeaxis.pbl-practice-requirement/")) return;
  return assertTeachingDto("PblPracticeRequirement", value);
}

export function teachingPracticeText(content: string): string {
  try { return practiceRequirement(content)?.text ?? content; } catch { return content; }
}

export function pblRequirementContent(doc: DocumentDto, text: string): string {
  const payload = assertTeachingDto<PblPracticeRequirement>("PblPracticeRequirement", {
    schema: REQUIREMENT_SCHEMA, preparation: practiceSnapshot(doc), text,
  });
  const content = JSON.stringify(payload);
  const encoder = new TextEncoder();
  if (!text.trim() || encoder.encode(text).length > 65_000 || encoder.encode(content).length > 65_536)
    throw new Error("固定实践需求正文为空或超过保存限制。");
  return content;
}

export async function readPracticeDocument(pin: PblPracticeSnapshot): Promise<DocumentDto> {
  const doc = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
    document_id: pin.document_id, version: pin.version,
  }), pin.document_id);
  if (!sameValue(practiceSnapshot(doc), pin)) throw new Error("固定实践文档摘要已变化。");
  return doc;
}

export async function resolvePracticeSource(selected: RecordView) {
  const seen = new Set<string>();
  let row = selected;
  for (;;) {
    const requirement = practiceRequirement(row.record.content);
    if (requirement) {
      const prepDoc = await readPracticeDocument(requirement.preparation);
      const preparation = pblPreparation(prepDoc);
      if (!preparation) throw new Error("固定准备正文缺少里程碑关系。");
      const [scene] = await Promise.all([readPracticeDocument(preparation.scene), readPracticeDocument(preparation.material)]);
      const candidate = object(object(object(scene.editor_json).attrs).archeaxis_openmaic_scene_candidate);
      const worker = object(candidate.worker_document);
      const project = object(object(object(worker.scene).content).projectV2);
      const rows = Array.isArray(project.milestones) ? project.milestones : [];
      const milestone = rows.map(object).find(entry => entry.id === preparation.milestone_id);
      if (!milestone || typeof milestone.title !== "string") throw new Error("固定课件缺少该里程碑。");
      return { preparation: requirement.preparation, binding: preparation, milestone: milestone.title };
    }
    const parent = row.record.parent_id;
    if (!parent) return;
    if (seen.has(parent)) throw new Error("教学记录的父链无法核对。");
    seen.add(parent);
    row = assertTeachingDto<RecordView>("RecordView", await coreCommand("teaching_get", { record_id: parent }));
    if (row.record.record_id !== parent) throw new Error("教学记录的固定父项无法核对。");
  }
}
