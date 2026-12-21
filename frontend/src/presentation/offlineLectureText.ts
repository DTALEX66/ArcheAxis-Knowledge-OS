import { sameValue } from "./exchangeProof";
import type { ImportedTextSlide } from "./importedCourse";

// This literal paragraph is stored in the existing OpenMAIC canvas format.
export function lecturePage(content:string) {
  return { elements:[{id:"body", type:"text", left:48, top:48, width:900, height:460,
    rotate:0, defaultFontName:"Microsoft YaHei", defaultColor:"#222222", content}],
    background:{type:"solid",color:"#ffffff"} };
}

// Only the locally authored single text run can leave the fixed canvas.
// Decode exactly one layer, preserving literal entities, blank lines and spacing.
export function lectureText(frame:Record<string,unknown>, slide:ImportedTextSlide, id:unknown) {
  if (typeof id !== "string" || frame.schema !== "archeaxis.openmaic-scene-build/v1"
    || frame.request_id !== "request_"+id || frame.scene_id !== "slide_"+id || frame.stage_id !== "stage_"+id
    || slide.elements.length !== 1) return;
  const content = slide.elements[0].content;
  const page = lecturePage(content);
  if (/[<>]|&(?!(?:amp|lt|gt);)/.test(content) || !sameValue(page,frame.content)
    || !sameValue(page.elements,slide.elements) || !sameValue(page.background,slide.background)) return;
  return content.replaceAll("&lt;","<").replaceAll("&gt;",">").replaceAll("&amp;","&");
}
