import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { DocumentDto } from "../api/generated/core-contract";
import { ObsidianBasesReading } from "../components/ObsidianBasesReading";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
const marker = "![[Albums.base#Genre]]";
const target = { document_id: "genre-collection", version: 1, content_sha256: "a".repeat(64) };
const definition = {
  schema: "archeaxis.collection/v1",
  properties: [{ property_id: "album", name: "Album", kind: "text" }],
  views: [{ view_id: "unselected", name: "Other", kind: "list" }, { view_id: "genre", name: "Genre", kind: "table" }],
  records: [{ record_id: "album", reference: { kind: "document", document_id: "album-note", version: 1 }, values: { album: "Bass on Top" } }],
};
const query = {
  ...target, schema: "archeaxis.collection-projection/v1", engine_version: "archeaxis.bounded-formula/v1",
  view: definition.views[1], definition, total: 1, items: [{ ...definition.records[0], formula_errors: {}, formulas: [] }],
  group_counts: {}, next_offset: null, canonical_writer: "Document", full_media_package: false,
};
const savedTarget = { ...target, text_projection: "", editor_json: { attrs: { archeaxis_collection: definition } } };

function note(text: string, bound = true) {
  return {
    document_id: "jazz-note", version: bound ? 2 : 1, content_sha256: "b".repeat(64), text_projection: text,
    editor_json: { type: "doc", attrs: bound ? { archeaxis_obsidian_bases_embed: {
      schema: "archeaxis.obsidian-bases-embed/v1", block_id: "vault-markdown", view_id: "genre", marker, target,
    } } : {}, content: [{ type: "paragraph", attrs: { block_id: "vault-markdown" }, content: [{ type: "text", text }] }] },
  } as DocumentDto;
}

beforeEach(() => bridge.call.mockReset());

it("automatically shows the fixed table between the saved paragraphs and follows its fixed row", async () => {
  bridge.call.mockResolvedValueOnce(savedTarget).mockResolvedValueOnce(query);
  const open = vi.fn();
  render(<ObsidianBasesReading document={note(`Before\r\n\r\n${marker}\r\n\r\nAfter`)} editable onOpenReference={open}>
    <p>Original editor</p>
  </ObsidianBasesReading>);
  const inline = screen.getByRole("region", { name: "Obsidian Bases 原位视图" });
  const table = await within(inline).findByRole("table");
  expect(within(table).getByText("Bass on Top")).toBeInTheDocument();
  expect(within(inline).getByText("Before").compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(table.compareDocumentPosition(within(inline).getByText("After")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(bridge.call.mock.calls).toEqual([
    ["document_version", { document_id: target.document_id, version: 1 }],
    ["collection_query", { document_id: target.document_id, version: 1, view_id: "genre", offset: 0, limit: 20 }],
  ]);
  fireEvent.click(within(table).getByRole("button", { name: "查看文档 v1" }));
  expect(open).toHaveBeenCalledWith(definition.records[0].reference);
  expect(screen.getByText("编辑正文与嵌入标记")).toBeInTheDocument();
});

it("keeps unbound history and refuses duplicate markers and mismatched target identity", async () => {
  const view = render(<ObsidianBasesReading document={note(marker, false)}><pre>{marker}</pre></ObsidianBasesReading>);
  expect(screen.getByText(marker)).toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
  view.rerender(<ObsidianBasesReading document={note(`${marker}\n${marker}`)}><pre>{marker}</pre></ObsidianBasesReading>);
  expect(screen.getByText(/嵌入标记已变化/)).toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
  bridge.call.mockResolvedValueOnce({ ...savedTarget, content_sha256: "c".repeat(64) });
  view.rerender(<ObsidianBasesReading document={note(marker)}><pre>{marker}</pre></ObsidianBasesReading>);
  expect(await screen.findByText("固定的 Bases 集合视图暂不可用。")).toBeInTheDocument();
  expect(screen.getByText(marker)).toBeInTheDocument();
  expect(bridge.call).toHaveBeenCalledTimes(1);
});
