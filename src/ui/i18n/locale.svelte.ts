/** The UI language: chosen once per device, detected from the browser on a first visit. */
import type { Messages } from "./en";

import { LOCALES, type Locale, detectLocale } from "./locales";

export { LOCALES, type Locale };

const LOCALE_KEY = "box-out.locale";

function readSaved(): string | null {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
}

class I18n {
  locale = $state<Locale>(detectLocale(readSaved(), typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language]));

  /** The current locale's strings; reading it inside markup re-renders on a switch. */
  get t(): Messages {
    return LOCALES[this.locale];
  }

  set(l: Locale): void {
    this.locale = l;
    try {
      localStorage.setItem(LOCALE_KEY, l);
    } catch {
      // Storage refused: the choice lasts for this visit.
    }
    document.documentElement.lang = l;
  }
}

export const i18n = new I18n();
if (typeof document !== "undefined") document.documentElement.lang = i18n.locale;

/** The AI-language values box-out sets itself; any other value was typed by the person and is kept. */
export const AUTO_AI_LANGUAGES: readonly string[] = Object.values(LOCALES).map((m) => m.aiLanguage);
