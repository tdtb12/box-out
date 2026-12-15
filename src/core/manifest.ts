import { type AssetRecord, type VerdictRecord, nameOf } from "./types";

export const MANIFEST_JSON = "deleted-manifest.json";
export const MANIFEST_CSV = "deleted-manifest.csv";
export const DELETE_LIST = "delete-list.txt";
export const PHOTOS_URLS = "google-photos-urls.txt";
export const MOVE_SH = "move-to-deleted.sh";
export const MOVE_PS1 = "move-to-deleted.ps1";

export interface MovedFile {
  relPath: string;
  role: "primary" | "companion";
  size: number;
  sha256: string | null; // null on the export-only path, which never reads whole files
}

export interface ManifestEntry {
  name: string;
  rel_path: string;
  kind: string;
  taken_at: string;
  title: string | null;
  takeout_url: string | null;
  category: string | null;
  reason: string | null;
  suggested_by: string | null;
  decided_by: "you" | "suggestion";
  size_bytes: number;
  files: MovedFile[];
}

export function manifestEntry(
  asset: AssetRecord,
  shown: VerdictRecord | undefined,
  decidedBy: "you" | "suggestion",
  files: MovedFile[],
): ManifestEntry {
  return {
    name: nameOf(asset.relPath),
    rel_path: asset.relPath,
    kind: asset.kind,
    taken_at: asset.takenAt,
    title: asset.title,
    takeout_url: asset.takeoutUrl,
    category: shown?.category ?? null,
    reason: shown?.reason ?? null,
    suggested_by: shown ? (shown.model ? `${shown.source}:${shown.model}` : shown.source) : null,
    decided_by: decidedBy,
    size_bytes: files.reduce((n, f) => n + f.size, 0),
    files,
  };
}

export function manifestJson(batchId: string, library: string, entries: ManifestEntry[], createdAt: string): string {
  return JSON.stringify({ batch_id: batchId, created_at: createdAt, library, files_dir: "files", assets: entries }, null, 2);
}

const CSV_COLUMNS = [
  "name", "rel_path", "kind", "taken_at", "category", "reason", "decided_by",
  "suggested_by", "size_bytes", "sha256", "companions", "title", "takeout_url",
];

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** UTF-8 with BOM so Excel opens CJK names correctly. */
export function manifestCsv(entries: ManifestEntry[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const e of entries) {
    const primary = e.files.find((f) => f.role === "primary");
    lines.push(
      [
        e.name, e.rel_path, e.kind, e.taken_at, e.category, e.reason, e.decided_by, e.suggested_by,
        e.size_bytes, primary?.sha256, e.files.filter((f) => f.role === "companion").map((f) => f.relPath).join(";"),
        e.title, e.takeout_url,
      ].map(csvCell).join(","),
    );
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/** Paths relative to the library root, companions included: `rclone delete remote:lib --files-from delete-list.txt`. */
export function deleteList(entries: ManifestEntry[]): string {
  return entries.flatMap((e) => e.files.map((f) => f.relPath + "\n")).join("");
}

export function photosUrls(entries: ManifestEntry[]): string {
  return entries.filter((e) => e.takeout_url).map((e) => e.takeout_url + "\n").join("");
}

function shQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

function psQuote(s: string): string {
  return `'${s.replaceAll("'", "''")}'`;
}

/**
 * For browsers that can only read the library: a script the user runs from the library
 * root that performs the same move Apply would. `mv -n` / `-ErrorAction Stop` keep the
 * never-overwrite rule.
 */
export function moveScriptSh(batchId: string, entries: ManifestEntry[]): string {
  const files = entries.flatMap((e) => e.files.map((f) => f.relPath));
  const out = [
    "#!/bin/sh",
    "# Run from the library root. Moves (never deletes) the files box-out marked for deletion.",
    "set -eu",
    `DEST="\${1:-../box-out-deleted/${batchId}/files}"`,
    "move() {",
    '  [ -e "$1" ] || { echo "missing: $1" >&2; return 0; }',
    '  [ -e "$DEST/$1" ] && { echo "exists, skipped: $DEST/$1" >&2; return 0; }',
    '  mkdir -p "$DEST/$(dirname "$1")"',
    '  mv -n "$1" "$DEST/$1"',
    "}",
    ...files.map((f) => `move ${shQuote(f)}`),
    'echo "Moved to $DEST"',
  ];
  return out.join("\n") + "\n";
}

export function moveScriptPs1(batchId: string, entries: ManifestEntry[]): string {
  const files = entries.flatMap((e) => e.files.map((f) => f.relPath));
  const out = [
    "# Run from the library root. Moves (never deletes) the files box-out marked for deletion.",
    `param([string]$Dest = "..\\box-out-deleted\\${batchId}\\files")`,
    "$ErrorActionPreference = 'Stop'",
    "function Move-One([string]$Rel) {",
    "  if (-not (Test-Path -LiteralPath $Rel)) { Write-Warning \"missing: $Rel\"; return }",
    "  $target = Join-Path $Dest $Rel",
    "  if (Test-Path -LiteralPath $target) { Write-Warning \"exists, skipped: $target\"; return }",
    "  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null",
    "  Move-Item -LiteralPath $Rel -Destination $target",
    "}",
    ...files.map((f) => `Move-One ${psQuote(f)}`),
    'Write-Host "Moved to $Dest"',
  ];
  return "﻿" + out.join("\r\n") + "\r\n";
}
