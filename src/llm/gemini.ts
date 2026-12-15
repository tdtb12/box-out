import { ApiError, GoogleGenAI } from "@google/genai";
import { BATCH_VERDICT_JSON_SCHEMA, BatchVerdictSchema } from "../core/verdict";
import { type ImagePart, type JudgeResult, ProviderError, type Reviewer, blobToBase64, classify } from "./provider";

export function geminiClient(apiKey: string, fetchImpl?: typeof fetch): GoogleGenAI {
  // Retries are ours (llm/retry.ts), so one policy covers both providers.
  return new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 }, ...(fetchImpl ? { fetch: fetchImpl } : {}) } });
}

export class GeminiReviewer implements Reviewer {
  readonly source = "gemini" as const;
  constructor(
    private readonly client: GoogleGenAI,
    readonly model: string,
  ) {}

  async judge(system: string, instruction: string, parts: ImagePart[], signal: AbortSignal): Promise<JudgeResult> {
    const contents: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [{ text: instruction }];
    for (const p of parts) {
      contents.push({ text: p.description });
      contents.push({ inlineData: { mimeType: "image/jpeg", data: await blobToBase64(p.jpeg) } });
    }
    let response;
    try {
      response = await this.client.models.generateContent({
        model: this.model,
        contents: [{ role: "user", parts: contents }],
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          responseJsonSchema: BATCH_VERDICT_JSON_SCHEMA,
          temperature: 0,
          abortSignal: signal,
        },
      });
    } catch (e) {
      if (signal.aborted) throw e;
      throw classify(e instanceof ApiError ? e.status : undefined, e instanceof Error ? e.message : String(e));
    }
    const text = response.text;
    if (!text) throw new ProviderError("Gemini returned no content", "retryable");
    let parsed;
    try {
      parsed = BatchVerdictSchema.parse(JSON.parse(text));
    } catch {
      throw new ProviderError(`Gemini returned unparseable JSON: ${text.slice(0, 120)}`, "retryable");
    }
    if (!parsed.items.length) throw new ProviderError("Gemini returned an empty item list", "retryable");
    return {
      verdict: parsed,
      inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
    };
  }
}

export async function listGeminiModels(client: GoogleGenAI): Promise<string[]> {
  const names: string[] = [];
  const pager = await client.models.list();
  for await (const m of pager) {
    if (m.name?.includes("gemini") && (m.supportedActions ?? []).includes("generateContent")) names.push(m.name.replace(/^models\//, ""));
  }
  return names.sort();
}
