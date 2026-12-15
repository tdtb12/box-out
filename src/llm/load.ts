/** Provider SDKs are loaded only when a Full run needs them, so a Local run downloads no AI code. */
import type { Reviewer } from "./provider";

export async function makeReviewer(provider: "gemini" | "claude", apiKey: string, model: string): Promise<Reviewer> {
  if (provider === "gemini") {
    const g = await import("./gemini");
    return new g.GeminiReviewer(g.geminiClient(apiKey), model);
  }
  const c = await import("./claude");
  return new c.ClaudeReviewer(c.claudeClient(apiKey), model);
}

export async function listModels(provider: "gemini" | "claude", apiKey: string): Promise<string[]> {
  if (provider === "gemini") {
    const g = await import("./gemini");
    return g.listGeminiModels(g.geminiClient(apiKey));
  }
  const c = await import("./claude");
  return c.listClaudeModels(c.claudeClient(apiKey));
}
