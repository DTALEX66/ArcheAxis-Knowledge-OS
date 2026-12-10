import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { readFixedNarration, readFixedSlideMedia, readFixedSlidePoster, type FixedSlideSource, type NarrationMime, type SavedSlideMedia } from "../presentation/fixedSlideMedia";
import type { VisualPptxImage, VisualPptxPlayback } from "../presentation/visualPptxCourse";

function useFixedSlideBlob<T>(media: T | undefined, read: (item: T, signal: AbortSignal) => Promise<Blob>) {
  const [loaded, setLoaded] = useState<{ media: T; preview: { url: string; release: () => void } | null }>();
  const preview = loaded?.media === media ? loaded?.preview : undefined;
  useEffect(() => {
    if (media === undefined) return;
    const controller = new AbortController();
    let url: string | undefined;
    const release = () => {
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    };
    void read(media, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setLoaded({ media, preview: { url, release } });
    }).catch(() => { if (!controller.signal.aborted) setLoaded({ media, preview: null }); });
    return () => { controller.abort(); release(); };
  }, [media, read]);
  return { preview, unavailable: () => {
    if (media === undefined) return;
    preview?.release();
    setLoaded({ media, preview: null });
  } };
}

export function FixedSlideImage({ image, style, focused }: { image: SavedSlideMedia; style: CSSProperties; focused?: boolean }) {
  const { preview, unavailable } = useFixedSlideBlob(image, readFixedSlideMedia);
  return <div style={{ ...style, position: "absolute" }} data-focused={focused || undefined}>
    {preview ? <img src={preview.url} alt="课件中的本地图片" draggable={false}
      style={{ display: "block", width: "100%", height: "100%" }}
      onError={unavailable} /> :
      <span role="status">{preview === null ? "本地图片不可用" : "正在核对本地图片…"}</span>}
  </div>;
}

async function savedBlob(blob: Blob) {
  return blob;
}

export function FixedPptxImage({ placement, blob, style }: {
  placement: VisualPptxImage; blob: Blob | undefined; style: CSSProperties;
}) {
  const { preview, unavailable } = useFixedSlideBlob(blob, savedBlob);
  const { crop, flip_h, flip_v } = placement;
  const sx = crop ? (crop.right - crop.left) / 100 : 1;
  const sy = crop ? (crop.bottom - crop.top) / 100 : 1;
  return <div style={{ ...style, position: "absolute", overflow: "hidden" }}>
    {preview ? <div style={{ position: "absolute", inset: 0, transform: `scale(${flip_h ? -1 : 1}, ${flip_v ? -1 : 1})` }}>
      <img src={preview.url} alt="PowerPoint 内嵌图片" draggable={false} onError={unavailable}
        style={{ position: "absolute", maxWidth: "none", maxHeight: "none",
          left: `${-(crop?.left ?? 0) / sx}%`, top: `${-(crop?.top ?? 0) / sy}%`,
          width: `${100 / sx}%`, height: `${100 / sy}%` }} />
    </div> : <span role="status">{blob && preview !== null ? "正在显示内嵌图片…" : "内嵌图片不可用"}</span>}
  </div>;
}

export type VideoOutcome = "ended" | "skipped";

export function FixedPptxPlayback({ kind, blob, poster, style }: {
  kind: VisualPptxPlayback["kind"]; blob: Blob | undefined; poster?: Blob; style: CSSProperties;
}) {
  const { preview, unavailable } = useFixedSlideBlob(blob, savedBlob);
  const { preview: cover } = useFixedSlideBlob(poster, savedBlob);
  const player = useRef<HTMLMediaElement | null>(null);
  const bind = useCallback((element: HTMLMediaElement | null) => { player.current = element; }, []);
  useEffect(() => {
    const element = player.current;
    const pause = () => { if (element && !element.paused) element.pause(); };
    window.addEventListener("pagehide", pause);
    return () => { window.removeEventListener("pagehide", pause); pause(); };
  }, [preview]);
  const name = kind === "video" ? "PowerPoint 内嵌视频" : "PowerPoint 内嵌音频";
  const attributes = { ref: bind, controls: true, preload: "metadata", "aria-label": name, onError: unavailable };
  return <div style={{ ...style, position: "absolute" }}>
    {preview ? kind === "video"
      ? <video {...attributes} src={preview.url} poster={cover?.url} playsInline
        style={{ display: "block", width: "100%", height: "100%" }} />
      : <audio {...attributes} src={preview.url} style={{ display: "block", width: "100%", minWidth: 72 }} />
      : <span role="status">{blob && preview !== null ? `正在读取${name}…` : `${name}无法播放，请查看原件。`}</span>}
  </div>;
}

export function FixedVideoPlayer({ media, playback, renderSlide }: {
  media: SavedSlideMedia; playback: { outcome?: VideoOutcome; disabled: boolean; finish: (outcome: VideoOutcome) => void }; renderSlide: (player: ReactNode) => ReactNode;
}) {
  const { preview, unavailable } = useFixedSlideBlob(media, readFixedSlideMedia);
  const { preview: poster } = useFixedSlideBlob(media.poster, readFixedSlidePoster);
  const video = useRef<HTMLVideoElement>(null);
  const attempt = useRef<"idle" | "active" | "ended">("idle");
  const [ready, setReady] = useState(false), [active, setActive] = useState(false);
  useEffect(() => {
    const player = video.current;
    const stop = () => {
      attempt.current = "idle";
      if (player && !player.paused) player.pause();
      player?.removeAttribute("src");
    };
    window.addEventListener("pagehide", stop);
    return () => { window.removeEventListener("pagehide", stop); stop(); };
  }, [preview]);
  function failed() {
    if (attempt.current === "ended") return;
    attempt.current = "idle";
    setActive(false);
    unavailable();
  }
  async function play() {
    const player = video.current;
    if (!player || !ready || player.readyState < HTMLMediaElement.HAVE_FUTURE_DATA || attempt.current !== "idle") return;
    attempt.current = "active";
    setActive(true);
    try { await player.play(); }
    catch { if (video.current === player && attempt.current === "active") failed(); }
  }
  return <>
    {renderSlide(preview ? <video ref={video} src={preview.url} poster={poster?.url} aria-label="课件中的本地视频" playsInline preload="auto"
      style={{ display: "block", width: "100%", height: "100%" }}
      onCanPlay={() => setReady(true)} onError={failed} onEnded={event => {
        if (attempt.current !== "active" || !event.currentTarget.ended) return;
        attempt.current = "ended";
        setActive(false);
        playback.finish("ended");
      }} /> : <span role="status">{preview === null ? "本地视频不可用" : "正在核对本地视频…"}</span>)}
    {!playback.outcome && <>
      {preview && !active && <button type="button" disabled={!ready || playback.disabled} onClick={() => void play()}>播放本地视频</button>}
      <button type="button" disabled={playback.disabled} onClick={() => playback.finish("skipped")}>
        {active ? "退出本次视频播放" : "跳过本次视频"}
      </button>
    </>}
  </>;
}

export function FixedNarrationPlayer({ source, text, mime = "audio/wav", resumeAtMs = 0, playerRef }: {
  source: FixedSlideSource; text: string; mime?: NarrationMime; resumeAtMs?: number; playerRef?: RefObject<HTMLAudioElement>;
}) {
  const read = useCallback((item: FixedSlideSource, signal: AbortSignal) => readFixedNarration(item, signal, mime), [mime]);
  const { preview, unavailable } = useFixedSlideBlob(source, read);
  const localSound = useRef<HTMLAudioElement>(null);
  const sound = playerRef ?? localSound;
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    const playback = sound.current;
    const pause = () => { if (playback && !playback.paused) playback.pause(); };
    const cleanup = () => { pause(); playback?.removeAttribute("src"); };
    window.addEventListener("pagehide", pause);
    return () => { window.removeEventListener("pagehide", pause); cleanup(); };
  }, [preview, sound]);
  return <section aria-label="固定课堂讲解">
    <p>{text}</p>
    {preview ? <audio ref={sound} controls src={preview.url} preload="metadata" aria-label="课件中的本地讲解语音"
      onLoadedMetadata={event => {
        const player = event.currentTarget;
        if (resumeAtMs > 0 && Number.isFinite(player.duration)) player.currentTime = Math.min(resumeAtMs / 1000, player.duration);
      }}
      onPlay={() => setFinished(false)} onError={unavailable}
      onEnded={event => { if (event.currentTarget.ended) setFinished(true); }} /> :
      <p role="status">{preview === null ? "本地讲解语音不可用，仍可阅读文字。" : "正在核对本地讲解语音…"}</p>}
    {preview && finished ? <p role="status">本地讲解语音已播放完毕。</p> : null}
  </section>;
}
