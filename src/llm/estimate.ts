import type { Unit } from "../core/effective";

export const MAX_GROUP_IMAGES = 6;
export const SINGLES_PER_REQUEST = 8;
export const LLM_IMAGE_SIDE = 512;

// List prices per million tokens and the per-image token cost of a ≤512px image, used only
// for the "before you start" figure. Gemini bills a small image as one 258-token tile;
// Claude bills about width×height/750 tokens.
export const PRICING = {
  gemini: { input: 0.1, output: 0.4, tokensPerImage: 258 },
  claude: { input: 0.1, output: 0.5, tokensPerImage: 262 },
} as const;
const PROMPT_TOKENS_PER_REQUEST = 450;
const OUTPUT_TOKENS_PER_ASSET = 45;

export interface Estimate {
  units: number;
  requests: number;
  images: number;
  inputTokens: number;
  usd: number;
}

export function estimate(units: Pick<Unit, "kind" | "rows">[], provider: keyof typeof PRICING): Estimate {
  const p = PRICING[provider];
  const images = units.reduce((n, u) => n + Math.min(u.rows.length, MAX_GROUP_IMAGES), 0);
  const groups = units.filter((u) => u.kind === "group").length;
  const singles = units.length - groups;
  const requests = groups + Math.ceil(singles / SINGLES_PER_REQUEST);
  const inputTokens = images * p.tokensPerImage + requests * PROMPT_TOKENS_PER_REQUEST;
  const outputTokens = units.reduce((n, u) => n + u.rows.length, 0) * OUTPUT_TOKENS_PER_ASSET;
  const usd = (inputTokens / 1e6) * p.input + (outputTokens / 1e6) * p.output;
  return { units: units.length, requests, images, inputTokens, usd };
}
