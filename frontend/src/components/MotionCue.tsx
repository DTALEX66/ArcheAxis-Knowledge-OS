import { memo, useEffect, useRef } from "react";
import { Check, CircleAlert, Ellipsis, PanelLeft, PanelLeftOpen, Sparkles } from "lucide-react";
import type { Cue, Player } from "./riveFeedback";
import "./MotionCue.css";

const icons = { rest: Sparkles, working: Ellipsis, attention: CircleAlert, confirmed: Check, nearby: Sparkles };
const staticMedia = "(prefers-reduced-motion: reduce), (forced-colors: active)";

/** A decorative, non-interactive supplement to the existing status or button.
 * The desktop webview's current CSP prohibits WebAssembly. Keep the SVG in that
 * host, on constrained devices and on every load failure. */
export const MotionCue = memo(function MotionCue(props: Cue) {
  const el = useRef<HTMLSpanElement>(null);
  const latest = useRef(props);
  const instance = useRef<Player | null>(null);
  useEffect(() => {
    latest.current = props;
    instance.current?.sync(props);
  }, [props]);
  useEffect(() => {
    const host = el.current;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
    if (!host || "__TAURI_INTERNALS__" in window || typeof WebAssembly === "undefined"
      || typeof IntersectionObserver === "undefined" || typeof window.matchMedia !== "function"
      || nav.connection?.saveData || (nav.deviceMemory ?? 8) <= 2
      || (nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 2)) return;
    const media = window.matchMedia(staticMedia);
    let visible = false;
    let closed = false;
    let canvas: HTMLCanvasElement | null = null;
    let unavailable = false;
    function stop() {
      const player = instance.current;
      instance.current = null;
      canvas?.remove();
      canvas = null;
      player?.dispose();
    }
    function reconcile() {
      if (closed || unavailable || !visible || media.matches || document.hidden) return stop();
      if (canvas) return;
      const next = document.createElement("canvas");
      next.width = next.height = 64;
      canvas = next;
      function failed() {
        if (canvas !== next) return;
        unavailable = true;
        stop();
      }
      void import("./riveFeedback").then(({ mountFeedback }) => {
        if (canvas !== next || closed) return;
        const player = mountFeedback(next, latest.current, failed);
        if (canvas !== next) return player.dispose();
        instance.current = player;
        host?.appendChild(next);
      }).catch(failed);
    }
    const observer = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1]?.isIntersecting ?? false;
      reconcile();
    });
    observer.observe(host);
    media.addEventListener("change", reconcile);
    document.addEventListener("visibilitychange", reconcile);
    return () => {
      closed = true;
      observer.disconnect();
      media.removeEventListener("change", reconcile);
      document.removeEventListener("visibilitychange", reconcile);
      stop();
    };
  }, [props.kind]);

  const Icon = props.kind === "panel" ? props.expanded ? PanelLeftOpen : PanelLeft : icons[props.phase];
  return <span ref={el} className="aaos-motion-cue" aria-hidden="true" data-cue={props.kind}
    data-state={props.kind === "panel" ? String(props.expanded) : props.phase}><Icon size={16} /></span>;
});
