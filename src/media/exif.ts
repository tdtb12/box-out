import exifr from "exifr";
import { parseExifDatetime } from "../core/metadata";

export interface ExifInfo {
  takenAt: string | null;
  hasCamera: boolean;
  /** EXIF orientation 1-8; 5-8 swap width and height. */
  orientation: number;
}

/** exifr reads only the header chunks it needs from a Blob, never the whole file. Raw values
 * (no Date revival) keep the camera's wall-clock time intact. */
export async function readExif(file: Blob): Promise<ExifInfo> {
  try {
    const t = await exifr.parse(file, {
      pick: ["DateTimeOriginal", "CreateDate", "OffsetTimeOriginal", "Make", "Model", "Orientation"],
      reviveValues: false,
      translateValues: false,
    });
    if (!t) return { takenAt: null, hasCamera: false, orientation: 1 };
    return {
      takenAt: parseExifDatetime(t.DateTimeOriginal ?? t.CreateDate, t.OffsetTimeOriginal),
      hasCamera: Boolean(t.Make || t.Model),
      orientation: Number(t.Orientation) || 1,
    };
  } catch {
    return { takenAt: null, hasCamera: false, orientation: 1 };
  }
}
