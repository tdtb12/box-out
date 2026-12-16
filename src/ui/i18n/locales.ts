import { type Messages, en } from "./en";
import { zhTW } from "./zh-TW";

export const LOCALES = { en, "zh-TW": zhTW } satisfies Record<string, Messages>;
export type Locale = keyof typeof LOCALES;

/** A saved choice wins; otherwise a browser whose preferred language is Chinese gets zh-TW. */
export function detectLocale(saved: string | null, languages: readonly string[]): Locale {
  if (saved && saved in LOCALES) return saved as Locale;
  return languages[0]?.toLowerCase().startsWith("zh") ? "zh-TW" : "en";
}
