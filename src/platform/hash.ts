import { createSHA256 } from "hash-wasm";

/** Streaming SHA-256: crypto.subtle.digest needs the whole file in memory, which a multi-GB
 * video cannot afford. Reads in the stream's own chunk size. */
export async function sha256OfFile(file: Blob): Promise<string> {
  const h = await createSHA256();
  h.init();
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    h.update(value);
  }
  return h.digest("hex");
}
