import type { FixedReading, SavedReading } from "./readingPlace";

type Input = {
  pending: boolean;
  saved?: SavedReading;
  hasDocumentOpener: boolean;
};
type Resume =
  | {kind:"checking"}
  | {kind:"ready"|"empty"|"not-saved"}
  | {kind:"unavailable"|"refused"|"unknown"; message:string; retry?:boolean; fixedReading?:FixedReading};

export function projectWorkbenchResume(input:Input):Resume {
  const {pending,saved,hasDocumentOpener}=input;
  if (pending) return {kind:"checking"};
  if (!saved) return {kind:"unknown",message:"工作区身份未确认，无法核对保存的阅读位置。"};
  if (saved.error) {
    const kind = saved.failureKind ?? (saved.retry ? "unknown" : "unavailable");
    const fixed = saved.fixedReading;
    const fixedReading = kind==="unavailable" && (fixed?.kind==="source" || (fixed?.kind==="document" && hasDocumentOpener)) ? fixed : undefined;
    return {kind,message:saved.error,retry:saved.retry,fixedReading};
  }
  if (saved.presence==="empty") return {kind:"empty"};
  if (saved.presence==="no_place") return {kind:"not-saved"};
  if (saved.target || (saved.document && hasDocumentOpener)) return {kind:"ready"};
  if (saved.document) return {kind:"unknown",message:"固定文档阅读入口未就绪，已保存的位置保留。"};
  return {kind:"unknown",message:"无法确认已保存的阅读位置。",retry:true};
}
