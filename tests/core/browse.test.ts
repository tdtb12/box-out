import { describe, expect, it } from "vitest";
import { buildBrowse, buildStrip, frameCode, moveFocus, type CardRow, type DayRow } from "../../src/core/browse";
import type { Action } from "../../src/core/types";

const item = (name: string, day: string, final: Action = "keep", decision: Action | null = null) => ({ name, day, final, decision });

describe("buildBrowse", () => {
  const input = [
    item("a1", "2024-05-01"),
    item("a2", "2024-05-01", "delete"),
    item("a3", "2024-05-01", "delete", "delete"),
    item("b1", "2024-05-04"),
    // Out of sequence: joins its day instead of opening a second header.
    item("a4", "2024-05-01", "keep", "keep"),
  ];
  const model = buildBrowse(input, 2, 40, 300);

  it("emits one header per day, then rows of at most `cols` cards", () => {
    expect(model.items.map((i) => i.name)).toEqual(["a1", "a2", "a3", "a4", "b1"]);
    expect(model.rows.map((r) => (r.kind === "day" ? r.day : `${r.start}-${r.end}`))).toEqual([
      "2024-05-01", "0-2", "2-4", "2024-05-04", "4-5",
    ]);
  });

  it("counts verdicts and manual marks per day", () => {
    expect(model.rows[0]).toMatchObject({ start: 0, count: 4, keep: 2, del: 2, marked: 2 });
    expect(model.rows[3]).toMatchObject({ start: 4, count: 1, keep: 1, del: 0, marked: 0 });
    expect((model.rows[4] as CardRow).header).toBe(model.rows[3]);
  });

  it("gives cumulative offsets and each item's row", () => {
    expect([...model.offsets]).toEqual([0, 40, 340, 640, 680, 980]);
    expect([...model.rowOf]).toEqual([1, 1, 2, 2, 4]);
  });

  it("handles an empty list", () => {
    const empty = buildBrowse([], 3, 40, 300);
    expect(empty.rows).toEqual([]);
    expect([...empty.offsets]).toEqual([0]);
    expect(moveFocus(empty, 0, "down")).toBe(0);
  });
});

describe("moveFocus", () => {
  // Day 1: 5 items in rows [0,1,2] [3,4]; day 2: 3 items in row [5,6,7].
  const days = [..."aaaaa"].map((_, i) => item(`a${i}`, "d1")).concat([..."bbb"].map((_, i) => item(`b${i}`, "d2")));
  const model = buildBrowse(days, 3, 40, 300);

  it("walks left and right across day boundaries and stops at the ends", () => {
    expect(moveFocus(model, 4, "right")).toBe(5);
    expect(moveFocus(model, 5, "left")).toBe(4);
    expect(moveFocus(model, 0, "left")).toBe(0);
    expect(moveFocus(model, 7, "right")).toBe(7);
    expect(moveFocus(model, 3, "home")).toBe(0);
    expect(moveFocus(model, 3, "end")).toBe(7);
  });

  it("keeps the column when moving between rows, skipping day headers", () => {
    expect(moveFocus(model, 1, "down")).toBe(4);
    expect(moveFocus(model, 4, "down")).toBe(6);
    expect(moveFocus(model, 6, "up")).toBe(4);
    expect(moveFocus(model, 4, "up")).toBe(1);
  });

  it("lands on the last card of a shorter row and stays put at the edges", () => {
    expect(moveFocus(model, 2, "down")).toBe(4);
    expect(moveFocus(model, 1, "up")).toBe(1);
    expect(moveFocus(model, 6, "down")).toBe(6);
  });
});

describe("strip layout", () => {
  // Day 1: 3 items (0-2); day 2: 2 items (3-4).
  const days = [..."aaa"].map((_, i) => item(`a${i}`, "d1")).concat([..."bb"].map((_, i) => item(`b${i}`, "d2")));
  const model = buildBrowse(days, 4, 40, 300);
  const strip = buildStrip(model, 100, 250);

  it("puts a splice marker before each day's frames", () => {
    expect(strip.segments.map((s) => (typeof s === "number" ? s : (s as DayRow).day))).toEqual(["d1", 0, 1, 2, "d2", 3, 4]);
    expect([...strip.offsets]).toEqual([0, 100, 350, 600, 850, 950, 1200, 1450]);
    expect([...strip.segOf]).toEqual([1, 2, 3, 5, 6]);
  });

  it("names the day under any segment", () => {
    expect(strip.dayAt(0).day).toBe("d1");
    expect(strip.dayAt(3).day).toBe("d1");
    expect(strip.dayAt(4).day).toBe("d2");
    expect(strip.dayAt(6).day).toBe("d2");
  });

  it("handles an empty list", () => {
    const empty = buildStrip(buildBrowse([], 4, 40, 300), 100, 250);
    expect(empty.segments).toEqual([]);
    expect([...empty.offsets]).toEqual([0]);
  });

  it("moves left and right through every frame, and up and down by day", () => {
    expect(moveFocus(model, 2, "right", "strip")).toBe(3);
    expect(moveFocus(model, 3, "left", "strip")).toBe(2);
    expect(moveFocus(model, 1, "down", "strip")).toBe(3);
    expect(moveFocus(model, 4, "down", "strip")).toBe(4);
    // Up goes to the start of the current day first, then to the previous day.
    expect(moveFocus(model, 4, "up", "strip")).toBe(3);
    expect(moveFocus(model, 3, "up", "strip")).toBe(0);
    expect(moveFocus(model, 0, "up", "strip")).toBe(0);
  });
});

describe("frameCode", () => {
  it("numbers frames within their day, at least two digits", () => {
    expect(frameCode(0)).toBe("01");
    expect(frameCode(9)).toBe("10");
    expect(frameCode(1203)).toBe("1204");
  });
});
