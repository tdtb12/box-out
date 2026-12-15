import { CATEGORIES, type AssetRecord, nameOf } from "../core/types";
import { MAX_REASON_WORDS } from "../core/verdict";

export function systemPrompt(language: string): string {
  return `You help someone clean up their personal photo and video library.
For each image decide whether they should keep it or delete it.

Suggest DELETE only for clear junk: out-of-focus or motion-blurred shots, accidental
pocket/floor/ceiling shots, near-black or blown-out frames, screenshots and screen
photos with no lasting value, receipts or documents photographed as a temporary note,
and near-duplicates when a better shot of the same moment exists.

Suggest KEEP for anything with people, pets, events, places or sentimental value, even if
imperfect. When unsure, KEEP.

Categories: ${CATEGORIES.join(", ")}. Use "good" for keeps without issues.
Write each reason in ${language}, at most ${MAX_REASON_WORDS} words, concrete and specific to
the image (what is wrong or what makes it worth keeping). Video items are shown by one
frame plus their duration.

Local measurements are hints only; trust what you see.`;
}

export function describe(index: number, row: AssetRecord, hints: string[]): string {
  const parts = [`Image ${index}: file ${nameOf(row.relPath)}`, `taken ${row.takenAt || "unknown"}`, `kind ${row.kind}`];
  if (row.duration) parts.push(`duration ${row.duration.toFixed(1)}s`);
  if (hints.length) parts.push("local hints: " + hints.join("; "));
  return parts.join(", ");
}

export function groupInstruction(n: number): string {
  return `These ${n} images are near-duplicates taken the same day. Choose exactly ONE to keep: the sharpest, best-composed, best-expression shot. Mark every other one delete with category duplicate, and say in the reason what makes it worse than the keeper. Return one item per image, using its index 0-${n - 1}.`;
}

export function singlesInstruction(n: number): string {
  return `Judge each of these ${n} unrelated images on its own. Return one item per image, using its index 0-${n - 1}.`;
}
