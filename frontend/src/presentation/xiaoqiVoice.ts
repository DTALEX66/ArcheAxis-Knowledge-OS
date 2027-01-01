// All surfaces share the same local voice and the same playback slot. The
// native worker owns the model and speaker. Never fall back to a browser voice.
export type VoiceState = "preparing" | "playing" | "idle";
type Notify = (state: VoiceState, error?: string) => void;
type Run = { id: string; notify: Notify; stopped: boolean; release?: () => void };
let active: Run | undefined;
let previous = Promise.resolve();

export function* speechChunks(text: string) {
  let segment = "";
  let length = 0;
  for (const ch of text) {
    segment += ch;
    length++;
    if (length === 180 || (length >= 80 && /[。！？；，\n!?]/u.test(ch))) {
      if (segment.trim()) yield segment;
      segment = "";
      length = 0;
    }
  }
  if (segment.trim()) yield segment;
}

function stop(run: Run) {
  if (active !== run) return;
  active = undefined;
  run.stopped = true;
  if (run.release) run.release();
  else if (run.id) {
    void window.__TAURI__?.core?.invoke("stop_xiaoqi_voice", { id: run.id }).catch(() => {});
  }
  run.notify("idle");
}

if(typeof window!=="undefined")window.addEventListener("archeaxis-model-configuration-saved",()=>{if(active)stop(active);});

function play(run: Run, data: unknown) {
  if (!(data instanceof ArrayBuffer) || data.byteLength <= 44 || data.byteLength > 5760044) {
    throw new Error("invalid audio");
  }
  const audio = new Audio();
  const url = URL.createObjectURL(new Blob([data], { type: "audio/wav" }));
  return new Promise<void>((resolve, reject) => {
    let done = false;
    function finish(error?: unknown) {
      if (done) return;
      done = true;
      run.release = undefined;
      audio.onended = audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    }
    run.release = () => finish();
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error("playback"));
    try {
      audio.src = url;
      void audio.play().then(() => {
        if (!done && !run.stopped) run.notify("playing");
      }, finish);
    } catch (error) { finish(error); }
  });
}

function message(error: unknown) {
  switch (error) {
    case "xiaoqi_model_unavailable":
    case "xiaoqi_dependencies_unavailable":
      return "本机缺少知知语音组件，仍可阅读文字。";
    case "xiaoqi_unsupported_text":
      return "知知还不能完整朗读这段内容，请查看文字。";
    case "xiaoqi_voice_disabled": return "设置中已禁用语音合成，仍可阅读文字。";
    case "xiaoqi_voice_unbound": return "请先在设置中配置本机语音合成。";
    case "xiaoqi_configuration_unavailable":
    case "xiaoqi_configuration_changed": return "语音设置未能确认或已变化，请重新开始。";
    case "xiaoqi_busy": return "上一次朗读正在停止，请稍后重试。";
    case "xiaoqi_timeout": return "准备语音超时，请重试。";
    default: return "本次朗读未完成，文字已保留。";
  }
}

export function isAudibleOriginalMedia(element: EventTarget | null): element is HTMLMediaElement {
  return element instanceof HTMLMediaElement &&
    !element.paused && !element.ended && !element.muted && element.volume > 0;
}

function originalAudioPlaying() {
  return Array.from(document.querySelectorAll("audio, video")).some(isAudibleOriginalMedia);
}
const originalAudioMessage = "正在播放原声。暂停原声后可使用知知朗读。";

export function readWithXiaoqi(text: string, notify: Notify): () => void {
  if (active) stop(active);
  if (originalAudioPlaying()) {
    notify("idle", originalAudioMessage);
    return () => {};
  }
  const run: Run = { id: "", notify, stopped: false };
  active = run;
  notify("preparing");
  previous = previous.then(async () => {
    if (run.stopped) return;
    const invoke = window.__TAURI__?.core?.invoke;
    let error: string | undefined;
    try {
      if (!invoke) error = "请在星环桌面端使用知知朗读。";
      else for (const chunk of speechChunks(text)) {
        if (run.stopped) break;
        run.id = crypto.randomUUID();
        run.notify("preparing");
        const bytes = await invoke("xiaoqi_voice", { id: run.id, text: chunk });
        run.id = "";
        if (run.stopped) break;
        if (originalAudioPlaying()) { error = originalAudioMessage; break; }
        await play(run, bytes);
      }
    } catch (reason) {
      error = message(reason);
    } finally {
      if (active === run) {
        active = undefined;
        notify("idle", error);
      }
    }
  });
  return () => stop(run);
}
