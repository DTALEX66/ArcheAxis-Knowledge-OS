import {beforeEach, expect, it, vi} from "vitest";
import {CompanionSession} from "../companion/CompanionSession";

const core = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({coreCommand: core}));

function event(session_id: string, sequence: number) {
  return {session_id, request_id: `request_${sequence}`, sequence, kind: "accepted", data: {question: `SYNTHETIC ${sequence}`}, delivery: "BUFFERED"};
}
function fixture() {
  let last = 70, conflicting = false, wrongIdentity = false;
  core.mockImplementation(async (op, {body}) => {
    expect(op).toBe("conversation_history");
    const max = body.session_id === "session_a" ? last : 1;
    const events = Array.from({length: Math.max(0, Math.min(max - body.after_sequence, body.limit))}, (_, i) => event(body.session_id, body.after_sequence + i + 1));
    if (conflicting && body.session_id === "session_a" && body.after_sequence === 0) {
      events[0] = {...events[0], data: {question: "SYNTHETIC conflicting event"}};
    }
    return {schema: "archeaxis.conversation-session/v1", session_id: wrongIdentity ? "session_wrong" : body.session_id, title: "SYNTHETIC", consumer: "archeaxis", last_sequence: max, events, requests: [], delivery: "BUFFERED", cross_project_consumer: "UNVERIFIED"};
  });
  return {
    lowerSequence: () => {last = 12;},
    conflict: () => {conflicting = true;},
    wrongIdentity: () => {wrongIdentity = true;},
  };
}
async function populated() {
  const session = new CompanionSession();
  await session.load("session_a");
  await session.more();
  expect(session.getSnapshot().current?.events.map(e => e.sequence)).toEqual(Array.from({length: 70}, (_, i) => i + 1));
  return session;
}
beforeEach(() => {core.mockReset();});

it("keeps all already-read pages when explicitly rereading the same append-only history", async () => {
  fixture();
  const session = await populated();
  await session.load("session_a");
  expect(session.getSnapshot().current?.events.map(e => e.sequence)).toEqual(Array.from({length: 70}, (_, i) => i + 1));
  expect(core.mock.calls.map(call => call[1].body.after_sequence)).toEqual([0, 64, 0]);
});

it("rejects a conflicting first-page event without replacing the prior read", async () => {
  const transport = fixture();
  const session = await populated();
  const prior = session.getSnapshot().current;
  transport.conflict();
  await session.load("session_a");
  expect(session.getSnapshot().current).toBe(prior);
  expect(session.getSnapshot().message).toBe("会话历史未确认。");
});

it("does not merge an old tail into a regressed authoritative history", async () => {
  const transport = fixture();
  const session = await populated();
  transport.lowerSequence();
  await session.load("session_a");
  expect(session.getSnapshot().current?.events.map(e => e.sequence)).toEqual(Array.from({length: 12}, (_, i) => i + 1));
});

it("does not merge history across different sessions or accept mismatched identity", async () => {
  const transport = fixture();
  const session = await populated();
  await session.load("session_b");
  expect(session.getSnapshot().current?.events).toEqual([event("session_b", 1)]);
  const prior = session.getSnapshot().current;
  transport.wrongIdentity();
  await session.load("session_b");
  expect(session.getSnapshot().current).toBe(prior);
  expect(session.getSnapshot().message).toBe("会话历史未确认。");
});

it("preserves existing workspace retirement fencing while rereading history", async () => {
  fixture();
  const session = await populated();
  let resolve!: (value: unknown) => void;
  core.mockImplementationOnce(() => new Promise(value => {resolve = value;}));
  const reading = session.load("session_a");
  session.pause();
  const prior = session.getSnapshot().current;
  resolve({...prior, events: [event("session_a", 1)]});
  await reading;
  expect(session.getSnapshot().current).toBe(prior);
  expect(session.getSnapshot().paused).toBe(true);
});
