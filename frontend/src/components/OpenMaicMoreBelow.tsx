import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { visibleClientRect } from "../../../services/learning-providers/openmaic/vendor/classroom-1.7.1/lib/edit/visible-client-rect";
import { AaosButton } from "../design-system/AaosPrimitives";

// OpenMAIC v1.7.1 InteractiveMoreBelowCue and shouldShowGenUiMoreCue (MIT).
// Native content is already reflowed. Measure it directly in the existing
// scroller, without scaling text, executing HTML or accepting frame messages.
function remaining(stage: HTMLElement) {
  const visible = visibleClientRect(stage);
  const bottom = Math.min(visible.top + visible.height, window.innerHeight);
  const height = bottom - Math.max(0, visible.top);
  const distance = stage.getBoundingClientRect().bottom - bottom;
  return height > 72 && visible.width > 0 && distance > 8 ? Math.min(distance, height * 0.8) : 0;
}

export function OpenMaicMoreBelow() {
  const cue = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useLayoutEffect(() => {
    const stage = cue.current?.parentElement;
    if (!stage) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const visible = remaining(stage) > 0;
      if (!visible && cue.current?.contains(document.activeElement)) stage.focus({ preventScroll: true });
      setShow(visible);
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(update); };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(queue) : null;
    for (let el: HTMLElement | null = stage; el; el = el.parentElement) observer?.observe(el);
    window.addEventListener("scroll", queue, true);
    window.addEventListener("resize", queue);
    update();
    return () => {
      window.removeEventListener("scroll", queue, true);
      window.removeEventListener("resize", queue);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  function advance() {
    const stage = cue.current?.parentElement;
    if (!stage) return;
    const distance = remaining(stage);
    if (!distance) return;
    for (let el = stage.parentElement; el; el = el.parentElement) {
      if (/^(auto|scroll)$/.test(getComputedStyle(el).overflowY) && el.scrollHeight - el.clientHeight - el.scrollTop > 1) {
        el.scrollBy(0, distance);
        return;
      }
    }
    window.scrollBy(0, distance);
  }
  return <div ref={cue} className="tide-more-below">
    {show && <AaosButton onClick={advance}><ChevronDown aria-hidden size={16} />继续查看下方内容</AaosButton>}
  </div>;
}
