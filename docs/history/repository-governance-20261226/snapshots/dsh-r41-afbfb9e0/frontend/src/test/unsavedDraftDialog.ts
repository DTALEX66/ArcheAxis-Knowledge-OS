import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect } from "vitest";

/**
 * 草稿保护确认对话框的测试入口。
 *
 * 迁移后守卫同步阻断并弹出 role="alertdialog"；只有点确认才继续，
 * 点取消或 Escape 保持原页面。断言不再依赖 window.confirm。
 */
export const UNSAVED_DRAFT_TITLE = "草稿尚未保存";
export const UNSAVED_DRAFT_CONFIRM_LABEL = "离开并放弃草稿";
export const UNSAVED_DRAFT_CANCEL_LABEL = "留在本页";

/** 草稿保护对话框当前是否已打开。 */
export function unsavedDraftDialog(): HTMLElement | null {
  return screen.queryByRole("alertdialog");
}

/** 断言守卫已同步阻断并打开了确认对话框。 */
export function expectUnsavedDraftDialog(): HTMLElement {
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByText(UNSAVED_DRAFT_TITLE)).toBeInTheDocument();
  return dialog;
}

/** 断言没有出现确认对话框（守卫未被触发）。 */
export function expectNoUnsavedDraftDialog(): void {
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
}

/** 在已打开的对话框上点确认，随后由调用方 waitFor 断言结果。 */
export function confirmLeavingUnsavedDraft(): void {
  const dialog = expectUnsavedDraftDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: UNSAVED_DRAFT_CONFIRM_LABEL }));
}

/** 在已打开的对话框上点取消，保持原页面。 */
export function stayWithUnsavedDraft(): void {
  const dialog = expectUnsavedDraftDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: UNSAVED_DRAFT_CANCEL_LABEL }));
}

/**
 * 若对话框仍打开，点取消并等待其关闭。
 *
 * Radix 模态打开时会把其余内容移出可访问树，后续 getByRole 会失败，
 * 因此继续访问页面元素前必须先关闭对话框。
 */
export async function dismissUnsavedDraftDialog(): Promise<void> {
  if (!unsavedDraftDialog()) return;
  stayWithUnsavedDraft();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
}
