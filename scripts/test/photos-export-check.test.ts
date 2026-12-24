import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import {
  countExport,
  lookAtExport,
  parseCliArgs,
  waitForExport,
} from "../photos-export-check.ts";
import type { ExportLook } from "../photos-export-check.ts";

// A new, empty directory, removed when test `t` ends.
async function temporaryDirectory(t: TestContext): Promise<string> {
  const directory = await mkdtemp(
    path.join(tmpdir(), "turbo-collection-test-"),
  );
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

// A look at a folder that holds `items` photos and nothing else.
function lookOf(items: number, bytes = items): ExportLook {
  return {
    items,
    photos: items,
    livePhotos: 0,
    otherVideos: 0,
    aaeFiles: 0,
    files: items,
    bytes,
  };
}

// Waits for `expectedItems` items over `looks`, whose last look repeats, with
// no real pause. Gives what it returned or threw, and what it reported.
async function waitOver(expectedItems: number, looks: readonly ExportLook[]) {
  const reported: string[] = [];
  let looked = 0;
  const outcome = await waitForExport(
    expectedItems,
    async () => {
      const look = looks[Math.min(looked, looks.length - 1)];
      looked++;
      assert.ok(look);
      return look;
    },
    async () => {},
    (text) => reported.push(text),
  ).catch((e: unknown) => e);
  return { outcome, reported, looked };
}

test("a Live Photo is one item in two files", () => {
  assert.deepEqual(countExport(["a/IMG_1.HEIC", "a/IMG_1.mov"]), {
    items: 1,
    photos: 1,
    livePhotos: 1,
    otherVideos: 0,
    aaeFiles: 0,
  });
});

test("a video with no photo of its name beside it is an item", () => {
  const counts = countExport([
    "a/IMG_1.HEIC",
    "a/IMG_2.mov",
    "b/IMG_1.mov",
    "a/IMG_3.mp4",
  ]);
  assert.equal(counts.items, 4);
  assert.equal(counts.otherVideos, 3);
  assert.equal(counts.livePhotos, 0);
});

test("an .mp4 beside a photo of its name is an item, not a Live Photo's video", () => {
  const counts = countExport(["IMG_1.JPG", "IMG_1.mp4"]);
  assert.equal(counts.items, 2);
  assert.equal(counts.livePhotos, 0);
});

test("two photos of one name and different kinds are two items", () => {
  const counts = countExport(["IMG_1.HEIC", "IMG_1.jpg", "IMG_1.mov"]);
  assert.equal(counts.items, 2);
  assert.equal(counts.livePhotos, 1);
});

test("an .aae file and a hidden file are not items", () => {
  const counts = countExport(["IMG_1.HEIC", "IMG_O1.aae", ".DS_Store"]);
  assert.equal(counts.items, 1);
  assert.equal(counts.aaeFiles, 1);
});

test("a photo and its video pair up whatever their letter case", () => {
  assert.equal(countExport(["img_1.heic", "IMG_1.MOV"]).items, 1);
});

test("a look counts files at every depth, and their bytes", async (t) => {
  const directory = await temporaryDirectory(t);
  await mkdir(path.join(directory, "Dec 2, 2025"));
  await writeFile(path.join(directory, "IMG_1.HEIC"), "12345");
  await writeFile(path.join(directory, "Dec 2, 2025", "IMG_2.HEIC"), "123");
  await writeFile(path.join(directory, "Dec 2, 2025", "IMG_2.mov"), "12");
  assert.deepEqual(await lookAtExport(directory), {
    items: 2,
    photos: 2,
    livePhotos: 1,
    otherVideos: 0,
    aaeFiles: 0,
    files: 3,
    bytes: 10,
  });
});

test("a look at a folder that is not there is an error", async (t) => {
  const directory = await temporaryDirectory(t);
  await assert.rejects(lookAtExport(path.join(directory, "none")), /ENOENT/);
});

test("an export is whole once it holds every item and has stopped changing", async () => {
  const { outcome, reported, looked } = await waitOver(3, [
    lookOf(1),
    lookOf(3, 30),
    lookOf(3, 35),
    lookOf(3, 35),
  ]);
  assert.deepEqual(outcome, lookOf(3, 35));
  assert.deepEqual(reported, ["1 of 3 items", "3 of 3 items"]);
  assert.equal(looked, 4);
});

test("an export that stops short is an error after a quiet minute", async () => {
  const { outcome, looked } = await waitOver(5, [lookOf(1), lookOf(3)]);
  assert.match(String(outcome), /^TcError: .*3 of 5 items, 2 missing/);
  assert.equal(looked, 14);
});

test("a pause shorter than a minute does not end the wait", async () => {
  const { outcome } = await waitOver(2, [
    ...Array.from({ length: 11 }, () => lookOf(1)),
    lookOf(2),
  ]);
  assert.deepEqual(outcome, lookOf(2));
});

test("an export that holds more items than Photos named is an error", async () => {
  const { outcome } = await waitOver(2, [lookOf(3)]);
  assert.match(String(outcome), /^TcError: .*3 items, 1 more than 2/);
});

test("a command line gives a folder and a number of items", () => {
  const expected = {
    help: false,
    exportDirectory: "icloud-2025",
    expectedItems: 3558,
  };
  assert.deepEqual(parseCliArgs(["icloud-2025", "3558"]), expected);
  assert.deepEqual(parseCliArgs(["icloud-2025", "3,558"]), expected);
  assert.deepEqual(parseCliArgs(["-h"]), { help: true });
});

test("a command line that cannot be read is an error", () => {
  assert.throws(() => parseCliArgs([]), /takes a folder/);
  assert.throws(() => parseCliArgs(["icloud-2025"]), /takes a folder/);
  assert.throws(() => parseCliArgs(["my", "photos", "3558"]), /quotes/);
  for (const items of ["many", "0", "-1", "1.5", "3,55", "3558 items"]) {
    assert.throws(
      () => parseCliArgs(["icloud-2025", "--", items]),
      /not a number of items/,
    );
  }
  assert.throws(() => parseCliArgs(["icloud-2025", "3558", "--wait"]));
});
