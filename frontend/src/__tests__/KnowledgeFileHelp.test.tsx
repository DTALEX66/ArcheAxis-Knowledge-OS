import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KnowledgeFileHelp } from "../components/KnowledgeFileHelp";

describe("knowledge file exchange", () => {
  it("keeps guidance compact and only suggests bundled tools, independent of the file name", async () => {
    const user = userEvent.setup();
    render(<KnowledgeFileHelp file="orbit & echo extra.SY.ZIP" />);
    await user.click(screen.getByText(/其他知识库怎么迁入或带回 · 思源笔记/));
    expect(screen.getByText("start-backend.cmd exchange siyuan --help")).toBeVisible();
    const select = screen.getByRole("combobox");
    expect(screen.getAllByRole("option")).toHaveLength(38);
    await user.selectOptions(select, "zotero");
    expect(screen.getByText(/导回原库可能新增重复条目/)).toBeVisible();
    await user.selectOptions(select, "canvas");
    expect(screen.queryByText(/start-backend/)).toBeNull();
  });
});
