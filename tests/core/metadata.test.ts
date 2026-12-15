import { describe, expect, it } from "vitest";
import { dayOf, formatTaken, parseExifDatetime, parseMp4Time, resolveTakenAt, sidecarFields } from "../../src/core/metadata";

describe("metadata", () => {
  it("parses EXIF times as wall clock, with offset when present", () => {
    expect(parseExifDatetime("2024:05:01 23:30:00")).toBe("2024-05-01T23:30:00");
    expect(parseExifDatetime("2024:05:01 23:30:00", "+08:00")).toBe("2024-05-01T23:30:00+08:00");
    expect(parseExifDatetime("0000:00:00 00:00:00")).toBeNull();
    expect(parseExifDatetime(undefined)).toBeNull();
  });

  it("reads Takeout sidecar fields", () => {
    const f = sidecarFields({ photoTakenTime: { timestamp: "1714600000" }, title: "IMG.jpg", url: "https://photos.google.com/photo/x" });
    expect(f).toEqual({ takenAt: "2024-05-01T21:46:40.000Z", title: "IMG.jpg", url: "https://photos.google.com/photo/x" });
    expect(sidecarFields(null).takenAt).toBeNull();
  });

  it("prefers exif > sidecar > video > mtime", () => {
    expect(resolveTakenAt("2024-01-01T00:00:00", "2023-01-01T00:00:00Z", null, 0)[1]).toBe("exif");
    expect(resolveTakenAt(null, "2023-01-01T00:00:00Z", "2022-01-01T00:00:00Z", 0)[1]).toBe("sidecar");
    expect(resolveTakenAt(null, null, "2022-01-01T00:00:00Z", 0)[1]).toBe("video");
    expect(resolveTakenAt(null, null, null, Date.UTC(2020, 0, 2))).toEqual(["2020-01-02T00:00:00.000Z", "mtime"]);
  });

  it("puts zoned times on the day of the chosen zone, naive times as-is", () => {
    expect(dayOf("2024-05-01T20:00:00Z", "Asia/Taipei")).toBe("2024-05-02");
    expect(dayOf("2024-05-01T20:00:00Z", "UTC")).toBe("2024-05-01");
    expect(dayOf("2024-05-01T23:30:00", "Asia/Taipei")).toBe("2024-05-01");
  });

  it("converts mvhd seconds since 1904", () => {
    expect(parseMp4Time(2082844800 + 1714600000)).toBe("2024-05-01T21:46:40.000Z");
    expect(parseMp4Time(0)).toBeNull();
  });

  it("formats zoned times in the chosen zone and wall-clock times as written", () => {
    expect(formatTaken("2026-06-28T08:55:00.000Z", "Asia/Taipei")).toBe("2026-06-28 16:55");
    expect(formatTaken("2024-05-01T23:30:00", "Asia/Taipei")).toBe("2024-05-01 23:30");
  });
});
