import type { Source } from "../core/types";
import type { BatchVerdict } from "../core/verdict";

export interface ImagePart {
  description: string;
  jpeg: Blob;
}

export interface JudgeResult {
  verdict: BatchVerdict;
  inputTokens: number;
  outputTokens: number;
}

/** One multimodal request: a system prompt, an instruction, and indexed images. */
export interface Reviewer {
  readonly source: Exclude<Source, "heuristic">;
  readonly model: string;
  judge(system: string, instruction: string, parts: ImagePart[], signal: AbortSignal): Promise<JudgeResult>;
}

/**
 * retryable: rate limits, overload, and a 200 with no usable JSON (seen from Gemini in
 * practice). fatal: the key is wrong or lacks access — stop the whole run, not one request.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly kind: "retryable" | "fatal" | "other",
    readonly status?: number,
  ) {
    super(message);
  }
}

export const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504, 529]);
export const FATAL_STATUS = new Set([401, 403]);

export function classify(status: number | undefined, message: string): ProviderError {
  if (status !== undefined && FATAL_STATUS.has(status)) return new ProviderError(`The provider rejected the API key (${status}): ${message}`, "fatal", status);
  if (status !== undefined && RETRYABLE_STATUS.has(status)) return new ProviderError(message, "retryable", status);
  if (status === undefined) return new ProviderError(message, "retryable"); // network error
  return new ProviderError(message, "other", status);
}

export async function blobToBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
