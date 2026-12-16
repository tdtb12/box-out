import type { ReasonCode } from "../../core/types";
import type { Messages } from "./en";

/** A suggestion's reason in the UI language: heuristic verdicts carry a code that is worded here;
 * AI reasons, and heuristic rows saved before codes existed, show their stored text. */
export function reasonText(t: Messages, shown: { reason: string; code?: ReasonCode }): string {
  return shown.code ? t.reason[shown.code.key](shown.code.params ?? {}) : shown.reason;
}
