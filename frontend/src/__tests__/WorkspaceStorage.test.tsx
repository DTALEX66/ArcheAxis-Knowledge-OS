import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceStorage } from "../components/WorkspaceStorage";

const summary = {
  schema: "archeaxis.workspace-storage/v1",
  database_bytes: 1024, wal_bytes: 1024, shm_bytes: 512,
  original_files: 2, original_bytes: 512,
};

function setup() {
  const invoke = vi.fn();
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  const view = render(<WorkspaceStorage disabled={false} />);
  const check = screen.getByRole("button", { name: "核对空间占用" });
  const location = screen.getByRole("button", { name: "查看资料位置" });
  return { invoke, check, location, view };
}

describe("local workspace file sizes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads only on request and counts originals once", async () => {
    const { invoke, check } = setup();
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockResolvedValueOnce(summary);
    check.focus();
    fireEvent.click(check);
    fireEvent.click(check);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("workspace_storage", { view: "summary" });
    expect(await screen.findByLabelText("本机文件大小")).toHaveTextContent("本次合计3 KiB");
    expect(screen.getByText("3 KiB")).toHaveAttribute("title", "3,072 字节");
    expect(screen.getByText("原件仓 · 2 个文件")).toBeVisible();
    expect(screen.getByText("1.5 KiB")).toBeVisible();
    expect(check).toHaveFocus();
    fireEvent(window, new Event("workspace-invalidated"));
    expect(screen.queryByLabelText("本机文件大小")).toBeNull();
  });

  it("does not receive the location and does not reflect a failure", async () => {
    const { invoke, location, view } = setup();
    invoke.mockResolvedValueOnce(null).mockResolvedValueOnce("private location");
    fireEvent.click(location);
    expect(invoke).toHaveBeenCalledWith("workspace_storage", { view: "location" });
    await waitFor(() => expect(location).toHaveAttribute("aria-disabled", "false"));
    fireEvent.click(location);
    expect(await screen.findByText(/暂时无法显示资料位置/)).toBeVisible();
    expect(view.container).not.toHaveTextContent("private location");
  });

  it.each([
    null, [], { ...summary, schema: "v0" }, { ...summary, path: "private location" },
    { ...summary, database_bytes: 0 }, { ...summary, wal_bytes: -1 },
    { ...summary, shm_bytes: 2.1 }, { ...summary, original_files: 20_001 },
    { ...summary, original_files: 0 }, { ...summary, original_bytes: Number.MAX_SAFE_INTEGER },
  ])("rejects an incomplete or invalid response %#", async invalid => {
    const { invoke, check, view } = setup();
    invoke.mockResolvedValueOnce(invalid);
    fireEvent.click(check);
    expect(await screen.findByText(/暂时无法核对/)).toBeVisible();
    expect(screen.queryByLabelText("本机文件大小")).toBeNull();
    expect(view.container).not.toHaveTextContent("private location");
  });

  it("limits incomplete reads and drops stale totals on refresh", async () => {
    const { invoke, check } = setup();
    invoke.mockResolvedValueOnce(summary).mockRejectedValueOnce("WORKSPACE_STORAGE_LIMIT");
    fireEvent.click(check);
    expect(await screen.findByLabelText("本机文件大小")).toBeVisible();
    fireEvent.click(check);
    expect(await screen.findByText(/数量或时间限制/)).toBeVisible();
    expect(screen.queryByLabelText("本机文件大小")).toBeNull();
  });

  it("rejects a late result during restore and makes no requests while busy", async () => {
    const { invoke, check, view, location } = setup();
    let complete!: (value: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    fireEvent.click(check);
    fireEvent(window, new Event("workspace-restore-start"));
    view.rerender(<WorkspaceStorage disabled={true} />);
    fireEvent.click(check);
    fireEvent.click(location);
    expect(invoke).toHaveBeenCalledTimes(1);
    await act(async () => { complete(summary); });
    expect(screen.queryByLabelText("本机文件大小")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
