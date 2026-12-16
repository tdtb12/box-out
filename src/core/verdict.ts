import { z } from "zod";
import { CATEGORIES, type ReasonCode, type Verdict } from "./types";

export const MAX_REASON_WORDS = 20;

// CJK text has no spaces, so each ideograph/kana/hangul counts as a word; otherwise a
// Chinese reason would be one 60-character "word".
const CJK = "぀-ヿ㐀-䶿一-鿿豈-﫿가-힯";
const WORD = new RegExp(`[${CJK}]|[^\\s${CJK}]+`, "g");

/** [text cut to `limit` words, whether it was cut]. */
export function limitWords(text: string, limit = MAX_REASON_WORDS): [string, boolean] {
  const t = text.split(/\s+/).filter(Boolean).join(" ");
  const words = [...t.matchAll(WORD)];
  if (words.length <= limit) return [t, false];
  const last = words[limit - 1];
  return [t.slice(0, last.index! + last[0].length).replace(/[ ,;:]+$/, "") + "…", true];
}

export function verdict(action: Verdict["action"], category: Verdict["category"], reason: string, code?: ReasonCode): Verdict {
  const v: Verdict = { action, category, reason: limitWords(reason)[0] || "No reason given." };
  if (code) v.code = code;
  return v;
}

/** What an LLM returns for one request: one item per image, by index. */
export const BatchVerdictSchema = z.object({
  items: z.array(
    z.object({
      index: z.number().int(),
      action: z.enum(["keep", "delete"]),
      category: z.enum(CATEGORIES),
      reason: z.string(),
    }),
  ),
});
export type BatchVerdict = z.infer<typeof BatchVerdictSchema>;

/** JSON Schema form for providers that take one (Gemini responseJsonSchema). */
export const BATCH_VERDICT_JSON_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          index: { type: "integer" },
          action: { type: "string", enum: ["keep", "delete"] },
          category: { type: "string", enum: [...CATEGORIES] },
          reason: { type: "string" },
        },
        required: ["index", "action", "category", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
} as const;
