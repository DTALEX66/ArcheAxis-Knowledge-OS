/** Sort only the already loaded rows; the canonical cursor and original directory
 * keep their independent Core order. Stable equal titles keep their incoming order. */
export type LibraryTitleOrder = "listed" | "title_asc" | "title_desc";

export function orderLoadedLibrary<T>(rows: T[], order: LibraryTitleOrder, title: (row: T) => string): T[] {
  if (order === "listed") return rows;
  const compare = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
  const direction = order === "title_asc" ? 1 : -1;
  return [...rows].sort((a, b) => direction * compare.compare(title(a), title(b)));
}
