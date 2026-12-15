export type WorkerRequest =
  | { id: number; op: "analyze"; file: File; size: { width: number; height: number } | null }
  | { id: number; op: "render"; file: File; size: { width: number; height: number } | null; side: number };

export type WorkerReply =
  | {
      id: number;
      ok: true;
      op: "analyze";
      width: number;
      height: number;
      phash: string;
      sharpness: number;
      brightness: number;
      hasCameraExif: boolean;
      exifTakenAt: string | null;
      thumb: Blob;
      heapBytes: number;
    }
  | { id: number; ok: true; op: "render"; jpeg: Blob; heapBytes: number }
  | { id: number; ok: false; error: string; heapBytes: number };

export type AnalyzeReply = Extract<WorkerReply, { op: "analyze" }>;
