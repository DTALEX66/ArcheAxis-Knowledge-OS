import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { AaosDialog, useAaosConfirm, useAaosPrompt } from "../design-system/AaosPrimitives";

function Actions() {
  const confirm = useAaosConfirm();
  const prompt = useAaosPrompt();
  const [result, setResult] = useState("");
  return <>
    <button onClick={async () => {
      const ok = await confirm.request({ title: "丢弃答案", description: "无法撤销。", confirmLabel: "丢弃", tone: "danger" });
      setResult(ok ? "已丢弃" : "已保留");
    }}>检查草稿</button>
    <button onClick={async () => {
      const text = await prompt.request({ title: "编辑标题", label: "标题", description: "修改本地名称。", confirmLabel: "保存" });
      setResult(text ?? "已取消");
    }}>改名</button>
    <output>{result}</output>
    {confirm.dialog}{prompt.dialog}
  </>;
}

it("returns Escape to the exact opener, preserving a destructive confirmation's safe default", async () => {
  render(<Actions/>);
  const user = userEvent.setup();
  await user.tab();
  const opener = screen.getByRole("button", { name: "检查草稿" });
  expect(opener).toHaveFocus();
  await user.keyboard("{Enter}");
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByRole("button", { name: "取消" })).toHaveFocus();
  await user.keyboard("{Escape}");
  await screen.findByText("已保留");
  await waitFor(() => expect(opener).toHaveFocus());
});

it("restores focus after prompt submission and leaves focus inside a still-open parent dialog", async () => {
  render(<AaosDialog trigger={<button>更多</button>} title="资料" description="选择操作。"><Actions/></AaosDialog>);
  const user = userEvent.setup();
  const parent = screen.getByRole("button", { name: "更多" });
  await user.click(parent);
  const opener = await screen.findByRole("button", { name: "改名" });
  await user.click(opener);
  await user.type(await screen.findByRole("textbox", { name: "标题" }), "保留这一版{Enter}");
  await screen.findByText("保留这一版");
  await waitFor(() => expect(opener).toHaveFocus());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(parent).toHaveFocus());
});

it("does not focus a parked view when the opener becomes unavailable", async () => {
  render(<Actions/>);
  const user = userEvent.setup();
  const opener = screen.getByRole("button", { name: "改名" });
  await user.click(opener);
  await screen.findByRole("textbox", { name: "标题" });
  opener.hidden = true;
  await user.keyboard("{Escape}");
  await screen.findByText("已取消");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(opener).not.toHaveFocus();
});
