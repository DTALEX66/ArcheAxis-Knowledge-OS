/** Format a verified extraction path for display only. Never use the label to resolve a citation. */
export function sheetAddress(path: string): string {
  const match = /^(.+)\/r([1-9]\d*)c([1-9]\d*)$/.exec(path);
  if (!match) return path;
  const [, sheet, row, index] = match;
  let column = Number(index);
  if (!Number.isSafeInteger(column) || !Number.isSafeInteger(Number(row))) return path;
  let letters = "";
  while (column > 0) {
    column -= 1;
    letters = String.fromCharCode(65 + column % 26) + letters;
    column = Math.floor(column / 26);
  }
  return sheet + " · " + letters + row;
}
