import { Rive, RuntimeLoader } from "@rive-app/canvas-lite";
import wasm from "@rive-app/canvas-lite/rive.wasm?url";
import file from "../assets/motion/aaos-feedback.riv?url";

// Both files are build assets. Under no circumstances fall back to a public CDN.
RuntimeLoader.setWasmUrl(wasm);
RuntimeLoader.setWasmFallbackUrl(null);
RuntimeLoader.setWasmThreadsUrl(null);

export type FeedbackPhase = "rest" | "working" | "confirmed" | "attention" | "nearby";
export type Cue = { kind: "panel"; expanded: boolean } | { kind: "feedback"; phase: FeedbackPhase };
export type Player = { sync: (cue: Cue) => void; dispose: () => void };
const phases: Record<FeedbackPhase, number> = {
  rest: 0, working: 1, confirmed: 2, attention: 3, nearby: 4,
};

/** The view model only receives presentation state, never content or commands. */
export function mountFeedback(canvas: HTMLCanvasElement, initial: Cue, failed: () => void): Player {
  let latest = initial;
  let disposed = false;
  let loaded = false;
  function update() {
    if (!loaded || disposed) return;
    const model = player.viewModelInstance;
    if (latest.kind === "panel") {
      const input = model?.boolean("expanded");
      if (!input) return failed();
      input.value = latest.expanded;
    } else {
      const input = model?.number("phase");
      if (!input) return failed();
      input.value = phases[latest.phase];
    }
  }
  const panel = initial.kind === "panel";
  const player = new Rive({
    canvas, src: file, artboard: panel ? "AAOS Panel" : "AAOS Feedback",
    stateMachine: panel ? "State Machine 1" : "Feedback states",
    autoplay: true, autoBind: true, shouldDisableRiveListeners: true,
    shouldDisableGamepad: true, enableRiveAssetCDN: false,
    onLoad() {
      if (disposed) return;
      loaded = true;
      update();
      if (!disposed) canvas.dataset.ready = "true";
    },
    onLoadError() { if (!disposed) failed(); },
  });
  return {
    sync(cue) { latest = cue; update(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      player.cleanup();
    },
  };
}
