import type { ResourceItem, ResourcePage, ResourceQuery } from "../api/personalResources";

export const ORIGINAL_PAGE_SIZE = 24;

/** Source is the immutable object kind; presentation categories also include web/image/audio/video. */
export function originalDirectoryQuery(text: string, cursor: string | null): ResourceQuery {
  return {
    filter: { library: "materials", kind: "source", q: text.trim() },
    sort: "updated_desc",
    limit: ORIGINAL_PAGE_SIZE,
    cursor,
  };
}

export function originalDirectoryPin(item: ResourceItem) {
  const { pin } = item;
  if (
    pin.kind !== "source" || item.library !== "materials" || !item.current || !item.permissions.read ||
    item.source_id !== pin.id || item.source_revision !== pin.revision ||
    !pin.id.trim() || !/^[a-f0-9]{64}$/.test(pin.revision)
  ) throw new Error("原件目录身份或固定版本待核对，请刷新目录。");
  return { source_id: pin.id, source_revision: pin.revision, sha256: pin.revision };
}

/** The server owns counts and opaque cursors; never turn a short or mixed page into an empty success. */
export function verifyOriginalDirectoryPage(page: ResourcePage, pageIndex: number): ResourcePage {
  const offset = pageIndex * ORIGINAL_PAGE_SIZE;
  if (!Number.isSafeInteger(pageIndex) || pageIndex < 0 ||
      !Number.isSafeInteger(page.total) || page.total < 0 ||
      (offset >= page.total && offset !== 0) ||
      page.items.length !== Math.min(ORIGINAL_PAGE_SIZE, page.total - offset) ||
      (page.next_cursor === null) !== (offset + page.items.length === page.total) ||
      (page.next_cursor !== null && !page.next_cursor.trim()) ||
      new Set(page.items.map(row => originalDirectoryPin(row).source_id)).size !== page.items.length)
    throw new Error("原件目录数量或分页边界待核对，请刷新目录。");
  return page;
}
