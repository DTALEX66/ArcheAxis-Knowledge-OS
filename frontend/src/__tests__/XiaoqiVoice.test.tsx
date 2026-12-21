import { fireEvent, render, screen, waitFor, act, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { XiaoqiVoiceButton } from "../components/XiaoqiVoiceButton";
import { speechChunks } from "../presentation/xiaoqiVoice";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";

const invoke = vi.fn();
const pause = vi.fn();
const play = vi.fn();
const revoke = vi.fn();
const audio: HTMLAudioElement[] = [];
const bytes = () => new ArrayBuffer(48);
function button() { return screen.getByRole("button", { name: "小栖朗读" }); }

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(bytes());
  play.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  vi.stubGlobal("Audio", class {
    constructor() { audio.push(this as unknown as HTMLAudioElement); }
    play = play;
    pause = pause;
    removeAttribute = vi.fn();
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:synthetic";
    static revokeObjectURL = revoke;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  audio.length = 0;
});

it("sends only the selected text through one native voice and releases audio at the end", async () => {
  render(<XiaoqiVoiceButton text="潮位是十二厘米。" scope="course-v1" />);
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(button());
  await screen.findByText("停止朗读");
  expect(invoke).toHaveBeenCalledWith("xiaoqi_voice", { text: "潮位是十二厘米。", id: expect.any(String) });
  await act(async () => { audio[0].onended?.(new Event("ended")); });
  expect(revoke).toHaveBeenCalledWith("blob:synthetic");
  expect(button()).toBeEnabled();
});

it("discards late audio on a version change, including an identical line", async () => {
  let done!: (b: ArrayBuffer) => void;
  invoke.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
  const page = render(<XiaoqiVoiceButton text="同文" scope="v1" />);
  fireEvent.click(button());
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  page.rerender(<XiaoqiVoiceButton text="同文" scope="v2" />);
  expect(invoke).toHaveBeenLastCalledWith("stop_xiaoqi_voice", { id: invoke.mock.calls[0][1].id });
  await act(async () => { done(bytes()); });
  expect(play).not.toHaveBeenCalled();
  expect(button()).toBeEnabled();
});

it("has no simultaneous classroom and companion voices, and stops on leaving", async () => {
  render(<><XiaoqiVoiceButton text="讲课" scope="lesson" /><XiaoqiVoiceButton text="解答" scope="companion" /></>);
  fireEvent.click(screen.getAllByText("小栖朗读")[0]);
  await screen.findByText("停止朗读");
  fireEvent.click(button());
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  expect(pause).toHaveBeenCalledTimes(1);
  expect(invoke.mock.calls.map(([cmd, args]) => [cmd, args.text])).toEqual([
    ["xiaoqi_voice","讲课"],["xiaoqi_voice","解答"]
  ]);
  fireEvent(window, new Event("hashchange"));
  expect(revoke).toHaveBeenCalledTimes(2);
});

it("respects code points, emits all text, and does not fetch more chunks after stop", async () => {
  const text = "🪐潮".repeat(155) + "。";
  const parts = Array.from(speechChunks(text));
  expect(parts.join("")).toEqual(text);
  expect(parts.every(x => [...x].length <= 180)).toBe(true);
  render(<XiaoqiVoiceButton text={text} scope="lesson" />);
  fireEvent.click(button());
  fireEvent.click(await screen.findByText("停止朗读"));
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledTimes(1);
});

it("keeps the written answer when the voice pack is absent, without a browser fallback", async () => {
  invoke.mockRejectedValueOnce("xiaoqi_model_unavailable");
  render(<XiaoqiVoiceButton text="这是原文" scope="lesson" />);
  fireEvent.click(button());
  await screen.findByText(/本机缺少小栖语音组件/);
  expect(play).not.toHaveBeenCalled();
  expect(button()).toBeEnabled();
});

it("rejects malformed responses and cleans up audio on playback rejection", async () => {
  invoke.mockResolvedValueOnce("not audio");
  render(<XiaoqiVoiceButton text="文字" scope="lesson" />);
  fireEvent.click(button());
  await screen.findByText(/本次朗读未完成/);
  expect(play).not.toHaveBeenCalled();
  play.mockRejectedValueOnce(new Error("LOCAL_PRIVATE_ERROR"));
  fireEvent.click(button());
  await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
  expect(document.body).not.toHaveTextContent("LOCAL_PRIVATE_ERROR");
});

it.each([["another workspace", "b".repeat(32), "initial"], ["a restored workspace", "a".repeat(32), "c".repeat(32)]])(
  "stops a pending read when entering %s even if the content is unchanged",
  async (_label, workspace_id, restore_epoch) => {
    let complete!: (value: ArrayBuffer) => void;
    invoke.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const state = { drafts: {}, opened_documents: [], active_document: null, page_id: null, pending_original: null };
    let working: WorkingRead = {
      schema: "archeaxis.ui-working-state/v1", workspace_id: "a".repeat(32), restore_epoch: "initial",
      state_revision: 0, state, draft_digests: {}, pending_document_id: null,
      recovery_candidates: null, recovery_requires_confirmation: false,
    };
    const session = new CoreWorkingStateSession({
      read: async () => working, write: vi.fn(), clearSaved: vi.fn(), recover: vi.fn(),
    });
    await session.load();
    render(<CoreWorkingStateProvider session={session}>
      <XiaoqiVoiceButton text="相同的一句话。" scope="same-course-or-reply" />
    </CoreWorkingStateProvider>);
    fireEvent.click(button());
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    working = { ...working, workspace_id, restore_epoch };
    await act(async () => { await session.load(); });
    const lastCall = invoke.mock.lastCall;
    await act(async () => { complete(bytes()); });
    expect(lastCall).toEqual(["stop_xiaoqi_voice", { id: invoke.mock.calls[0][1].id }]);
    expect(play).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
  },
);
