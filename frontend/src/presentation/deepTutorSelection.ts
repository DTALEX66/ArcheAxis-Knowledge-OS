// HKUDS/DeepTutor v1.7.7, web/lib/selection-text.ts. Apache-2.0.
// AAOS adaptation: keep only display normalization, redirect its sibling import.
// Never derive an anchor, checksum, request, or learning decision from this display value.
import { truncateAtCodePointBoundary } from "./deepTutorCodepoints";

const MAX_SELECTED_TEXT_LENGTH = 12_000;

/** Collapse selection-only whitespace while preserving paragraph breaks. */
export function normalizeSelectedText(value: string): string {
  const normalized = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return truncateAtCodePointBoundary(normalized, MAX_SELECTED_TEXT_LENGTH);
}
