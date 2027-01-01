import { memo, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Ellipsis, PanelLeft, PanelLeftOpen, Sparkles } from "lucide-react";
type FeedbackPhase = "rest" | "working" | "confirmed" | "attention" | "nearby";
type Cue = { kind: "panel"; expanded: boolean } | { kind: "feedback"; phase: FeedbackPhase };
import "./MotionCue.css";

const icons = { rest: Sparkles, working: Ellipsis, attention: CircleAlert, confirmed: Check, nearby: Sparkles };
const staticMedia = "(prefers-reduced-motion: reduce), (forced-colors: active)";

/** The same local SVG conveys state in the webview and in the browser.
 * Only visible cues animate. A missing observer or motion preference is safe. */
export const MotionCue = memo(function MotionCue(props: Cue) {
  const el = useRef<HTMLSpanElement>(null);
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    const host = el.current;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
    if (!host || typeof IntersectionObserver === "undefined" || typeof window.matchMedia !== "function"
      || nav.connection?.saveData || (nav.deviceMemory ?? 8) <= 2
      || (nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 2)) return;
    const media = window.matchMedia(staticMedia);
    let visible = false;
    const sync = () => setMotion(visible && !media.matches && !document.hidden);
    const observer = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1]?.isIntersecting ?? false;
      sync();
    });
    observer.observe(host);
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const Icon = props.kind === "panel" ? props.expanded ? PanelLeftOpen : PanelLeft : icons[props.phase];
  return <span ref={el} className="aaos-motion-cue" aria-hidden="true" data-cue={props.kind}
    data-motion={motion ? "on" : "off"} data-state={props.kind === "panel" ? String(props.expanded) : props.phase}>
    <Icon size={16} strokeWidth={1.85} />
  </span>;
});
