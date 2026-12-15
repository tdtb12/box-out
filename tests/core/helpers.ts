import type { AssetRecord } from "../../src/core/types";

export function asset(relPath: string, over: Partial<AssetRecord> = {}): AssetRecord {
  return {
    relPath, kind: "photo", companions: [], metadataSidecar: null, size: 1, lastModified: 0,
    width: 4000, height: 3000, duration: null, phash: "0000000000000000", frameHashes: null,
    sharpness: 500, brightness: 120, hasCameraExif: true, exifTakenAt: null, videoTakenAt: null, error: null,
    state: "active", takenAt: "2024-05-01T10:00:00", takenSource: "exif", day: "2024-05-01",
    title: null, takeoutUrl: null, analyzedAt: "", ...over,
  };
}
