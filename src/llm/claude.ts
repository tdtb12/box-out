import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { BatchVerdictSchema } from "../core/verdict";
import { type ImagePart, type JudgeResult, ProviderError, type Reviewer, blobToBase64, classify } from "./provider";

export function claudeClient(apiKey: string, fetchImpl?: typeof fetch): Anthropic {
  // The key is the user's own and the page has no backend; this flag is the SDK's opt-in
  // for exactly that (it sends anthropic-dangerous-direct-browser-access).
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 0, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}

export class ClaudeReviewer implements Reviewer {
  readonly source = "claude" as const;
  constructor(
    private readonly client: Anthropic,
    readonly model: string,
  ) {}

  async judge(system: string, instruction: string, parts: ImagePart[], signal: AbortSignal): Promise<JudgeResult> {
    const content: Anthropic.ContentBlockParam[] = [{ type: "text", text: instruction }];
    for (const p of parts) {
      content.push({ type: "text", text: p.description });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: await blobToBase64(p.jpeg) } });
    }
    let message;
    try {
      message = await this.client.messages.parse(
        {
          model: this.model,
          max_tokens: 4096,
          system,
          // Classification of a handful of images: low effort keeps cost and latency down.
          output_config: { effort: "low", format: zodOutputFormat(BatchVerdictSchema) },
          messages: [{ role: "user", content }],
        },
        { signal },
      );
    } catch (e) {
      if (signal.aborted) throw e;
      throw classify(e instanceof Anthropic.APIError ? e.status : undefined, e instanceof Error ? e.message : String(e));
    }
    if (message.stop_reason === "refusal") throw new ProviderError("Claude declined to judge these images", "other");
    const parsed = message.parsed_output;
    if (!parsed?.items.length) throw new ProviderError("Claude returned no usable verdicts", "retryable");
    return { verdict: parsed, inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
  }
}

export async function listClaudeModels(client: Anthropic): Promise<string[]> {
  const ids: string[] = [];
  for await (const m of client.models.list()) ids.push(m.id);
  return ids.sort();
}
