/**
 * BYOK API keys. Default is memory only: closing the tab forgets the key. "Remember on this
 * device" uses localStorage, readable by any script on this origin — acceptable only because
 * the CSP allows no third-party scripts. A Tauri build should replace this with the OS keychain.
 */
export type Provider = "gemini" | "claude";

const memory = new Map<Provider, string>();
const storageKey = (p: Provider) => `box-out.key.${p}`;

export const keyStore = {
  get(p: Provider): string {
    return memory.get(p) ?? localStorage.getItem(storageKey(p)) ?? "";
  },
  set(p: Provider, key: string, remember: boolean): void {
    const k = key.trim();
    if (!k) return this.clear(p);
    memory.set(p, k);
    if (remember) localStorage.setItem(storageKey(p), k);
    else localStorage.removeItem(storageKey(p));
  },
  remembered(p: Provider): boolean {
    return localStorage.getItem(storageKey(p)) !== null;
  },
  clear(p: Provider): void {
    memory.delete(p);
    localStorage.removeItem(storageKey(p));
  },
};
