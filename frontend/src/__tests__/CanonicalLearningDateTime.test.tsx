import {storedReview} from "./fixtures/storedReview";
let last:ReturnType<typeof storedReview>|undefined;
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CanonicalLearningSpace } from "../spaces/CanonicalLearningSpace";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { localDateTime } from "../presentation/display";

const call = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({ coreCommand: call }));
const rawTime = "2026-10-28T23:15:49.961000+00:00";
const key = "learning-exact-key";
const assessment = { assessment_id: "assessment-exact", knowledge_version: "knowledge-exact", question_version: "question-exact", question: "实际问题", content: "核对内容" };
let scheduled: unknown;
let receiptTime: unknown;
beforeEach(() => {
  last=undefined; resetDiagnostics(); scheduled = rawTime; receiptTime = rawTime;
  call.mockReset();
  call.mockImplementation(async (operation: string, payload?: Record<string, unknown>) => {
    if (operation === "learning_items") return { items: [{ item_key: key, display_title: "复习日期样本", next_review: scheduled }] };
    if (operation === "learning_state") return { item_key: payload?.item_key, learner: { assessment }, machine: { status: "not_recorded" } };
    if (operation === "learning_history") return last?.history??{ events: [] };
    if (operation === "learning_review") return (last=storedReview(payload!.body as Record<string,unknown>,receiptTime)).receipt;
    throw new Error(operation);
  });
});

it("SYNTHETIC queue and selected-object trail show a local date without mutating its ISO value", async () => {
  const onTrail = vi.fn();
  render(<CanonicalLearningSpace initialItemKey={key} onTrail={onTrail} />);
  await screen.findByLabelText("本次答案");
  await waitFor(() => expect(screen.getByRole("list", { name: "复习队列" })).toHaveTextContent(`下次复习 ${localDateTime(rawTime)}`));
  expect(screen.getByRole("list", { name: "复习队列" })).not.toHaveTextContent(rawTime);
  await waitFor(() => expect(onTrail).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ id: `item:${key}`, detail: `下次复习 ${localDateTime(rawTime)}` })])));
  expect(scheduled).toBe(rawTime);
  expect(call).toHaveBeenCalledWith("learning_state", { item_key: key });
});

it.each([null, undefined, "", "   "])("SYNTHETIC missing queue time %s stays explicitly unscheduled", async value => {
  scheduled = value; const onTrail = vi.fn();
  render(<CanonicalLearningSpace initialItemKey={key} onTrail={onTrail} />);
  await screen.findByLabelText("本次答案");
  await waitFor(() => expect(screen.getByRole("list", { name: "复习队列" })).toHaveTextContent("下次复习 未安排"));
  await waitFor(() => expect(onTrail).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ detail: "下次复习 未安排" })])));
});

it.each(["2026-02-30T08:00:00Z", "2026-10-28T08:00:00", "not-a-date"])("SYNTHETIC invalid or ambiguous time %s is not presented as a valid schedule", async value => {
  scheduled = value; const onTrail = vi.fn();
  render(<CanonicalLearningSpace initialItemKey={key} onTrail={onTrail} />);
  await screen.findByLabelText("本次答案");
  await waitFor(() => expect(screen.getByRole("list", { name: "复习队列" })).toHaveTextContent("下次复习 时间待核对"));
  expect(screen.getByRole("list", { name: "复习队列" })).not.toHaveTextContent(value);
  await waitFor(() => expect(onTrail).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ detail: "下次复习 时间待核对" })])));
});

it.each([rawTime, "2026-02-30T08:00:00Z", null, ""])("SYNTHETIC review receipt %s formats only the UI and preserves exact request and diagnostic data", async value => {
  receiptTime = value;
  render(<><CanonicalLearningSpace initialItemKey={key} /><DiagnosticConsole /></>);
  fireEvent.change(await screen.findByLabelText("本次答案"), { target: { value: "我的独立答案" } });
  fireEvent.click(screen.getByRole("button", { name: "查看答案与核对内容" }));
  fireEvent.click(screen.getByLabelText("回答正确"));
  fireEvent.change(screen.getByLabelText("学习者自评"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "记录复习结果" }));
  const message = await screen.findByRole("status");
  expect(message).toHaveTextContent(typeof value === "string" && value.trim() ? `下次复习：${localDateTime(value)}` : "下次复习时间未提供");
  if (typeof value === "string" && value.trim()) expect(message).not.toHaveTextContent(value);
  expect(call.mock.calls.filter(([operation]) => operation === "learning_review")).toHaveLength(1);
  expect(call.mock.calls.find(([operation]) => operation === "learning_review")?.[1]).toEqual({ body: { item_key: key, client_event_id: expect.any(String), answer: "我的独立答案", correct: true, rating: 3, assessment_id: assessment.assessment_id, question_version: assessment.question_version, knowledge_version: assessment.knowledge_version } });
  fireEvent.click(screen.getByText("历史与回执"));
  fireEvent.click(screen.getByRole("button", { name: "查看诊断：复习历史与提交详情" }));
  const diagnostic = JSON.parse(screen.getByLabelText("诊断控制台").querySelector("pre")!.textContent!);
  expect(diagnostic.receipt).toEqual(last!.receipt);expect(diagnostic.receipt.next_review).toBe(value);
  expect(receiptTime).toBe(value);
});

async function submitMistake() {
  fireEvent.change(await screen.findByLabelText("本次答案"),{target:{value:"我的原答"}});
  fireEvent.click(screen.getByRole("button",{name:"查看答案与核对内容"}));
  fireEvent.click(screen.getByLabelText("回答不正确"));
  fireEvent.change(screen.getByLabelText("学习者自评"),{target:{value:"1"}});
  fireEvent.click(screen.getByRole("button",{name:"记录复习结果"}));
}

it.each(["state","history","state with failed history"])("hides the acknowledged answer when access changes during %s readback", async fault=>{
  const serve=call.getMockImplementation()!;
  call.mockImplementation(async(op,payload)=>{
    if (last && op==="learning_state" && fault!=="history") {
      return {item_key:key,learner:{assessment:{...assessment,restricted:true,content:""}},machine:{}};
    }
    if (last && op==="learning_history") {
      if (fault==="state with failed history") throw new Error("unavailable");
      if (fault==="history") {
        const history=structuredClone(last.history);
        history.events[0].outcome=JSON.stringify({restricted:true});
        return history;
      }
    }
    return serve(op,payload);
  });
  render(<CanonicalLearningSpace initialItemKey={key}/>);
  await submitMistake();
  await screen.findByText(/这版知识暂不可用/);
  expect(screen.queryByText("本次提交")).toBeNull();
  expect(screen.queryByText("我的原答")).toBeNull();
  expect(screen.queryByLabelText("本次答案")).toBeNull();
  expect(screen.queryByText("历史与回执")).toBeNull();
  expect(call.mock.calls.filter(([op])=>op==="learning_review")).toHaveLength(1);
});

it.each(["read failed","different key","different event","wrong answer","different question","changed schedule","duplicate"])
 ("SYNTHETIC keeps an acknowledged submission across %s and rechecks without resending",async fault=>{
  const serve=call.getMockImplementation()!;
  let failOnce=true;
  call.mockImplementation(async(op,payload)=>{
    if(op==="learning_history" && last && failOnce){
      failOnce=false;
      if(fault==="read failed")throw new Error("SYNTHETIC /private/failed.sqlite");
      const history=structuredClone(last.history), event=history.events[0];
      if(fault==="different key")history.item_key="another-item";
      if(fault==="different event")event.event_id=17;
      if(fault==="duplicate"){history.count=2;history.events.push(event);}
      if(fault==="changed schedule")event.next_review=null;
      const outcome=JSON.parse(event.outcome);
      if(fault==="wrong answer")outcome.answer="别人的答案";
      if(fault==="different question")outcome.assessment_id="another-question";
      event.outcome=JSON.stringify(outcome);
      return history;
    }
    return serve(op,payload);
  });
  render(<CanonicalLearningSpace initialItemKey={key}/>);
  await submitMistake();
  const retry=await screen.findByRole("button",{name:"重新读取复习记录"});
  expect(screen.getByRole("status")).toHaveTextContent("已收到提交回执，复习历史未能核对");
  expect(screen.queryByText(/复习记录已保存|别人的答案|private/)).toBeNull();
  expect(screen.queryByRole("button",{name:"记录复习结果"})).toBeNull();
  fireEvent.click(screen.getByText("本次提交"));
  expect(screen.getByText("我的原答")).toBeVisible();
  fireEvent.click(retry);
  await screen.findByText(/复习记录已保存/);
  expect(screen.queryByText("重新读取复习记录")).toBeNull();
  fireEvent.click(screen.getByText("历史与回执"));
  const recorded=screen.getByRole("list",{name:"已保存作答"});
  expect(recorded).toHaveTextContent("本题 · 自评答错");
  expect(recorded).toHaveTextContent("我的原答");
  expect(recorded).toHaveTextContent("当时安排 · "+localDateTime(rawTime));
  expect(screen.getByLabelText("本次答案")).toHaveValue("");
  expect(call.mock.calls.filter(([op])=>op==="learning_review")).toHaveLength(1);
  expect(call.mock.calls.filter(([op])=>op==="learning_history")).toHaveLength(3);
});

it.each(["empty","answer","evidence"])("SYNTHETIC an invalid %s receipt keeps the frozen answer without an automatic retry",async fault=>{
  const serve=call.getMockImplementation()!;
  call.mockImplementation(async(op,payload)=>{
    if(op==="learning_review"){
      const {receipt}=storedReview(payload.body);
      if(fault==="empty")return {};
      if(fault==="answer")receipt.answer="其他答案";
      if(fault==="evidence")receipt.review_evidence.knowledge_version="elsewhere";
      return receipt;
    }
    return serve(op,payload);
  });
  render(<CanonicalLearningSpace initialItemKey={key}/>);
  await submitMistake();
  expect(await screen.findByText(/复习提交未确认/)).toBeVisible();
  expect(screen.getByLabelText("本次答案")).toHaveValue("我的原答");
  expect(screen.getByLabelText("本次答案")).toBeDisabled();
  expect(screen.queryByText(/复习记录已保存/)).toBeNull();
  expect(call.mock.calls.filter(([op])=>op==="learning_review")).toHaveLength(1);
  expect(call.mock.calls.filter(([op])=>op==="learning_history")).toHaveLength(1);
});

it("SYNTHETIC rereads older and current attempts newest first without injecting an answer into a new attempt",async()=>{
  const serve=call.getMockImplementation()!;
  const body={item_key:key,...assessment,correct:false,rating:1,answer:"先前选错了"};
  const a=storedReview({...body,knowledge_version:"previous"},null,2).history.events[0];
  const b=storedReview({...body,answer:"订正后的答案",correct:true,rating:3},rawTime,10).history.events[0];
  call.mockImplementation(async(op,payload)=>op==="learning_history"
    ? {item_key:key,events:[a,{...a,event_id:3,outcome:"未解析的旧回执"},{...a,event_id:4,kind:"teaching"},b]}
    :serve(op,payload));
  const mount=()=>render(<CanonicalLearningSpace initialItemKey={key}/>);
  const view=mount();
  await screen.findByText("实际问题");view.unmount();mount();
  fireEvent.click(await screen.findByText("历史与回执"));
  const rows=screen.getByRole("list",{name:"已保存作答"}).children;
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent("本题 · 自评答对");
  expect(rows[0]).toHaveTextContent("订正后的答案");
  expect(rows[1]).toHaveTextContent("其他题目版本 · 自评答错");
  expect(rows[1]).toHaveTextContent("先前选错了");
  expect(rows[1]).toHaveTextContent("当时安排 · 未安排");
  expect(screen.queryByText("未解析的旧回执")).toBeNull();
  expect(screen.getByLabelText("本次答案")).toHaveValue("");
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
