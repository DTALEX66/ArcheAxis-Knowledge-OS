import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DiagnosticConsole, RawReceiptButton } from "../components/DiagnosticConsole";
import * as diagnostics from "../presentation/diagnostics";
import { diagnosticDisplayDetails, diagnosticDisplayText, safeDiagnosticDetails } from "../presentation/diagnosticDetails";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  diagnostics.resetDiagnostics();
});

it("shows current labels at the entry and in nested details, but copies the original redacted receipt", async () => {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const receipt = {
    request_id: "r-209",
    openMaicReason: "no-result",
    course_openmaic_build: [{ provider: "DeepTutor", password: "PRIVATE_SAMPLE" }],
    nested: JSON.stringify({ cognitive_os: "星环知识平台", body: "PRIVATE_TEXT" }),
    tools: ["WORK-LAB", "design_lab", "AI-WORK-LAB"],
  };
  const original = JSON.stringify(receipt);
  const { container } = render(<>
    <RawReceiptButton label="OpenMAIC 回执" visibleLabel="DeepTutor 诊断" payload={receipt} />
    <DiagnosticConsole />
  </>);
  const { result } = renderHook(diagnostics.useDiagnosticState);
  const trigger = screen.getByRole("button", { name: "伴学练习 诊断：互动课件 回执" });
  expect(trigger).toHaveAttribute("title", "伴学练习 诊断：互动课件 回执");
  expect(trigger).toHaveAttribute("data-diagnostic-label", "互动课件 回执");
  await user.click(trigger);
  expect(result.current.entries[0].label).toBe("OpenMAIC 回执");
  expect(container.querySelector("summary")).toHaveTextContent("互动课件 回执");
  expect(container).not.toHaveTextContent(/openmaic|deeptutor|cognitive_os|星环知识平台|PRIVATE_/i);
  const view = JSON.parse(container.querySelector("pre")!.textContent!);
  expect(view.request_id).toBe("r-209");
  expect(view.互动课件Reason).toBe("no-result");
  expect(view.course_互动课件_build).toEqual([{ provider: "伴学练习" }]);
  expect(JSON.parse(view.nested)).toEqual({ 星环知识系统: "星环知识系统" });
  expect(view.tools).toEqual(["外部制作工具", "外部设计工具", "AI-WORK-LAB"]);
  expect(screen.getByText(/复制的脱敏详情保留原始名称/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "复制脱敏详情" }));
  expect(write).toHaveBeenCalledWith(JSON.stringify(safeDiagnosticDetails(receipt), null, 2));
  expect(write.mock.calls[0][0]).not.toContain("PRIVATE_");
  expect(JSON.stringify(receipt)).toBe(original);
});

it("maps dynamic problem summaries without changing the log entry", () => {
  const entry: diagnostics.DiagnosticEntry = {
    sequence: 9, label: "星轨学习工作台", summary: "DeepTutor 与 OpenMAIC 尚未连接",
    at: "2026-12-21T09:00:00Z", category: "runtime", payload: {}, automatic: true,
  };
  vi.spyOn(diagnostics, "useDiagnosticState").mockReturnValue({
    entries: [entry], open: true, filter: "all", selected: 9, suspended: false,
    persistence: "session", persistenceFailure: null,
  });
  render(<DiagnosticConsole />);
  expect(screen.getByText("星环知识系统：伴学练习 与 互动课件 尚未连接")).toBeVisible();
  expect(entry.summary).toBe("DeepTutor 与 OpenMAIC 尚未连接");
});

it("preserves colliding fields, technical identities, credits and independent names", () => {
  const source = {
    OpenMAIC: 1, openmaic: 2, 互动课件: 3,
    document_id: "openmaic_12345", license: { copyright: "OpenMAIC" },
    formats: "Obsidian Markdown / AI-WORK-LAB / AIWORKLAB / OtherDeepTutorX",
  };
  expect(diagnosticDisplayDetails(safeDiagnosticDetails(source))).toEqual({
    互动课件: 1, "互动课件 (2)": 2, "互动课件 (3)": 3,
    document_id: source.document_id, license: source.license, formats: source.formats,
  });
  expect(diagnosticDisplayText("元枢工作台 · Inspiration-Research / Knowledge-Base / Cognitive-OS"))
    .toBe("星环知识系统 · 研究库 / 资料库 / 星环知识系统");
});
