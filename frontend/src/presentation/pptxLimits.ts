// Mirror the bounded Office text worker and the separate course importers.
// The original-file import has its own 64 MiB limit and never truncates a deck.
export const PPTX_COURSE_MAX_BYTES = 8 * 1024 * 1024;
export const PPTX_TEXT_MAX_SLIDES = 80;
export const PPTX_VISUAL_MAX_SLIDES = 64;
const OFFICE_TEXT_MAX_BYTES = 16 * 1024 * 1024;

export const pptxCourseGuide = `每份不超过 ${PPTX_COURSE_MAX_BYTES / 1024 ** 2} MiB，文本课件最多 ${PPTX_TEXT_MAX_SLIDES} 页，视觉课件最多 ${PPTX_VISUAL_MAX_SLIDES} 页。`;
const splitCopy = "请保留完整原件，在演示软件中按页另存副本，标明页码范围后逐份导入。";
export const pptxCourseSizeNotice = "这份 PPTX 超过课堂文件上限，未读取或保存。" + pptxCourseGuide + splitCopy;
export const pptxCoursePageNotice = `文本课件超过 ${PPTX_TEXT_MAX_SLIDES} 页。` + splitCopy;

export function pptxOriginalAdvice(name: string, bytes: number) {
  if (!/\.pptx$/i.test(name) || bytes <= OFFICE_TEXT_MAX_BYTES) return null;
  return `这份 PPTX 超过整份文字提取的 ${OFFICE_TEXT_MAX_BYTES / 1024 ** 2} MiB 上限。` + splitCopy
    + "如需导入课堂，" + pptxCourseGuide;
}
