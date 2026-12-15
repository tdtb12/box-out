/**
 * Where library files come from. Everything above this module sees only relPaths, so a
 * Tauri build can add a `TauriSource` (plugin-fs) without touching scan, review or apply —
 * Tauri's macOS WebView has no File System Access API, so this seam is required, not optional.
 */
import type { FileEntry } from "../core/types";
import type { SourceKind } from "../store/db";
import { sha256OfFile } from "./hash";

/** Folder Apply creates inside the library when no separate deleted folder was chosen. */
export const DELETED_DIR_NAME = "_box-out-deleted";

export interface LibrarySource {
  readonly kind: SourceKind;
  readonly name: string;
  readonly canWrite: boolean;
  /** Every file under the root except box-out's deleted folder(s): `_box-out-deleted` at the
   * root and `excludeDir` (a relPath), when a chosen deleted folder lies inside the library. */
  walk(signal?: AbortSignal, onProgress?: (files: number) => void, excludeDir?: string): Promise<FileEntry[]>;
  getFile(relPath: string): Promise<File>;
}

export interface WritableTree {
  root: FileSystemDirectoryHandle;
}

export class HandleSource implements LibrarySource {
  readonly canWrite = true;

  constructor(
    readonly kind: "fsa" | "opfs",
    readonly root: FileSystemDirectoryHandle,
  ) {}

  get name(): string {
    return this.root.name || "library";
  }

  async walk(signal?: AbortSignal, onProgress?: (files: number) => void, excludeDir?: string): Promise<FileEntry[]> {
    const out: FileEntry[] = [];
    const stack: [FileSystemDirectoryHandle, string][] = [[this.root, ""]];
    while (stack.length) {
      signal?.throwIfAborted();
      const [dir, prefix] = stack.pop()!;
      const files: [FileSystemFileHandle, string][] = [];
      for await (const [name, handle] of dir.entries()) {
        if (name.startsWith(".")) continue;
        const rel = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === "directory") {
          if (!(prefix === "" && name === DELETED_DIR_NAME) && rel !== excludeDir) stack.push([handle as FileSystemDirectoryHandle, rel]);
        } else files.push([handle as FileSystemFileHandle, rel]);
      }
      // getFile() is metadata only (no bytes read); batching keeps the OS busy without
      // holding thousands of pending promises.
      for (let i = 0; i < files.length; i += 64) {
        const chunk = await Promise.all(
          files.slice(i, i + 64).map(async ([h, relPath]) => {
            const f = await h.getFile();
            return { relPath, size: f.size, lastModified: f.lastModified };
          }),
        );
        out.push(...chunk);
        onProgress?.(out.length);
      }
    }
    return out;
  }

  async getFile(relPath: string): Promise<File> {
    return (await fileHandle(this.root, relPath)).getFile();
  }
}

/** Read-only: Firefox, Safari, or any browser without showDirectoryPicker. */
export class InputSource implements LibrarySource {
  readonly kind = "input" as const;
  readonly canWrite = false;
  private readonly files = new Map<string, File>();

  constructor(
    readonly name: string,
    files: Iterable<[string, File]>,
  ) {
    for (const [rel, f] of files) this.files.set(rel, f);
  }

  /** `<input webkitdirectory>` prefixes every path with the picked folder's name. */
  static fromFileList(list: FileList): InputSource {
    const entries: [string, File][] = [];
    let name = "library";
    for (const f of Array.from(list)) {
      const parts = (f.webkitRelativePath || f.name).split("/");
      if (parts.length > 1) name = parts[0];
      const rel = parts.length > 1 ? parts.slice(1).join("/") : parts[0];
      if (rel.split("/")[0] === DELETED_DIR_NAME) continue;
      entries.push([rel, f]);
    }
    return new InputSource(name, entries);
  }

  async walk(): Promise<FileEntry[]> {
    return [...this.files].map(([relPath, f]) => ({ relPath, size: f.size, lastModified: f.lastModified }));
  }

  async getFile(relPath: string): Promise<File> {
    const f = this.files.get(relPath);
    if (!f) throw new Error(`Not in the picked folder: ${relPath}`);
    return f;
  }
}

/** relPath of `dir` inside `root`, or undefined when it lies elsewhere. */
export async function pathInside(root: FileSystemDirectoryHandle, dir: FileSystemDirectoryHandle): Promise<string | undefined> {
  const parts = await root.resolve(dir);
  return parts?.length ? parts.join("/") : undefined;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

export async function ensurePermission(handle: FileSystemHandle, mode: "read" | "readwrite", ask: boolean): Promise<boolean> {
  const opts = { mode } as FileSystemHandlePermissionDescriptor;
  if ((await handle.queryPermission(opts)) === "granted") return true;
  return ask ? (await handle.requestPermission(opts)) === "granted" : false;
}

export async function opfsLibraryRoot(name = "library"): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(name, { create: true });
}

function split(relPath: string): [string[], string] {
  const parts = relPath.split("/").filter(Boolean);
  const name = parts.pop();
  if (!name || parts.some((p) => p === "." || p === "..")) throw new Error(`Bad path: ${relPath}`);
  return [parts, name];
}

export async function dirAt(root: FileSystemDirectoryHandle, parts: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}

export async function fileHandle(root: FileSystemDirectoryHandle, relPath: string): Promise<FileSystemFileHandle> {
  const [parts, name] = split(relPath);
  return (await dirAt(root, parts, false)).getFileHandle(name);
}

export async function exists(root: FileSystemDirectoryHandle, relPath: string): Promise<boolean> {
  try {
    await fileHandle(root, relPath);
    return true;
  } catch (e) {
    if ((e as DOMException).name === "NotFoundError" || (e as DOMException).name === "TypeMismatchError") return false;
    throw e;
  }
}

export async function writeText(root: FileSystemDirectoryHandle, relPath: string, text: string): Promise<void> {
  const [parts, name] = split(relPath);
  const fh = await (await dirAt(root, parts, true)).getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}

/**
 * Move one file, never overwriting. Uses the native move when the browser has one; otherwise
 * streams a copy, verifies size and SHA-256 against the source, and only then removes the
 * source — the original is never removed before an identical copy exists.
 */
export async function moveFile(
  srcRoot: FileSystemDirectoryHandle,
  srcRel: string,
  dstRoot: FileSystemDirectoryHandle,
  dstRel: string,
  expectedSha256: string,
): Promise<void> {
  if (await exists(dstRoot, dstRel)) throw new Error(`${dstRel} already exists; refusing to overwrite`);
  const [srcParts, srcName] = split(srcRel);
  const [dstParts, dstName] = split(dstRel);
  const srcDir = await dirAt(srcRoot, srcParts, false);
  const src = await srcDir.getFileHandle(srcName);
  const dstDir = await dirAt(dstRoot, dstParts, true);

  const native = (src as FileSystemFileHandle & { move?: (dir: FileSystemDirectoryHandle, name: string) => Promise<void> }).move;
  if (native) {
    try {
      await native.call(src, dstDir, dstName);
      return;
    } catch (e) {
      // Some builds only move within one root (OPFS or a single picked folder); fall back.
      if ((e as DOMException).name === "NoModificationAllowedError") throw e;
    }
  }
  const file = await src.getFile();
  const dst = await dstDir.getFileHandle(dstName, { create: true });
  try {
    const w = await dst.createWritable();
    await file.stream().pipeTo(w);
    const copy = await dst.getFile();
    if (copy.size !== file.size || (await sha256OfFile(copy)) !== expectedSha256) throw new Error(`copy of ${srcRel} did not verify; source left in place`);
  } catch (e) {
    await dstDir.removeEntry(dstName).catch(() => {});
    throw e;
  }
  await srcDir.removeEntry(srcName);
}

/** Remove empty folders under `relDir` (deepest first), leaving `relDir`'s parent alone. */
export async function pruneEmptyDirs(root: FileSystemDirectoryHandle, relDir: string): Promise<void> {
  const parts = relDir.split("/").filter(Boolean);
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await dirAt(root, parts, false);
  } catch {
    return;
  }
  async function prune(d: FileSystemDirectoryHandle): Promise<boolean> {
    let empty = true;
    for await (const [name, h] of d.entries()) {
      if (h.kind === "directory" && (await prune(h as FileSystemDirectoryHandle))) await d.removeEntry(name);
      else empty = false;
    }
    return empty;
  }
  if ((await prune(dir)) && parts.length) {
    const parent = await dirAt(root, parts.slice(0, -1), false);
    await parent.removeEntry(parts[parts.length - 1]);
  }
}
