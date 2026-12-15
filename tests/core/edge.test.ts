import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { problems } from "../../src/core/heuristic";
import { DEFAULT_SETTINGS } from "../../src/core/types";
import { edgeRows } from "../../src/jobs/impact";
import { openLibraryDb } from "../../src/store/db";
import { asset } from "./helpers";

const rows = [
  asset("s10.jpg", { sharpness: 10 }),
  asset("s20.jpg", { sharpness: 20 }),
  asset("s40.jpg", { sharpness: 40 }),
  asset("s59.jpg", { sharpness: 59 }),
  asset("s60.jpg", { sharpness: 60 }),
  asset("s70.jpg", { sharpness: 70 }),
  asset("s90.jpg", { sharpness: 90 }),
  asset("s200.jpg", { sharpness: 200 }),
  asset("null.jpg", { sharpness: null, brightness: null }),
  asset("err.jpg", { sharpness: 50, error: "decode" }),
  asset("moved.jpg", { sharpness: 50, state: "moved" }),
  asset("v1.mp4", { kind: "video", duration: 1, sharpness: 300 }),
  asset("v3.mp4", { kind: "video", duration: 3, sharpness: 300 }),
  asset("odd.jpg", { duration: 0.5 }), // a photo with a duration never counts as a short video
];

let n = 0;
async function library() {
  const db = await openLibraryDb(`edge-${n++}`);
  const tx = db.transaction("assets", "readwrite");
  for (const r of rows) tx.store.put(r);
  await tx.done;
  return db;
}
const paths = (xs: { relPath: string }[]) => xs.map((x) => x.relPath);

describe("edgeRows", () => {
  it("raising the cut: the rows in [saved, draft) become flagged", async () => {
    const e = await edgeRows(await library(), "sharpness", 60, 95, { context: 2 });
    expect(paths(e.below)).toEqual(["s40.jpg", "s59.jpg"]);
    expect(paths(e.changed)).toEqual(["s60.jpg", "s70.jpg", "s90.jpg"]);
    expect(paths(e.above)).toEqual(["s200.jpg", "v1.mp4"]);
  });

  it("lowering the cut: the rows in [draft, saved) stop being flagged; skips errors, moved and null", async () => {
    const e = await edgeRows(await library(), "sharpness", 60, 15, { context: 2 });
    expect(paths(e.below)).toEqual(["s10.jpg"]);
    expect(paths(e.changed)).toEqual(["s20.jpg", "s40.jpg", "s59.jpg"]);
    expect(paths(e.above)).toEqual(["s60.jpg", "s70.jpg"]);
  });

  it("changed rows are exactly the ones whose problems() verdict flips", async () => {
    const e = await edgeRows(await library(), "sharpness", 60, 95, { changedCap: 99 });
    const blurry = (t: number) => new Set(rows.filter((r) => problems(r, { ...DEFAULT_SETTINGS, blurThreshold: t }).some(([c]) => c === "blurry")).map((r) => r.relPath));
    const before = blurry(60);
    const after = blurry(95);
    expect(new Set(paths(e.changed))).toEqual(new Set([...after].filter((p) => !before.has(p))));
  });

  it("caps the changed list nearest the new cut", async () => {
    const up = await edgeRows(await library(), "sharpness", 0, 100, { changedCap: 2 });
    expect(paths(up.changed)).toEqual(["s70.jpg", "s90.jpg"]);
    const down = await edgeRows(await library(), "sharpness", 100, 0, { changedCap: 2 });
    expect(paths(down.changed)).toEqual(["s10.jpg", "s20.jpg"]);
  });

  it("an unchanged value has nothing changed, only the two sides of the cut", async () => {
    const e = await edgeRows(await library(), "sharpness", 60, 60, { context: 1 });
    expect(e.changed).toEqual([]);
    expect(paths(e.below)).toEqual(["s59.jpg"]);
    expect(paths(e.above)).toEqual(["s60.jpg"]);
  });

  it("durations count videos only", async () => {
    const e = await edgeRows(await library(), "duration", 1.5, 5);
    expect(paths(e.below)).toEqual(["v1.mp4"]);
    expect(paths(e.changed)).toEqual(["v3.mp4"]);
    expect(e.changed[0]).toMatchObject({ kind: "video", value: 3 });
  });
});

describe("library DB v2", () => {
  it("adds the score indexes to an existing v1 library and covers its rows", async () => {
    const id = "upgrade";
    const v1 = await openDB(`box-out:${id}`, 1, {
      upgrade(db) {
        const a = db.createObjectStore("assets", { keyPath: "relPath" });
        a.createIndex("day", "day");
        a.createIndex("state", "state");
        db.createObjectStore("thumbs");
        db.createObjectStore("groups", { keyPath: "sig" }).createIndex("day", "day");
        db.createObjectStore("verdicts", { keyPath: "id", autoIncrement: true }).createIndex("relPath", "relPath");
        db.createObjectStore("decisions", { keyPath: "relPath" });
        db.createObjectStore("batches", { keyPath: "id" });
        db.createObjectStore("moves", { keyPath: "id", autoIncrement: true }).createIndex("batchId", "batchId");
      },
    });
    await v1.put("assets", asset("old.jpg", { sharpness: 33, brightness: 7 }));
    await v1.put("assets", asset("old.mp4", { kind: "video", duration: 2 }));
    v1.close();

    const db = await openLibraryDb(id);
    expect(db.version).toBe(2);
    expect(await db.getAllKeysFromIndex("assets", "sharpness", 33)).toEqual(["old.jpg"]);
    expect(await db.getAllKeysFromIndex("assets", "brightness", 7)).toEqual(["old.jpg"]);
    expect(await db.getAllKeysFromIndex("assets", "duration")).toEqual(["old.mp4"]);
  });
});
