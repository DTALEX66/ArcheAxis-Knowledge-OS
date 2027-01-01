import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RecoveryShell } from "../components/RecoveryShell";
import type { RecoveryStatusDto } from "../runtime/recovery";

// Real React recovery UI. Only the native host boundary is stubbed.
vi.mock("../api/workspace", () => ({
  getRecoveryLogTail: vi.fn(async () => ({ lines: [] })),
  exitRecoveryApplication: vi.fn(async () => {}),
}));

const first = "cognitive_os_20260823T010203_000000Z.sqlite";
const second = "cognitive_os_20260824T010203_000000Z.sqlite";
const status: RecoveryStatusDto = {
  state: "failed", safe_mode: false, backend_available: false,
  message: "", backups: [first, second], external_dev: false,
};
function setup() {
  const restore = vi.fn(async (_name: string, receipt: () => void) => {
    receipt();
    return "refreshed" as const;
  });
  const outerEscape = vi.fn();
  render(<div onKeyDown={event => { if (event.key === "Escape") outerEscape(); }}>
    <RecoveryShell status={status} verificationPending={false}
      onRestoreBackup={restore} onEnterSafeMode={vi.fn(async () => {})}
      onRetry={vi.fn(async () => {})} onReloadCurrentCore={vi.fn(async () => {})} />
  </div>);
  return {user: userEvent.setup(), restore, outerEscape,
    trigger: screen.getByRole("button", {name:"恢复备份"})};
}
afterEach(cleanup);

it("focuses the non-destructive choice on keyboard open and Enter cancels, not restores", async () => {
  const {user, trigger, restore} = setup();
  trigger.focus();
  await user.keyboard("{Enter}");
  const group = screen.getByRole("group", {name:"确认恢复备份"});
  expect(document.activeElement).toBe(screen.getByRole("button", {name:"取消"}));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.getAttribute("aria-controls")).toBe(group.id);
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("group", {name:"确认恢复备份"})).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(restore).not.toHaveBeenCalled();
});
it("returns focus when a user clicks Cancel; no restore side effect", async () => {
  const {user, trigger, restore} = setup();
  await user.click(trigger);
  await user.click(screen.getByRole("button", {name:"取消"}));
  expect(screen.queryByRole("group", {name:"确认恢复备份"})).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(restore).not.toHaveBeenCalled();
});
it("consumes Escape only inside the open confirmation and restores trigger focus", async () => {
  const {user, trigger, restore, outerEscape} = setup();
  trigger.focus();
  await user.keyboard("{Escape}");
  expect(outerEscape).toHaveBeenCalledTimes(1);
  await user.keyboard("{Enter}");
  screen.getByRole("button", {name:"确认恢复"}).focus();
  await user.keyboard("{Escape}");
  expect(outerEscape).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("group", {name:"确认恢复备份"})).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(restore).not.toHaveBeenCalled();
});
it("changing backup closes the old confirmation without stealing focus; explicit confirmation still uses selected name", async () => {
  const {user, trigger, restore} = setup();
  await user.click(trigger);
  const chooser = screen.getByRole("combobox", {name:"可用备份"});
  chooser.focus();
  await user.selectOptions(chooser, second);
  expect(screen.queryByRole("group", {name:"确认恢复备份"})).toBeNull();
  expect(document.activeElement).toBe(chooser);
  expect(restore).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(screen.getByRole("button", {name:"确认恢复"}));
  expect(restore).toHaveBeenCalledTimes(1);
  expect(restore.mock.calls[0]?.[0]).toBe(second);
});
