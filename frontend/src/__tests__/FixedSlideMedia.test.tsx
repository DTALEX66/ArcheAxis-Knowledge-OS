import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FixedVideoPlayer } from "../components/FixedSlideMedia";
import { sha256 } from "../presentation/exchangeProof";
import { readFixedSlidePoster, type SavedSlideMedia } from "../presentation/fixedSlideMedia";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

const jpeg = "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYyLjI4LjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABNAAEBAAAAAAAAAAAAAAAAAAAABwEBAQEAAAAAAAAAAAAAAAAAAAUHEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAQABgAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AjgDf0oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/9k=";
const mp4 = btoa(String.fromCharCode(0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0));

async function original(source_id: string, content_base64: string, media_type: string) {
  const sha = await sha256(Uint8Array.from(atob(content_base64), char => char.charCodeAt(0)));
  const pin = { source_id, sha256: sha };
  return { pin, response: { ...pin, content_base64, media_type, name: source_id } };
}

afterEach(() => {
  bridge.call.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("checks the exact JPEG original and rejects a mislabeled source, a digest mismatch or malformed bytes", async () => {
  const valid = await original("poster.jpg", jpeg, "image/jpeg");
  const signal = new AbortController().signal;
  bridge.call.mockResolvedValueOnce(valid.response)
    .mockResolvedValueOnce({ ...valid.response, media_type: "image/png" })
    .mockResolvedValueOnce({ ...valid.response, sha256: "0".repeat(64) });
  const blob = await readFixedSlidePoster(valid.pin, signal);
  expect(blob.type).toBe("image/jpeg");
  expect(blob.size).toBe(260);
  await expect(readFixedSlidePoster(valid.pin, signal)).rejects.toThrow();
  await expect(readFixedSlidePoster(valid.pin, signal)).rejects.toThrow();
  const malformed = await original("malformed.jpg", mp4, "image/jpeg");
  bridge.call.mockResolvedValueOnce(malformed.response);
  await expect(readFixedSlidePoster(malformed.pin, signal)).rejects.toThrow();
});

it("uses a separately verified Blob as the native poster, releases it, and leaves playback manual", async () => {
  const [clip, poster] = await Promise.all([original("clip.mp4", mp4, "video/mp4"), original("poster.jpg", jpeg, "image/jpeg")]);
  const request = vi.fn(async (_: string, { source_id }: {source_id: string}) => {
    if (source_id === clip.pin.source_id) return clip.response;
    if (source_id === poster.pin.source_id) return poster.response;
    throw new Error("missing fixed source");
  });
  bridge.call.mockImplementation(request);
  const createObjectURL = vi.fn((blob: Blob) => blob.type === "image/jpeg" ? "blob:jpeg-poster" : "blob:mp4-video");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const media: SavedSlideMedia = { type: "video", id: "v", left: 0, top: 0, width: 100, height: 100,
    rotate: 0, source: clip.pin, poster: poster.pin };
  const finish = vi.fn();
  const player = (value: SavedSlideMedia) => <FixedVideoPlayer media={value} playback={{ disabled: false, finish }} renderSlide={node => node} />;
  const view = render(player(media));
  const video = await screen.findByLabelText<HTMLVideoElement>("课件中的本地视频");
  await waitFor(() => expect(video).toHaveAttribute("poster", "blob:jpeg-poster"));
  expect(video).toHaveAttribute("src", "blob:mp4-video");
  expect(video).not.toHaveAttribute("autoplay");
  expect(play).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledWith("source_original", { source_id: poster.pin.source_id });
  const start = screen.getByRole("button", { name: "播放本地视频" });
  expect(start).toBeDisabled();
  Object.defineProperty(video, "readyState", { value: HTMLMediaElement.HAVE_FUTURE_DATA });
  fireEvent.canPlay(video);
  fireEvent.click(start);
  expect(play).toHaveBeenCalledOnce();
  view.rerender(player({ ...media, poster: { ...poster.pin, source_id: "missing" } }));
  const nextVideo = await screen.findByLabelText<HTMLVideoElement>("课件中的本地视频");
  expect(nextVideo).not.toHaveAttribute("poster");
  expect(nextVideo).toHaveAttribute("src", "blob:mp4-video");
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:jpeg-poster");
  expect(play).toHaveBeenCalledOnce();
  view.unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:mp4-video");
});
