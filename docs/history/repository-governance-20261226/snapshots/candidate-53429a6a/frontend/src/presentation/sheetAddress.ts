/** Format a verified extraction path for display only. Never use the label to resolve a citation. */
export function sheetAddress(path: string): string {
  const match = /^(.+)\/r([1-9]\d*)c([1-9]\d*)$/.exec(path);
  if (!match) return path;
  const [, sheet, row, index] = match;
  const column = Number(index);
  if (!Number.isSafeInteger(column) || !Number.isSafeInteger(Number(row))) return path;
  return sheet + " · " + sheetColumn(column) + row;
}

export function sheetColumn(column: number): string {
  if (!Number.isSafeInteger(column) || column < 1) throw new Error("Invalid spreadsheet column");
  let letters = "";
  while (column > 0) {
    column -= 1;
    letters = String.fromCharCode(65 + column % 26) + letters;
    column = Math.floor(column / 26);
  }
  return letters;
}
