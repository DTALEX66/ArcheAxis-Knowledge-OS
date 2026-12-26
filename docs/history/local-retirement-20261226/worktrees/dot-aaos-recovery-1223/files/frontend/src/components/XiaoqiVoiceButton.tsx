import { useLayoutEffect, useRef, useState } from "react";
import { isAudibleOriginalMedia, readWithXiaoqi, type VoiceState } from "../presentation/xiaoqiVoice";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";

export function XiaoqiVoiceButton({ text, scope, disabled = false }: {
  text: string; scope: string; disabled?: boolean;
}) {
  const working = useOptionalCoreWorkingState();
  const workspaceId = working?.server?.workspace_id;
  const restoreEpoch = working?.server?.restore_epoch;
  const [state, setState] = useState<VoiceState>("idle");
  const [error, setError] = useState("");
  const cancel = useRef<(() => void) | undefined>(undefined);
  const stop = () => cancel.current?.();

  useLayoutEffect(() => {
    setState("idle");
    setError("");
    return stop;
  }, [scope, text, disabled, workspaceId, restoreEpoch]);

  useLayoutEffect(() => {
    if (state === "idle") return;
    const hidden = () => { if (document.hidden) stop(); };
    window.addEventListener("hashchange", stop);
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hidden);
    const mediaChanged = (event: Event) => { if (isAudibleOriginalMedia(event.target)) stop(); };
    document.addEventListener("play", mediaChanged, true);
    document.addEventListener("volumechange", mediaChanged, true);
    return () => {
      window.removeEventListener("hashchange", stop);
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hidden);
      document.removeEventListener("play", mediaChanged, true);
      document.removeEventListener("volumechange", mediaChanged, true);
    };
  }, [state]);

  function toggle() {
    if (state !== "idle") return stop();
    cancel.current = readWithXiaoqi(text, (next, reason) => {
      setState(next);
      setError(reason ?? "");
    });
  }
  return <>
    <button type="button" disabled={disabled || !text.trim()} onClick={toggle}
      title={state === "preparing" ? "正在本机准备语音，点击停止" : undefined}>
      {state === "idle" ? "小栖朗读" : state === "preparing" ? "取消朗读" : "停止朗读"}
    </button>
    {error && <small role="status">{error}</small>}
  </>;
}
