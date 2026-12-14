import { describe, expect, it } from "vitest";
import { parseOpenMaicCourse } from "../adapters/openmaicCourse";
import { localChoiceScore, referenceFeedback } from "../presentation/importedCourse";
import { fixtureBytes, openMaicFixture } from "../test/fixtures/openmaic";

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
describe("OpenMAIC fixed export → external unverified quiz candidate", () => {
  it("accepts the real manifest shape without invented scene IDs, preserving question and reference text", () => {
    const course = parseOpenMaicCourse(fixtureBytes());
    expect(course.title).toBe("证据与来源");
    expect(course.scenes[0].questions[0].question).toContain("<script>never()</script>");
    expect(course.scenes[0].questions[0].answer).toEqual(["source"]);
    expect(course.report).toContain("参考答案由外部课件提供，尚未核验。");
  });
  it.each([
    ["version", (v: any) => v.formatVersion = 2, "formatVersion"],
    ["unknown top field", (v: any) => v.future = true, "future"],
    ["slide canvas", (v: any) => v.scenes[0].type = "slide", "scenes[0].type"],
    ["mismatch", (v: any) => v.scenes[0].content.type = "slide", "content.type"],
    ["action", (v: any) => v.scenes[0].actions = [{ type: "speech" }], "actions"],
    ["whiteboard", (v: any) => v.scenes[0].whiteboards = [{}], "whiteboards"],
    ["media", (v: any) => v.mediaIndex = { a: {} }, "mediaIndex"],
    ["video", (v: any) => v.stage.videoManifest = { a: {} }, "videoManifest"],
    ["agents", (v: any) => v.scenes[0].multiAgent = { enabled: true, agentIndices: [] }, "multiAgent"],
    ["duplicate question", (v: any) => v.scenes[0].content.questions.push(v.scenes[0].content.questions[0]), "questions"],
    ["unknown question", (v: any) => v.scenes[0].content.questions[0].future = 1, "future"],
    ["unknown answer", (v: any) => v.scenes[0].content.questions[0].answer = ["missing"], "answer"],
    ["duplicate option", (v: any) => v.scenes[0].content.questions[0].options[1].value = "source", "options"],
    ["bad points", (v: any) => v.scenes[0].content.questions[0].points = -1, "points"],
  ])("refuses %s with a concrete JSON path instead of dropping it", (_label, mutate, path) => {
    const value = openMaicFixture(); mutate(value);
    expect(() => parseOpenMaicCourse(bytes(value))).toThrow(path as string);
  });
  it("preserves absent references and short answers without equating them with correctness or mastery", () => {
    const value: any = openMaicFixture();
    value.scenes[0].content.questions.push({ id: "q2", type: "short_answer", question: "解释", hasAnswer: false, commentPrompt: "not executed" });
    const question = parseOpenMaicCourse(bytes(value)).scenes[0].questions[1];
    expect(question.answer).toBeUndefined();
    expect(question.commentPrompt).toBe("not executed");
    expect(referenceFeedback(question, [])).toBe("no_reference");
    expect(referenceFeedback({ ...question, hasAnswer: true, answer: ["解释"] }, ["解释"])).toBe("review_required");
  });
  it("compares multiple-choice sets against provided references only; no partial answer turns correct", () => {
    const q: any = { ...parseOpenMaicCourse(fixtureBytes()).scenes[0].questions[0], type: "multiple", answer: ["source", "guess"] };
    expect(referenceFeedback(q, ["guess", "source"])).toBe("matches_reference");
    expect(referenceFeedback(q, ["source"])).toBe("differs_from_reference");
    expect(referenceFeedback(q, ["source", "source", "guess"])).toBe("invalid_response");
  });
  it("limits bytes, scene count and duplicate order; never truncates", () => {
    expect(() => parseOpenMaicCourse(new Uint8Array(256 * 1024 + 1))).toThrow("256 KiB");
    const value: any = openMaicFixture(); value.scenes = Array.from({ length: 65 }, (_, order) => ({ ...value.scenes[0], order }));
    expect(() => parseOpenMaicCourse(bytes(value))).toThrow("scenes");
    value.scenes = [value.scenes[0], value.scenes[0]];
    expect(() => parseOpenMaicCourse(bytes(value))).toThrow("order");
    expect(() => parseOpenMaicCourse(new Uint8Array([255]))).toThrow("UTF-8");
  });
});

describe("local OpenMAIC scoring never supplies a Core verification", () => {
  const q = parseOpenMaicCourse(fixtureBytes()).scenes[0].questions[0];
  it("uses the fixed points and exact option values, including unordered multiple choice", () => {
    expect(localChoiceScore(q, ["guess"])).toEqual({ earned: 0, possible: 2, correct: false });
    expect(localChoiceScore({ ...q, points: undefined }, ["source"])).toEqual({ earned: 1, possible: 1, correct: true });
    const multi = { ...q, type: "multiple" as const, answer: ["source", "guess"] };
    expect(localChoiceScore(multi, ["guess", "source"])?.earned).toBe(2);
    expect(localChoiceScore(multi, ["source"])?.earned).toBe(0);
    expect(localChoiceScore(multi, ["source", "source"])).toBeNull();
  });
  it.each(["single", "multiple"] as const)("keeps %s duplicate labels readable but never grades by hidden option IDs", type => {
    const input = openMaicFixture();
    const item = input.scenes[0].content.questions[0];
    item.type = type;
    item.options[1].label = item.options[0].label;
    if (type === "multiple") {
      item.options.push({ label: "另一项", value: "other" });
      item.answer.push("other");
    }
    const parsed = parseOpenMaicCourse(bytes(input)).scenes[0].questions[0];
    expect(parsed).toEqual(item);
    for (const id of ["source", "guess"]) {
      const selected = type === "multiple" ? [id, "other"] : [id];
      expect(localChoiceScore(parsed, selected)).toBeNull();
      expect(referenceFeedback(parsed, selected)).toBe("duplicate_labels");
    }
  });
  it("compares visible whitespace without folding case or changing the pinned labels", () => {
    const options = [{ value: "source", label: "A B" }, { value: "guess", label: " A  B " }];
    expect(localChoiceScore({ ...q, options }, ["source"])).toBeNull();
    expect(options[1].label).toBe(" A  B ");
    options[1].label = "a B";
    expect(localChoiceScore({ ...q, options }, ["source"])?.correct).toBe(true);
  });
  it("does not score missing, disabled, short, ambiguous or malformed answers", () => {
    for (const item of [{ ...q, answer: [] }, { ...q, hasAnswer: false }, { ...q, type: "short_answer" as const },
      { ...q, answer: ["原件"] }, { ...q, points: NaN }, { ...q, options: [q.options![0], q.options![0]] }]) {
      expect(localChoiceScore(item, ["source"])).toBeNull();
    }
    expect(localChoiceScore(q, ["原件"])).toBeNull();
    expect(localChoiceScore(q, [])).toBeNull();
  });
});
