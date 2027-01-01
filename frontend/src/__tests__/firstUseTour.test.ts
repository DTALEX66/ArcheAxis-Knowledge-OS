import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { beginFirstUseTour } from "../presentation/firstUseTour";

const mocks = vi.hoisted(() => ({ instances: [] as { config: Record<string, unknown>; highlight: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn>; refresh: ReturnType<typeof vi.fn>; getState: () => {popover: {description: HTMLElement}} }[] }));
vi.mock("driver.js", () => ({ driver: vi.fn((config: Record<string, unknown>) => {
  const popover = { description: document.createElement("p") };
  const instance = { config, highlight: vi.fn(), refresh: vi.fn(), getState: () => ({popover}), destroy: vi.fn(() => (config.onDestroyed as () => void)?.()) };
  mocks.instances.push(instance); return instance;
}) }));
let stop: (() => void) | undefined;
beforeEach(() => {
  mocks.instances.length = 0;
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function () {
    return [{ width: 120, height: 36 }] as unknown as DOMRectList;
  });
});
afterEach(() => { stop?.(); stop = undefined; document.body.innerHTML = ""; vi.useRealTimers(); vi.restoreAllMocks(); });
function mount(markup: string) { document.body.innerHTML = markup; }
const importControl = '<button data-guide="import-originals-tab" aria-pressed="true">原件与转换</button><input data-guide="first-original" type="file">';
const reader = '<section class="stitch-reader-page" data-stitch-library="reader"><nav data-guide="saved-documents">文档</nav><button data-guide="document-save">保存草稿</button></section>';
function next(index: number) { mocks.instances[index].highlight.mock.calls[0][0].popover.onNextClick(); }

describe("Driver.js presentation adapter (SIMULATED; no import/save or model execution)", () => {
  it("ignores closed children with stale layout boxes, then follows a manual expansion", async () => {
    mount('<details><summary>更多练习方式</summary><button>记录我的讲解</button></details>');
    const stage={page:"11",targets:["记录我的讲解","更多练习方式"],title:"讲解",description:"记录自己的讲解"};
    const click=vi.fn(); document.querySelector("button")!.addEventListener("click",click);
    stop=beginFirstUseTour(vi.fn(),vi.fn(),{stages:[stage]});
    await waitFor(()=>expect(mocks.instances).toHaveLength(1));
    expect(mocks.instances[0].highlight.mock.calls[0][0].element.tagName).toBe("SUMMARY");
    document.querySelector("details")!.open=true;
    await waitFor(()=>expect(mocks.instances).toHaveLength(2));
    expect(mocks.instances[1].highlight.mock.calls[0][0].element.tagName).toBe("BUTTON");
    expect(click).not.toHaveBeenCalled();
  });
  it("follows a better target when data arrives without removing the visible fallback", async()=>{
    mount('<button>刷新资料列表</button>');
    stop=beginFirstUseTour(vi.fn(),vi.fn(),{stages:[{page:"03",targets:["[data-open-row]","刷新资料列表"],title:"原件",description:"选择资料"}]});
    await waitFor(()=>expect(mocks.instances).toHaveLength(1));
    document.body.insertAdjacentHTML("beforeend",'<button data-open-row>打开资料</button>');
    await waitFor(()=>expect(mocks.instances).toHaveLength(2));
    expect(mocks.instances[1].highlight.mock.calls[0][0].element).toBe(document.querySelector("[data-open-row]"));
    expect(mocks.instances[0].destroy).toHaveBeenCalledOnce();
  });
  it("guides back out of a different research branch and waits for the owner to expand it",async()=>{
    mount('<div class="fusion-rail"><button data-rail-back>文献与证据</button></div>');
    const stage={page:"05",targets:["记录判断","结论与成果"],title:"结论",description:"保存草稿"};
    stop=beginFirstUseTour(vi.fn(),vi.fn(),{stages:[stage]});
    await waitFor(()=>expect(mocks.instances).toHaveLength(1));
    expect(mocks.instances[0].highlight.mock.calls[0][0].popover.description).toContain("返回上一级");
    const drill=document.querySelector(".fusion-rail")!;
    drill.innerHTML='<button data-rail-drill><span class="aaos-rail-label">结论与成果</span></button>';
    await waitFor(()=>expect(mocks.instances).toHaveLength(2));
    expect(mocks.instances[1].highlight.mock.calls[0][0].element).toBe(drill.firstChild);
    drill.innerHTML='<button data-rail-back>结论与成果</button><button><span class="aaos-rail-label">记录判断<span> · 结论 (0)</span></span></button>';
    await waitFor(()=>expect(mocks.instances).toHaveLength(3));
    expect(mocks.instances[2].highlight.mock.calls[0][0].element).toBe(drill.lastChild);
  });
  it("will not confuse the exercise with the personal reading target", async()=>{
    mount('<div class="guide-practice"><button data-guide="document-save">保存草稿</button></div>');
    const stage={page:"03",targets:['[data-guide="document-save"]'],title:"正文",description:"写入版本"};
    stop=beginFirstUseTour(vi.fn(),vi.fn(),{stages:[stage]});
    await new Promise(resolve=>setTimeout(resolve,150));
    expect(mocks.instances).toHaveLength(0);
    document.body.insertAdjacentHTML("beforeend",'<button data-guide="document-save">保存正文</button>');
    await waitFor(()=>expect(mocks.instances).toHaveLength(1));
    expect(mocks.instances[0].highlight.mock.calls[0][0].element.textContent).toBe("保存正文");
  });
  it("waits for the current settings panel even when a rail item or hidden pane has the same name",async()=>{
    mount('<button>配置</button><section hidden class="models"><button>配置</button></section><section hidden class="models"><button>配置</button></section>');
    const stage={page:"19",panel:".models",targets:["配置"],title:"模型",description:"按需读取"};
    stop=beginFirstUseTour(vi.fn(),vi.fn(),{stages:[stage]});
    document.querySelectorAll("section")[1].hidden=false;
    await waitFor(()=>expect(mocks.instances).toHaveLength(1));
    expect(mocks.instances[0].highlight.mock.calls[0][0].element).toBe(document.querySelector("section:not([hidden]) button"));
  });
  it("never holds a blank spotlight over a clipped or disabled control",async()=>{
    mount('<button>保存</button>');
    const target=document.querySelector("button")!;
    const previous=Object.getOwnPropertyDescriptor(document,"elementFromPoint");
    const report=vi.fn();
    try {
      Object.defineProperty(document,"elementFromPoint",{configurable:true,value:()=>document.body});
      const stage={page:"03",targets:["保存"],title:"保存",description:"请自行操作"};
      stop=beginFirstUseTour(vi.fn(),report,{stages:[stage]});
      await waitFor(()=>expect(report).toHaveBeenCalledWith(expect.stringContaining("遮挡")));
      target.disabled=true;
      stop=beginFirstUseTour(vi.fn(),report,{stages:[stage]});
      await waitFor(()=>expect(report).toHaveBeenCalledWith(expect.stringContaining("不可用")));
      expect(mocks.instances).toHaveLength(0);
    } finally {
      if(previous)Object.defineProperty(document,"elementFromPoint",previous);
      else Reflect.deleteProperty(document,"elementFromPoint");
    }
  });
  it("uses guarded real routes and points to import, reading and save without business clicks", async () => {
    mount(importControl); const click = vi.fn(); document.body.addEventListener("click", click, { once: true });
    const onPage = vi.fn((page: string) => { if (page === "03") mount(reader); return true; });
    stop = beginFirstUseTour(onPage, vi.fn());
    await waitFor(() => expect(mocks.instances).toHaveLength(1));
    expect(mocks.instances[0].highlight.mock.calls[0][0].element.dataset.guide).toBe("first-original");
    next(0); await waitFor(() => expect(mocks.instances).toHaveLength(2));
    next(1); await waitFor(() => expect(mocks.instances).toHaveLength(3));
    expect(mocks.instances[2].highlight.mock.calls[0][0].element.dataset.guide).toBe("document-save");
    next(2); expect(onPage.mock.calls).toEqual([["16"], ["03"]]); expect(click).not.toHaveBeenCalled();
    expect(mocks.instances.every(item => item.config.animate === false)).toBe(true);
  });
  it("follows the original's own draft action and never creates or saves for the user", async () => {
    mount(importControl);
    const report = vi.fn();
    const onPage = (page:string) => {
      if (page === "03") mount('<section class="stitch-reader-page" data-stitch-library="reader"><button data-open-row>打开原件</button></section>');
      return true;
    };
    stop = beginFirstUseTour(onPage, report);
    await waitFor(() => expect(mocks.instances).toHaveLength(1));
    next(0);
    await waitFor(() => expect(mocks.instances).toHaveLength(2));
    const area = document.querySelector("section")!;
    area.innerHTML = '<button data-guide="reader-create-draft">创建可编辑草稿</button>';
    const create = area.querySelector("button")!;
    const clicked = vi.fn();
    create.addEventListener("click", clicked);
    await waitFor(() => expect(mocks.instances).toHaveLength(3));
    expect(mocks.instances[2].highlight.mock.calls[0][0].element).toBe(create);
    next(2);
    expect(create).toHaveFocus();
    expect(clicked).not.toHaveBeenCalled();
    expect(mocks.instances[2].getState().popover.description).toHaveTextContent("创建可编辑草稿");
    create.click();
    area.innerHTML = '<button data-guide="document-save">保存草稿</button>';
    const save = vi.fn();
    area.querySelector("button")!.addEventListener("click", save);
    await waitFor(() => expect(mocks.instances).toHaveLength(4));
    next(3);
    await waitFor(() => expect(mocks.instances).toHaveLength(5));
    expect(mocks.instances[4].highlight.mock.calls[0][0].element.dataset.guide).toBe("document-save");
    expect(clicked).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
  it("waits for an explicit document choice before pointing at Save", async () => {
    mount(importControl);
    const onPage = (page: string) => {
      if (page === "03") mount('<section class="stitch-reader-page" data-stitch-library="reader"><div class="reader-choice-scroll"><button data-open-row>打开文档</button></div></section>');
      return true;
    };
    stop = beginFirstUseTour(onPage, vi.fn());
    await waitFor(() => expect(mocks.instances).toHaveLength(1));
    next(0);
    await waitFor(() => expect(mocks.instances).toHaveLength(2));
    const choice = document.querySelector<HTMLButtonElement>("[data-open-row]")!;
    const select = vi.fn();
    choice.addEventListener("click", select);
    next(1);
    expect(choice).toHaveFocus();
    expect(select).not.toHaveBeenCalled();
    expect(mocks.instances[1].getState().popover.description).toHaveTextContent("先选择要打开的文档");
    expect(mocks.instances[1].destroy).not.toHaveBeenCalled();
    choice.parentElement!.innerHTML = '<button data-guide="document-save">保存草稿</button>';
    next(1);
    await waitFor(() => expect(mocks.instances).toHaveLength(3));
    expect(mocks.instances[2].highlight.mock.calls[0][0].element.dataset.guide).toBe("document-save");
  });
  it("does not start when the existing draft guard refuses navigation", () => {
    mount(importControl); const report = vi.fn(); stop = beginFirstUseTour(() => false, report);
    expect(mocks.instances).toHaveLength(0); expect(report).toHaveBeenCalledWith(expect.stringContaining("草稿"));
  });
  it("waits for the overview modal to unmount and the Dockview target to appear", async () => {
    mount('<div class="aaos-dialog-content"></div>');
    stop = beginFirstUseTour(() => true, vi.fn()); expect(mocks.instances).toHaveLength(0);
    mount(importControl); await waitFor(() => expect(mocks.instances).toHaveLength(1));
  });
  it("pauses for a recovery dialog and never restarts or advances on its own", async () => {
    mount(importControl); stop = beginFirstUseTour(() => true, vi.fn());
    await waitFor(() => expect(mocks.instances).toHaveLength(1));
    document.body.insertAdjacentHTML("beforeend", '<div role="alertdialog">恢复工作区</div>');
    await waitFor(() => expect(mocks.instances[0].destroy).toHaveBeenCalledOnce());
    document.querySelector('[role="alertdialog"]')?.remove(); await Promise.resolve();
    expect(mocks.instances).toHaveLength(1);
  });
  it("reports a missing or hidden target without manufacturing a completed stage", async () => {
    vi.useFakeTimers(); mount('<div hidden>' + importControl + '</div>'); const report = vi.fn();
    stop = beginFirstUseTour(() => true, report);
    await vi.advanceTimersByTimeAsync(3001);
    expect(mocks.instances).toHaveLength(0); expect(report).toHaveBeenCalledWith(expect.stringContaining("原进度已保留"));
  });
  it("cancels pending target observation when the host disables or unmounts the guide", async () => {
    const report = vi.fn(); stop = beginFirstUseTour(() => true, report); stop();
    mount(importControl); await Promise.resolve(); expect(mocks.instances).toHaveLength(0); expect(report).not.toHaveBeenCalled();
  });
});
