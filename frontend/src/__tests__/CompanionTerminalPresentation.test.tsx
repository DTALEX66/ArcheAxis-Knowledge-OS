import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {webcrypto} from "node:crypto";
import {ConversationPanel} from "../components/ConversationPanel";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:(op:string,p:unknown)=>op==="model_configuration_get"?Promise.resolve({revision:0}):bridge.call(op,p)}));
const summary={session_id:"session_a",title:"SYNTHETIC terminal session",last_sequence:0,consumer:"archeaxis"};
const history={schema:"archeaxis.conversation-session/v1",...summary,events:[],requests:[],delivery:"BUFFERED",cross_project_consumer:"UNVERIFIED"};
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);vi.stubGlobal("IntersectionObserver",undefined);bridge.call.mockReset();});
afterEach(()=>{vi.unstubAllGlobals();});

// The actual request/terminal state and subsequent history synchronization are
// distinct facts. Only the transport is simulated; the real panel/session run.
it.each([
  ["completed","已完成","回答已返回；历史仍在核对。","confirmed",false,"sidebar"],
  ["failed","失败","本次未完成；历史仍在核对。","attention",true,"sidebar"],
  ["cancelled","已中断","本次已中断；历史仍在核对。","attention",false,"sidebar"],
  ["completed","已完成","回答已返回；历史仍在核对。","confirmed",true,"full"],
] as const)("reports verified %s immediately while history is still pending (%s, %s, %s, %s, %s)",async(state,label,syncHint,cueState,rejectHistory,slot)=>{
  let finishRequest!:(value:unknown)=>void,finishHistory!:(value:unknown)=>void,failHistory!:(reason:unknown)=>void;
  let running:Record<string,unknown>={}; let admitted=false;
  bridge.call.mockImplementation((op,p)=>{
    if(op==="conversation_history") {
      if(!p.body.session_id) return Promise.resolve({schema:"archeaxis.conversation-catalog/v1",sessions:[summary],limit:16});
      if(admitted) return new Promise((resolve,reject)=>{finishHistory=resolve;failHistory=reject;});
      return Promise.resolve(history);
    }
    if(op==="conversation_request") {
      if(p.body.preview) return Promise.resolve({schema:"archeaxis.conversation-preview/v1",plan:{destination:"LOCAL_LOOPBACK_ONLY",request:{...p.body,preview:false,confirmed_plan_sha256:null}},plan_sha256:"b".repeat(64),network_performed:false});
      admitted=true;running=p.body;return new Promise(resolve=>{finishRequest=resolve;});
    }
    if(op==="conversation_cancel")return Promise.resolve({...p.body,cancel_requested:true});
    throw Error(op);
  });
  const view=render(<ConversationPanel slot={slot}/>);
  await screen.findByText("SYNTHETIC terminal session · 1");
  fireEvent.change(screen.getByLabelText("已保存会话"),{target:{value:summary.session_id}});
  await screen.findByText("当前会话：SYNTHETIC terminal session");
  fireEvent.change(screen.getByLabelText("会话问题"),{target:{value:"合成提问"}});
  fireEvent.click(screen.getByText("预览会话请求"));
  await screen.findByRole("img",{name:"知知：等待确认"});
  fireEvent.click(screen.getByText("确认执行同一会话请求"));
  await waitFor(()=>expect(finishRequest).toBeDefined());
  expect(screen.getByRole("img",{name:"知知：思考中"})).toBeVisible();
  expect(screen.getByText("取消会话请求")).toBeEnabled();
  if(state==="cancelled"){
    fireEvent.click(screen.getByText("取消会话请求"));
    await screen.findByText("已申请取消，仍在等待实际结果。");
    expect(screen.getByRole("img",{name:"知知：思考中"})).toBeVisible();
    expect(bridge.call.mock.calls.find(([op])=>op==="conversation_cancel")![1].body).toEqual({session_id:summary.session_id,request_id:running.request_id});
  }
  const answer=state==="completed"?{answer:"合成已确认回答"}:null;
  await act(async()=>finishRequest({schema:"archeaxis.conversation-receipt/v1",session_id:summary.session_id,request_id:running.request_id,state,answer,delivery:"BUFFERED"}));
  await waitFor(()=>expect(finishHistory).toBeDefined());
  expect(screen.getByRole("img",{name:`知知：${label}`})).toBeVisible();
  expect(screen.getByText(syncHint)).toBeVisible();
  expect(screen.queryByText("取消会话请求")).toBeNull();
  if(slot==="sidebar"){
    const status=view.container.querySelector(".companion-character-state");
    expect(status).toHaveAttribute("role","status");expect(status).toHaveTextContent(label);
    expect(status?.querySelector(".aaos-motion-cue")).toHaveAttribute("data-state",cueState);
    expect(status?.querySelector(".aaos-motion-cue")).toHaveAttribute("data-motion","off");
    expect(status?.querySelector(".aaos-motion-cue")).toHaveAttribute("aria-hidden","true");
  }else expect(screen.getByText(syncHint)).toHaveAttribute("role","status");
  if(state==="completed")expect(screen.getByText("合成已确认回答")).toBeVisible();
  else expect(screen.queryByText("合成已确认回答")).toBeNull();
  await act(async()=>{if(rejectHistory)failHistory(Error("SYNTHETIC history unavailable"));else finishHistory(history);});
  await waitFor(()=>expect(screen.queryByText(syncHint)).toBeNull());
  expect(screen.getByRole("img",{name:`知知：${label}`})).toBeVisible();
  expect(bridge.call.mock.calls.filter(([op,p])=>op==="conversation_request"&&!p.body.preview)).toHaveLength(1);
  expect(bridge.call.mock.calls.filter(([op])=>op==="conversation_cancel")).toHaveLength(state==="cancelled"?1:0);
});
