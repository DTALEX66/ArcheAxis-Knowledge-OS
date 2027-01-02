import {beforeEach, expect, it, vi} from "vitest";
import {CompanionSession} from "../companion/CompanionSession";

const core = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({coreCommand: core}));
const sessionId = "session_a";
const history = {schema: "archeaxis.conversation-session/v1", session_id: sessionId,
  title: "SYNTHETIC", consumer: "archeaxis", last_sequence: 0, requests: [], events: [],
  delivery: "BUFFERED", cross_project_consumer: "UNVERIFIED"};

function deferred<T=unknown>() {
  let resolve!: (value:T) => void, reject!: (error:unknown) => void;
  const promise = new Promise<T>((a,b) => {resolve=a;reject=b;});
  return {promise,resolve,reject};
}
async function fixture(delayedHistory=false) {
  const execution=deferred(), cancellation=deferred(), terminalHistory=deferred();
  let running:any, reads=0, historyWaiting=false;
  core.mockImplementation((op, p) => {
    if(op==="conversation_history") {
      reads++;
      if(delayedHistory&&reads>1) {historyWaiting=true;return terminalHistory.promise;}
      return Promise.resolve(history);
    }
    if(op==="model_configuration_get") return Promise.resolve({revision:0});
    if(op==="conversation_request") {
      if(p.body.preview) return Promise.resolve({schema:"archeaxis.conversation-preview/v1",
        plan_sha256:"b".repeat(64),plan:{destination:"LOCAL_LOOPBACK_ONLY",request:p.body},network_performed:false});
      running=p.body;return execution.promise;
    }
    if(op==="conversation_cancel") return cancellation.promise;
    throw Error("unexpected operation");
  });
  const session=new CompanionSession();
  await session.load(sessionId);session.setQuestion("SYNTHETIC test");
  await session.prepare({}, {});
  const executing=session.execute();expect(running).toBeDefined();
  const cancelling=session.cancel();
  const receipt=(state:"completed"|"cancelled"|"failed"="completed")=>({
    schema:"archeaxis.conversation-receipt/v1",session_id:sessionId,request_id:running.request_id,
    state,answer:state==="completed"?"SYNTHETIC completed":"",delivery:"BUFFERED"});
  const ack=()=>({session_id:sessionId,request_id:running.request_id,cancel_requested:true});
  return {session,executing,cancelling,execution,cancellation,terminalHistory,receipt,ack,
    historyWaiting:()=>historyWaiting,running};
}
beforeEach(()=>{core.mockReset();});

it("does not let a delayed cancel acknowledgement replace a confirmed completed request",async()=>{
  const f=await fixture();
  f.execution.resolve(f.receipt());await f.executing;
  expect(f.session.terminal()).toBe("completed");
  const settled=f.session.getSnapshot().message;
  f.cancellation.resolve(f.ack());await f.cancelling;
  expect(f.session.getSnapshot().message).toBe(settled);
  expect(f.session.terminal()).toBe("completed");
  expect(core.mock.calls.filter(([op,p])=>op==="conversation_request"&&!p.body.preview)).toHaveLength(1);
});

it("does not let a delayed cancel failure downgrade a terminal receipt while history synchronizes",async()=>{
  const f=await fixture(true);
  f.execution.resolve(f.receipt());
  await vi.waitFor(()=>expect(f.historyWaiting()).toBe(true));
  expect(f.session.terminal()).toBe("completed");
  const before=f.session.getSnapshot().message;
  f.cancellation.reject(Error("SYNTHETIC cancel transport failure"));await f.cancelling;
  expect(f.session.getSnapshot().message).toBe(before);
  f.terminalHistory.resolve(history);await f.executing;
  expect(f.session.terminal()).toBe("completed");
});

it("keeps cancellation advisory while the same request is genuinely executing",async()=>{
  const f=await fixture();
  f.cancellation.resolve(f.ack());await f.cancelling;
  expect(f.session.getSnapshot().message).toBe("已申请取消，仍在等待实际结果。");
  f.execution.resolve(f.receipt("cancelled"));await f.executing;
  expect(f.session.terminal()).toBe("cancelled");
  expect(f.session.getSnapshot().message).toContain("请求已取消");
});

it("preserves the original query instruction if execution acknowledgement remains unknown",async()=>{
  const f=await fixture();
  f.execution.reject(Error("SYNTHETIC lost execution ACK"));await f.executing;
  expect(f.session.uncertain()).toBe(true);
  const unknown=f.session.getSnapshot().message;
  f.cancellation.resolve(f.ack());await f.cancelling;
  expect(f.session.getSnapshot().message).toBe(unknown);
  expect(f.session.getSnapshot().outstandingId).toBe(f.running.request_id);
});
