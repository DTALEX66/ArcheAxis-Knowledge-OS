import { describe, expect, it } from "vitest";
import { hasOpenMaicInteractiveScene, parseOpenMaicArchiveV2, parseOpenMaicCourseV2,
  parseOpenMaicPngArchive, parseOpenMaicPosterArchive, parseOpenMaicSliderArchive } from "./openmaicCourseV2";
import { openMaic13Fixture } from "../test/fixtures/openmaicV2";
import donorSliderSource from "../../../services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/e2e/fixtures/interactive-state.ts?raw";

const path = "media/asset-1.png";
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function fixture() {
  const root = openMaic13Fixture(), [slide] = root.scenes;
  if (!("canvas" in slide.content)) throw new Error("expected text slide fixture");
  const image = { id: "image-1", type: "image", src: "https://example.invalid/opaque-key", left: 64, top: 144,
    width: 280, height: 280, rotate: 0, fixedRatio: true };
  const metadata = { type: "generated", sourceRef: image.src, mimeType: "image/png", size: 86, prompt: "opaque" };
  const elements = [image, ...slide.content.canvas.elements];
  const model = { ...root, scenes: [
    { ...slide, content: { ...slide.content, canvas: { ...slide.content.canvas, elements } } },
  ], mediaIndex: { [path]: metadata } };
  return { model, image, metadata, elements };
}

describe("OpenMAIC archive PNG manifest", () => {
  it.each(["generated", "image"])("binds a stock %s entry as an opaque key and preserves paint order", kind => {
    const { model, metadata } = fixture();
    metadata.type = kind;
    const raw = encode(model), parsed = parseOpenMaicPngArchive(raw);
    expect(parsed.memberPath).toBe(path);
    expect(parsed.declaredBytes).toBe(86);
    expect(parsed.image).toEqual({ id: "image-1", index: 0, left: 64, top: 144, width: 280, height: 280, rotate: 0 });
    expect(parsed.draft.scenes[0].slide?.elements.map(element => element.id)).toEqual(["text1"]);
    expect(JSON.stringify(parsed)).not.toContain(metadata.sourceRef);
    expect(raw).toEqual(encode(model));
    expect(() => parseOpenMaicCourseV2(raw)).toThrow();
  });

  it("rejects mismatched bindings and all but one safe named PNG member", () => {
    const { model, metadata, image, elements } = fixture();
    expect(() => parseOpenMaicPngArchive(encode({ ...model, mediaIndex: { ["../asset-1.png"]: metadata } }))).toThrow();
    expect(() => parseOpenMaicPngArchive(encode({ ...model, mediaIndex: { ...model.mediaIndex, "media/asset-2.png": metadata } }))).toThrow();
    metadata.sourceRef = "other-reference";
    expect(() => parseOpenMaicPngArchive(encode(model))).toThrow();
    metadata.sourceRef = image.src;
    metadata.size = 86.5;
    expect(() => parseOpenMaicPngArchive(encode(model))).toThrow();
    metadata.size = 86;
    image.id = elements[1].id;
    expect(() => parseOpenMaicPngArchive(encode(model))).toThrow();
  });
});

function mixedFixture() {
  const { model: single, elements } = fixture();
  const [slide] = single.scenes;
  const videoPath = "media/asset-2.mp4";
  const ref = "legacy_video_1";
  const video = { id: "video-1", type: "video", src: ref, mediaRef: ref, autoplay: false, ext: "mp4",
    left: 420, top: 144, width: 384, height: 256, rotate: 0 };
  const action = { id: "play-1", type: "play_video", elementId: video.id };
  const second = { ...slide, order: 2, content: { ...slide.content, canvas: { ...slide.content.canvas,
    elements: [...elements, video] } }, actions: [action] };
  const videoIndex = { type: "generated", sourceRef: ref, mimeType: "video/mp4", size: 2053, prompt: "" };
  const model = { ...single, scenes: [slide, second, { ...openMaic13Fixture().scenes[1], order: 6 }],
    mediaIndex: { ...single.mediaIndex, [videoPath]: videoIndex } };
  return { model, video, videoPath, videoIndex, action, second };
}

describe("OpenMAIC archive v2 media manifest", () => {
  it("binds shared PNG once, preserves sparse scene and paint order, and keeps manual video actions and quizzes", () => {
    const { model, action, second, videoPath } = mixedFixture();
    second.actions.push({ ...action, id: "replay-2" });
    const parsed = parseOpenMaicArchiveV2(encode(model));
    expect(parsed.members).toEqual([
      { memberPath: path, mimeType: "image/png", declaredBytes: 86 },
      { memberPath: videoPath, mimeType: "video/mp4", declaredBytes: 2053 },
    ]);
    expect(parsed.draft.scenes.map(scene => [scene.order, scene.kind, scene.questions.length]))
      .toEqual([[0, "slide", 0], [2, "slide", 0], [6, "quiz", 1]]);
    expect(parsed.scenes.map(scene => [scene.order, scene.placements.map(p => [p.type, p.memberPath, p.index]), scene.videoActions]))
      .toEqual([[0, [["image", path, 0]], []], [2, [["image", path, 0], ["video", videoPath, 2]], ["video-1", "video-1"]], [6, [], []]]);
    expect(parsed.draft.scenes[1].slide?.elements.map(element => element.id)).toEqual(["text1"]);
    expect(JSON.stringify(parsed)).not.toContain("legacy_video_1");
    expect(() => parseOpenMaicPngArchive(encode(model))).toThrow();
  });

  it("accepts an explicitly bound video without an action for manual playback", () => {
    const { model, second, video } = mixedFixture();
    second.actions = [];
    video.autoplay = true;
    expect(parseOpenMaicArchiveV2(encode(model)).scenes[1]).toMatchObject({ order: 2, videoActions: [] });
  });

  it("rejects ambiguous source refs, archive names, or executable action shapes", () => {
    const { model, action, video, videoIndex } = mixedFixture();
    expect(() => parseOpenMaicArchiveV2(encode({ ...model, mediaIndex: { ...model.mediaIndex, "media/asset-3.mp4": videoIndex } }))).toThrow();
    expect(() => parseOpenMaicArchiveV2(encode({ ...model, mediaIndex: { ...model.mediaIndex, "../asset-3.png": videoIndex } }))).toThrow();
    const ref = video.mediaRef;
    video.mediaRef = "different";
    expect(() => parseOpenMaicArchiveV2(encode(model))).toThrow();
    video.mediaRef = ref;
    action.elementId = "image-1";
    expect(() => parseOpenMaicArchiveV2(encode(model))).toThrow();
  });
});

function stockSlider() {
  const { model } = fixture();
  const html = donorSliderSource.replaceAll("\r\n", "\n").split("const INTERACTIVE_HTML = " + String.fromCharCode(96))[1]
    .split(String.fromCharCode(96) + ";")[0];
  const scene = { type: "interactive", title: "Slider experiment", order: 2, actions: [], whiteboards: [],
    content: { type: "interactive", url: "", html } };
  return { model: { ...model, scenes: [...model.scenes, scene] }, scene };
}

describe("OpenMAIC archive v3 native slider", () => {
  it("projects exact donor stock slider without storing executable HTML and leaves earlier readers unchanged", async () => {
    const { model } = stockSlider(), bytes = encode(model);
    expect(hasOpenMaicInteractiveScene(bytes)).toBe(true);
    expect(hasOpenMaicInteractiveScene(encode(fixture().model))).toBe(false);
    expect(() => parseOpenMaicArchiveV2(bytes)).toThrow();
    const result = await parseOpenMaicSliderArchive(bytes);
    expect(result.sliders).toEqual([{ order: 2, htmlSha256: "ea1caf198bab5cf3aeed7432a8b72d00209a5f2b3ea016bbb84de4ea20826767",
      min: 0, max: 10, initial: 1 }]);
    expect(result.draft.scenes[1]).toEqual({ title: "Slider experiment", order: 2, kind: "interactive", questions: [] });
    expect(result.members).toEqual([{ memberPath: path, mimeType: "image/png", declaredBytes: 86 }]);
    expect(JSON.stringify(result)).not.toMatch(/<script>|oninput|data-maic-observation|validation/);
  });

  it("rejects a changed slider program or a remote interactive URL", async () => {
    const { model, scene } = stockSlider(), { html } = scene.content;
    scene.content.html = html.replace("max=\"10\"", "max=\"99\"");
    await expect(parseOpenMaicSliderArchive(encode(model))).rejects.toThrow();
    scene.content.html = html;
    scene.content.url = "https://example.invalid";
    await expect(parseOpenMaicSliderArchive(encode(model))).rejects.toThrow();
  });
});

describe("OpenMAIC generated-video poster archive", () => {
  const posterPath = "media/asset-3.jpg";
  const posterRef = "ast_fixture_poster";
  const posterIndex = { type: "generated", sourceRef: posterRef, mimeType: "image/jpeg", size: 260, prompt: "" };

  it("uses the exact indexed poster while allowing a legacy JPEG sibling of the same MP4", () => {
    const { model, video, videoPath } = mixedFixture();
    Object.assign(video, { poster: posterRef });
    const raw = { ...model, stage: { ...model.stage, videoManifest: {
      gen_vid_original: { type: "video", prompt: "Inert recipe", aspectRatio: "16:9" },
    }}, mediaIndex: { ...model.mediaIndex, [posterPath]: posterIndex } };
    const image = parseOpenMaicPosterArchive(encode(raw));
    expect(image.scenes[1].placements[1]).toMatchObject({ type: "video", memberPath: videoPath, posterMemberPath: posterPath });
    expect(image.posterSiblings).toEqual([{ videoMemberPath: videoPath, memberPath: "media/asset-2.poster.jpg" }]);
    expect(image.members).toContainEqual({ memberPath: posterPath, mimeType: "image/jpeg", declaredBytes: 260 });
    expect(image.scenes[1].videoActions).toEqual(["video-1"]);
    expect(JSON.stringify(image)).not.toMatch(/gen_vid_original|Inert recipe|ast_fixture_poster/);
    expect(() => parseOpenMaicArchiveV2(encode(raw))).toThrow();
  });

  it("leaves legacy sibling selection to archive custody when the manifest has no indexed poster", () => {
    const { model, videoPath } = mixedFixture();
    const actual = parseOpenMaicPosterArchive(encode(model));
    expect(actual.scenes[1].placements[1]).not.toHaveProperty("posterMemberPath");
    expect(actual.posterSiblings).toEqual([{ videoMemberPath: videoPath, memberPath: "media/asset-2.poster.jpg" }]);
  });

  it("rejects foreign poster references and a spoofed PNG indexed as JPEG", () => {
    const { model, video } = mixedFixture();
    Object.assign(video, { poster: "https://example.invalid/no-poster" });
    expect(() => parseOpenMaicPosterArchive(encode(model))).toThrow();
    Object.assign(video, { poster: posterRef });
    expect(() => parseOpenMaicPosterArchive(encode({ ...model,
      mediaIndex: { ...model.mediaIndex, [posterPath]: { ...posterIndex, mimeType: "image/png" } },
    }))).toThrow();
  });
});
