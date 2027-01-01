import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PdfReader } from "../components/PdfReader";

const pdf = vi.hoisted(() => ({ load: vi.fn(), page: vi.fn(), render: vi.fn(), destroy: vi.fn() }));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: pdf.load }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "local-worker.mjs" }));

describe("local PDF reading", () => {
  const blit = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage:blit} as unknown as CanvasRenderingContext2D);
    pdf.render.mockReturnValue({ promise: Promise.resolve(), cancel: vi.fn() });
    pdf.page.mockResolvedValue({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: pdf.render });
    pdf.load.mockReturnValue({ promise: Promise.resolve({ numPages: 3, getPage: pdf.page }), destroy: pdf.destroy });
  });
  it("refuses a missing page instead of rendering the nearest page",async()=>{
    const save=vi.fn(), rendered=vi.fn();
    render(<PdfReader bytes={new Uint8Array([37])} page={4} onPageChange={vi.fn()} onSavePage={save} onRendered={rendered}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("指定页码不在本版");
    expect(pdf.page).not.toHaveBeenCalled();
    expect(rendered).not.toHaveBeenCalled();
    expect(screen.getByRole("button",{name:"保存阅读位置"})).toBeDisabled();
  });
  it("renders only the requested page, supports zoom and evidence jump with focus", async () => {
    const view = render(<PdfReader bytes={new Uint8Array([37, 80, 68, 70])} page={1} onPageChange={vi.fn()} />);
    await waitFor(() => expect(pdf.page).toHaveBeenCalledWith(1));
    expect(pdf.page).toHaveBeenCalledTimes(1);
    await userEvent.setup().click(screen.getByRole("button", { name: "放大" }));
    await waitFor(() => expect(pdf.render).toHaveBeenLastCalledWith(expect.objectContaining({ viewport: { width: 750, height: 1000 } })));
    view.rerender(<PdfReader bytes={new Uint8Array([37, 80, 68, 70])} page={3} onPageChange={vi.fn()} focusRequest={1} />);
    await waitFor(() => expect(pdf.page).toHaveBeenCalledWith(3));
    expect(screen.getByRole("region", { name: "PDF 原件阅读器" })).toHaveFocus();
    view.unmount();
    expect(pdf.destroy).toHaveBeenCalled();
  });
  it("emits the exact rendered page with its own original bytes; a late prior page cannot emit",async()=>{
    const first=new Uint8Array([1]),second=new Uint8Array([2]),rendered=vi.fn();
    let resolvePrior!:()=>void;
    pdf.render.mockReturnValueOnce({promise:new Promise<void>(resolve=>{resolvePrior=resolve;}),cancel:vi.fn()});
    const view=render(<PdfReader bytes={first} page={1} onPageChange={vi.fn()} onRendered={rendered}/>);
    await waitFor(()=>expect(pdf.render).toHaveBeenCalledTimes(1));
    view.rerender(<PdfReader bytes={second} page={2} onPageChange={vi.fn()} onRendered={rendered}/>);
    await waitFor(()=>expect(rendered).toHaveBeenCalledWith(second,2));
    await act(async()=>resolvePrior());
    expect(rendered.mock.calls).toEqual([[second,2]]);
    const [stale, current] = pdf.render.mock.calls.map(([request]) => request.canvas);
    expect(stale).not.toBe(current);
    expect(current.isConnected).toBe(false);
    expect(current).not.toBe(screen.getByLabelText("PDF 第 2 页"));
    expect(blit.mock.calls).toEqual([[current,0,0]]);
    expect([stale.width,stale.height,current.width,current.height]).toEqual([0,0,0,0]);
    expect(screen.getByLabelText("PDF 第 2 页")).toHaveAttribute("width","600");
  });
  it("reports rejected PDF instead of a blank successful reader", async () => {
    pdf.load.mockReturnValue({ promise: Promise.reject(new Error("broken PDF")), destroy: pdf.destroy });
    render(<PdfReader bytes={new Uint8Array([1])} page={1} onPageChange={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("无法读取此 PDF");
  });
  it("does not take focus from an adjacent draft when an ordinary render finishes late", async () => {
    let complete!: () => void;
    pdf.render.mockReturnValue({promise: new Promise<void>(resolve => {complete=resolve;}), cancel: vi.fn()});
    render(<><PdfReader bytes={new Uint8Array([1])} page={1} onPageChange={vi.fn()} /><input aria-label="旁边的草稿" /></>);
    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));
    const draft=screen.getByRole("textbox",{name:"旁边的草稿"});
    await userEvent.setup().type(draft,"继续编辑");
    await act(async()=>complete());
    expect(draft).toHaveFocus();expect(draft).toHaveValue("继续编辑");
  });
  it("keeps keyboard focus on zoom and page controls after a consumed explicit jump", async () => {
    const bytes=new Uint8Array([1]),change=vi.fn();
    const view=render(<PdfReader bytes={bytes} page={1} onPageChange={change} focusRequest={1}/>);
    await waitFor(()=>expect(screen.getByRole("region",{name:"PDF 原件阅读器"})).toHaveFocus());
    const zoom=screen.getByRole("button",{name:"放大"});
    zoom.focus();await userEvent.setup().keyboard("{Enter}");
    await waitFor(()=>expect(pdf.render).toHaveBeenCalledTimes(2));
    expect(zoom).toHaveFocus();
    const next=screen.getByRole("button",{name:"下一页"});next.focus();
    await userEvent.setup().keyboard("{Enter}");expect(change).toHaveBeenCalledWith(2);
    view.rerender(<PdfReader bytes={bytes} page={2} onPageChange={change} focusRequest={1}/>);
    await waitFor(()=>expect(pdf.page).toHaveBeenLastCalledWith(2));
    expect(next).toHaveFocus();
  });
  it("honors a new same-page evidence jump but yields to subsequent keyboard focus", async () => {
    const bytes=new Uint8Array([1]);let complete!:()=>void;
    const view=render(<><PdfReader bytes={bytes} page={1} onPageChange={vi.fn()}/><input aria-label="继续输入"/></>);
    await waitFor(()=>expect(pdf.render).toHaveBeenCalledTimes(1));
    pdf.render.mockReturnValue({promise:new Promise<void>(resolve=>{complete=resolve;}),cancel:vi.fn()});
    view.rerender(<><PdfReader bytes={bytes} page={1} onPageChange={vi.fn()} focusRequest={1}/><input aria-label="继续输入"/></>);
    await waitFor(()=>expect(pdf.render).toHaveBeenCalledTimes(2));
    const draft=screen.getByRole("textbox",{name:"继续输入"});draft.focus();
    await act(async()=>complete());expect(draft).toHaveFocus();
    pdf.render.mockReturnValue({promise:Promise.resolve(),cancel:vi.fn()});
    view.rerender(<><PdfReader bytes={bytes} page={1} onPageChange={vi.fn()} focusRequest={2}/><input aria-label="继续输入"/></>);
    await waitFor(()=>expect(screen.getByRole("region",{name:"PDF 原件阅读器"})).toHaveFocus());
  });
  it("retries a drawing failure on the same fixed original, exact page and scale without claiming an unfinished render", async () => {
    const bytes=new Uint8Array([37,80,68,70]),change=vi.fn(),save=vi.fn(),rendered=vi.fn();
    render(<PdfReader bytes={bytes} page={2} onPageChange={change} onSavePage={save} onRendered={rendered}/>);
    await waitFor(()=>expect(rendered).toHaveBeenCalledTimes(1));
    pdf.render.mockImplementationOnce(()=>({promise:Promise.reject(new Error("temporary canvas draw failure")),cancel:vi.fn()}));
    await userEvent.setup().click(screen.getByRole("button",{name:"放大"}));
    const failure=await screen.findByRole("alert");
    expect(screen.getByRole("button",{name:"重试当前页"})).toBeEnabled();
    expect(failure).toHaveTextContent("当前页绘制失败");
    expect(screen.getByRole("button",{name:"保存阅读位置"})).toBeDisabled();
    expect(screen.getByLabelText("PDF 第 2 页")).not.toBeVisible();
    let finish!:()=>void;
    pdf.render.mockReturnValueOnce({promise:new Promise<void>(resolve=>{finish=resolve;}),cancel:vi.fn()});
    const retry=screen.getByRole("button",{name:"重试当前页"});
    retry.focus();await userEvent.setup().keyboard("{Enter}");
    await waitFor(()=>expect(pdf.render).toHaveBeenCalledTimes(3));
    expect(screen.getByRole("region",{name:"PDF 原件阅读器"})).toHaveFocus();
    expect(pdf.page.mock.calls).toEqual([[2],[2],[2]]);
    expect(pdf.load).toHaveBeenCalledTimes(1);
    expect(pdf.render).toHaveBeenLastCalledWith(expect.objectContaining({viewport:{width:750,height:1000}}));
    expect(rendered).toHaveBeenCalledTimes(1);expect(change).not.toHaveBeenCalled();
    expect(screen.getByRole("button",{name:"保存阅读位置"})).toBeDisabled();
    await act(async()=>finish());
    await waitFor(()=>expect(rendered).toHaveBeenCalledTimes(2));
    expect(rendered).toHaveBeenLastCalledWith(bytes,2);
    expect(screen.getByLabelText("PDF 第 2 页")).toBeVisible();
    await userEvent.setup().click(screen.getByRole("button",{name:"保存阅读位置"}));expect(save).toHaveBeenCalledWith(2);
  });
  it("retries loading the same bytes without jumping to page one", async()=>{
    const bytes=new Uint8Array([37,80,68,70]),change=vi.fn(),save=vi.fn(),rendered=vi.fn();
    pdf.load.mockImplementationOnce(()=>({promise:Promise.reject(new Error("temporary load failure")),destroy:pdf.destroy}));
    render(<PdfReader bytes={bytes} page={3} onPageChange={change} onSavePage={save} onRendered={rendered}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("无法读取此 PDF");
    expect(pdf.page).not.toHaveBeenCalled();expect(rendered).not.toHaveBeenCalled();
    expect(screen.getByRole("button",{name:"保存阅读位置"})).toBeDisabled();
    await userEvent.setup().click(screen.getByRole("button",{name:"重试加载当前原件"}));
    await waitFor(()=>expect(rendered).toHaveBeenCalledWith(bytes,3));
    expect(pdf.load.mock.calls.map(([arg])=>Array.from(arg.data))).toEqual([[37,80,68,70],[37,80,68,70]]);
    expect(pdf.page.mock.calls).toEqual([[3]]);expect(change).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("region",{name:"PDF 原件阅读器"})).toHaveFocus();
  });
  it("recovers a valid explicit page change after a draw fails and ignores a late superseded failure", async()=>{
    const bytes=new Uint8Array([37,80,68,70]),change=vi.fn(),save=vi.fn(),rendered=vi.fn();
    let rejectOld!:(error:Error)=>void;
    pdf.render.mockImplementationOnce(()=>({promise:Promise.reject(new Error("page two draw failed")),cancel:vi.fn()}));
    const view=render(<PdfReader bytes={bytes} page={2} onPageChange={change} onSavePage={save} onRendered={rendered}/>);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    pdf.render.mockReturnValueOnce({promise:new Promise<void>((_,reject)=>{rejectOld=reject;}),cancel:vi.fn()});
    await userEvent.setup().click(screen.getByRole("button",{name:"下一页"}));expect(change).toHaveBeenCalledWith(3);
    view.rerender(<PdfReader bytes={bytes} page={3} onPageChange={change} onSavePage={save} onRendered={rendered}/>);
    await waitFor(()=>expect(pdf.page).toHaveBeenLastCalledWith(3));
    // The parent reaches getPage(3) but has removed its canvas, so never draws.
    await waitFor(()=>expect(pdf.render).toHaveBeenCalledTimes(2));
    view.rerender(<PdfReader bytes={bytes} page={1} onPageChange={change} onSavePage={save} onRendered={rendered}/>);
    await waitFor(()=>expect(rendered).toHaveBeenCalledWith(bytes,1));
    await act(async()=>rejectOld(new Error("late superseded draw")));
    expect(rendered.mock.calls).toEqual([[bytes,1]]);
    expect(screen.queryByRole("alert")).toBeNull();expect(screen.getByLabelText("PDF 第 1 页")).toBeVisible();
    expect(pdf.load).toHaveBeenCalledTimes(1);expect(save).not.toHaveBeenCalled();
  });
});
