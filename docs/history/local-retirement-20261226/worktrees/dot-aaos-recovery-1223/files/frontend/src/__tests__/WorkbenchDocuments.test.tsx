import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkbenchDocuments } from "../spaces/WorkbenchDocuments";
import { sheetAddress } from "../presentation/sheetAddress";

afterEach(cleanup);
it("keeps distinct IDs for equal titles, reveals remaining rows and filters the entire snapshot", () => {
  const docs = Array.from({ length: 10 }, (_, i) => ({
    document_id: "doc_" + i, title: i % 9 === 0 ? "同名记录" : "观测 " + i,
    source_id: i === 9 ? "source_9" : null, source_revision: i === 9 ? "a".repeat(64) : null,
    version: 1, content_sha256: "b".repeat(64),
  }));
  const onOpen = vi.fn();
  render(<WorkbenchDocuments documents={docs} onLibrary={vi.fn()} onOpen={onOpen}/>);
  const unlinked = "同名记录 未关联原件 第 1 版", linked = "同名记录 关联原件 第 1 版";
  const matches = () => screen.getAllByRole("button", { name: name => name === unlinked || name === linked });
  expect(matches()).toHaveLength(1);
  expect(matches()[0]).toHaveAccessibleName(unlinked);
  fireEvent.click(screen.getByRole("button", { name: "关联原件" }));
  expect(matches()).toHaveLength(1);
  expect(matches()[0]).toHaveAccessibleName(linked);
  fireEvent.click(matches()[0]);
  expect(onOpen).toHaveBeenCalledWith("doc_9");
  fireEvent.click(screen.getByRole("button", { name: "全部" }));
  fireEvent.click(screen.getByRole("button", { name: "显示更多文档" }));
  expect(matches()).toHaveLength(2);
  fireEvent.click(matches()[0]);
  expect(onOpen).toHaveBeenLastCalledWith("doc_0");
});
it("keeps the dashboard preview short and focuses the first revealed real document", () => {
  const docs = Array.from({length:7},(_,i)=>({document_id:"doc_"+i,title:"观测 "+i,
    source_id:null,source_revision:null,version:1,content_sha256:"a".repeat(64)}));
  const onLibrary=vi.fn();
  render(<WorkbenchDocuments documents={docs} onLibrary={onLibrary} onOpen={vi.fn()} previewCount={3}/>);
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(screen.getByText("已加载 7 篇 · 匹配 7 篇")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"显示更多文档"}));
  expect(screen.getAllByRole("listitem")).toHaveLength(7);
  expect(screen.getByRole("button",{name:"观测 3 未关联原件 第 1 版"})).toHaveFocus();
  fireEvent.click(screen.getByRole("button",{name:"全部资料 →"}));
  expect(onLibrary).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button",{name:/^未关联原件$/}));
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

it("shows ODS coordinates without parsing the sheet name or rounding invalid columns", () => {
  expect(sheetAddress("西区/r1c1")).toBe("西区 · A1");
  expect(sheetAddress("一组/二组/r73c26")).toBe("一组/二组 · Z73");
  expect(sheetAddress("南区/r7c27")).toBe("南区 · AA7");
  expect(sheetAddress("北区/r1c703")).toBe("北区 · AAA1");
  for (const raw of ["a/r0c8","a/r3c999999999999999999","tsv!C2"]) expect(sheetAddress(raw)).toBe(raw);
});
