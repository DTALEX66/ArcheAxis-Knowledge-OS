import type { ContextConsumptionDto, DocumentDto, MachineDocumentSummaryDto } from "../api/generated/core-contract";

export class ContextSnapshotMismatch extends Error {
  constructor() { super("授权版本或内容已变化，请刷新列表后重新选择。"); }
}

// document_get reads the current document. A list row is an explicit pin, never permission to upgrade.
export function verifyContextSnapshot(expected: MachineDocumentSummaryDto | ContextConsumptionDto, actual: DocumentDto) {
  if (!expected.document_id || !expected.content_sha256 || !Number.isSafeInteger(expected.version) ||
      expected.document_id !== actual.document_id || expected.version !== actual.version ||
      expected.content_sha256 !== actual.content_sha256) throw new ContextSnapshotMismatch();
}
