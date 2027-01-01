/** Ephemeral navigation identities; canonical content remains owned by Core. */
import type { FolderMemberSelection } from "./ingestRelations";
export type ResearchOrigin = {document_id:string;version:number;content_sha256:string;conclusion_id:string};
/** One ephemeral return trip; never persisted in navigation hash or Core. */
export type CourseSourceOrigin = {courseId:string;artifactId:string;knowledgeId:string};
export type SourceJourneyTarget = {source_id:string;source_revision:string;sha256:string;originalOnly?:true;courseOrigin?:CourseSourceOrigin;extracted?:{anchor_id:string;position:string};pdfPage?:number;pdfPageCount?:number;resume?:{anchor_id:string;position:string};job_id?:string;folder_member?:FolderMemberSelection;research_origin?:ResearchOrigin};
export type CandidateJourneyTarget = SourceJourneyTarget & {knowledge_id:string;anchor_id:string;transform_id:number};

export function parseResearchOrigin(value: unknown): ResearchOrigin | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const {document_id,version,content_sha256,conclusion_id}=value as Record<string,unknown>;
  if (typeof document_id !== "string" || !/^[A-Za-z0-9_.-]{1,256}$/.test(document_id) || document_id === "." || document_id === ".."
      || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1
      || typeof content_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(content_sha256)
      || typeof conclusion_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(conclusion_id)) return;
  return {document_id,version,content_sha256,conclusion_id};
}

export function matchesResearchOrigin(value: unknown, expected: ResearchOrigin): boolean {
  const actual=parseResearchOrigin(value);
  return !!actual && actual.document_id===expected.document_id && actual.version===expected.version
    && actual.content_sha256===expected.content_sha256 && actual.conclusion_id===expected.conclusion_id;
}
