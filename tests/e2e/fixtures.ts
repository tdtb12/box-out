/**
 * Builds a synthetic Takeout-like library inside OPFS from the page itself: no binary
 * fixtures in the repo and no personal photos. Runs in the browser via page.evaluate.
 */
/** `lookalikes: false` leaves out IMG_0002/0003, the near-copies of IMG_0001, so nothing groups. */
export async function seedLibrary(opts: { bulk: number; lookalikes?: boolean }): Promise<string[]> {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry("library", { recursive: true }).catch(() => {});
  const lib = await root.getDirectoryHandle("library", { create: true });

  async function put(path: string, data: Blob | string) {
    const parts = path.split("/");
    const name = parts.pop()!;
    let d = lib;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(name, { create: true })).createWritable();
    await w.write(data);
    await w.close();
  }

  function scene(seed: number, opts: { w?: number; h?: number; dx?: number; blur?: number; dark?: boolean } = {}) {
    const w = opts.w ?? 1600, h = opts.h ?? 1200;
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext("2d")!;
    let s = seed * 9973;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    ctx.fillStyle = `hsl(${seed * 47 % 360} 40% 55%)`;
    ctx.fillRect(0, 0, w, h);
    if (opts.blur) ctx.filter = `blur(${opts.blur}px)`;
    ctx.translate(opts.dx ?? 0, 0);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `hsl(${rnd() * 360} 70% ${30 + rnd() * 50}%)`;
      ctx.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 300, 40 + rnd() * 300);
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, 20 + rnd() * 120, 0, 7);
      ctx.stroke();
    }
    if (opts.dark) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = "none";
      ctx.fillStyle = "rgba(0,0,0,0.97)";
      ctx.fillRect(0, 0, w, h);
    }
    return c;
  }
  const jpg = (c: OffscreenCanvas) => c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  const sidecar = (title: string, ts: number) =>
    JSON.stringify({ title, photoTakenTime: { timestamp: String(ts) }, url: `https://photos.google.com/photo/${title}` });

  const DAY1 = 1714550400 + 3600 * 3; // 2024-05-01 03:00 UTC
  const DAY2 = DAY1 + 86400 * 3;
  const dir = "Takeout/Google Photos/Trip";
  const files: string[] = [];
  const photo = async (name: string, c: OffscreenCanvas, ts: number) => {
    await put(`${dir}/${name}`, await jpg(c));
    await put(`${dir}/${name}.supplemental-metadata.json`, sidecar(name, ts));
    files.push(`${dir}/${name}`);
  };
  await photo("IMG_0001.jpg", scene(1), DAY1);
  if (opts.lookalikes !== false) {
    await photo("IMG_0002.jpg", scene(1, { dx: 6 }), DAY1 + 5);
    await photo("IMG_0003.jpg", scene(1, { dx: 3, blur: 5 }), DAY1 + 9);
  }
  await photo("IMG_0010.jpg", scene(2), DAY1 + 60);
  await photo("IMG_0011.jpg", scene(1), DAY2);
  await photo("IMG_0012.jpg", scene(3, { dark: true }), DAY2 + 60);
  await put("Screenshots/Screenshot_20240501-101500.png", await scene(4, { w: 390, h: 844 }).convertToBlob({ type: "image/png" }));
  files.push("Screenshots/Screenshot_20240501-101500.png");

  // Videos via MediaRecorder: one accidental 0.5 s clip, one normal clip.
  async function clip(seconds: number, seed: number): Promise<Blob> {
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 240;
    const ctx = c.getContext("2d")!;
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start();
    const t0 = performance.now();
    while (performance.now() - t0 < seconds * 1000) {
      ctx.fillStyle = `hsl(${(seed * 40 + (performance.now() - t0) / 10) % 360} 60% 50%)`;
      ctx.fillRect(0, 0, 320, 240);
      // Fine texture, so the clip reads as sharp to the blur heuristic.
      for (let x = 0; x < 320; x += 8) for (let y = 0; y < 240; y += 8) if ((x + y + seed * 8) % 24 === 0) ctx.fillRect(x, y, 4, 4), (ctx.fillStyle = (x / 8) % 2 ? "#000" : "#fff");
      ctx.fillStyle = "#fff";
      ctx.fillRect(((performance.now() - t0) / 5) % 320, 100, 40, 40);
      await new Promise((r) => requestAnimationFrame(r));
    }
    rec.stop();
    await stopped;
    return new Blob(chunks, { type: "video/webm" });
  }
  await put("Videos/VID_pocket.webm", await clip(0.5, 1));
  await put("Videos/VID_walk.webm", await clip(2.2, 2));
  files.push("Videos/VID_pocket.webm", "Videos/VID_walk.webm");

  for (let i = 0; i < opts.bulk; i++) await put(`Bulk/B_${String(i).padStart(4, "0")}.jpg`, await jpg(scene(100 + i, { w: 2000, h: 1500 })));
  return files;
}

/** relPath → size:sha256 of every file under the library, excluding box-out's deleted folder. */
export async function treeDigest(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
  async function walk(d: FileSystemDirectoryHandle, prefix: string) {
    for await (const [name, h] of d.entries()) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (h.kind === "directory") {
        if (rel !== "_box-out-deleted") await walk(h as FileSystemDirectoryHandle, rel);
      } else {
        const f = await (h as FileSystemFileHandle).getFile();
        const digest = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
        out[rel] = `${f.size}:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      }
    }
  }
  await walk(root, "");
  return out;
}

export async function readOpfs(path: string): Promise<string | null> {
  try {
    let d = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
    const parts = path.split("/");
    const name = parts.pop()!;
    for (const p of parts) d = await d.getDirectoryHandle(p);
    return await (await (await d.getFileHandle(name)).getFile()).text();
  } catch {
    return null;
  }
}

export async function listDir(path: string): Promise<string[]> {
  try {
    let d = await (await navigator.storage.getDirectory()).getDirectoryHandle("library");
    for (const p of path.split("/").filter(Boolean)) d = await d.getDirectoryHandle(p);
    const names: string[] = [];
    for await (const [name] of d.entries()) names.push(name);
    return names.sort();
  } catch {
    return [];
  }
}
