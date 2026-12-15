import { app } from "./state.svelte";

/**
 * Svelte action: load a stored thumbnail into an <img> while it is mounted. The object URL
 * is revoked on unmount, so a scrolled-away card releases its blob.
 */
export function thumb(node: HTMLImageElement, relPath: string) {
  let url: string | null = null;
  let token = 0;
  const release = () => {
    if (url) URL.revokeObjectURL(url);
    url = null;
  };
  const load = async (p: string) => {
    const mine = ++token;
    const blob = await app.db?.get("thumbs", p);
    if (mine !== token) return;
    release();
    if (blob) {
      url = URL.createObjectURL(blob);
      node.src = url;
    } else node.removeAttribute("src");
  };
  void load(relPath);
  return {
    update(p: string) {
      void load(p);
    },
    destroy() {
      token++;
      release();
    },
  };
}
