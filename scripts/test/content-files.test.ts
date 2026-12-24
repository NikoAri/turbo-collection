import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  checksumOf,
  copyAndChecksum,
  FilesAtOnce,
  mapAtOnce,
} from "../content-files.ts";
import { TcError } from "../helpers/tc-error.ts";

// A new, empty directory under `tmpdir()`, removed when test `t` ends.
function temporaryDirectory(t: TestContext): string {
  const directory = mkdtempSync(path.join(tmpdir(), "turbo-collection-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("mapAtOnce: runs on every file at once, up to FilesAtOnce, and returns results in the files' order", async () => {
  const files = Array.from({ length: FilesAtOnce + 5 }, (_, index) => index);
  let running = 0;
  let mostRunning = 0;

  const results = await mapAtOnce(files, async (file) => {
    running++;
    mostRunning = Math.max(mostRunning, running);
    // An earlier file ends after a later one
    for (let turns = file % 3; turns < 3; turns++) {
      await setImmediate();
    }
    running--;
    return file * 2;
  });

  assert.equal(mostRunning, FilesAtOnce);
  assert.deepEqual(
    results,
    files.map((file) => file * 2),
  );
});

test("mapAtOnce: where one file throws, it throws that error only once no other is running", async () => {
  let running = 0;

  const mapping = mapAtOnce(["bad", "slow", "slower"], async (file) => {
    if (file === "bad") {
      throw new TcError("bad file");
    }
    running++;
    for (let turns = 0; turns < 5; turns++) {
      await setImmediate();
    }
    running--;
  });

  await assert.rejects(mapping, /bad file/);
  assert.equal(running, 0);
});

test("copyAndChecksum: a copy holds what its original does, and returns its length and checksum", async (t) => {
  const directory = temporaryDirectory(t);
  const from = path.join(directory, "from.bin");
  const to = path.join(directory, "to.bin");
  // Longer than what is read at a time, and no multiple of it
  const content = Buffer.alloc(2.5 * 1024 * 1024, "Turbo-Collection");
  writeFileSync(from, content);

  const copied = await copyAndChecksum(from, to, false);

  assert.ok(readFileSync(to).equals(content));
  assert.deepEqual(copied, {
    size: content.length,
    checksum: createHash("sha256").update(content).digest("hex"),
  });
});

test("copyAndChecksum: a file already there is written over only where writesOver", async (t) => {
  const directory = temporaryDirectory(t);
  const from = path.join(directory, "from.txt");
  const to = path.join(directory, "to.txt");
  writeFileSync(from, "new");
  writeFileSync(to, "older");

  await assert.rejects(copyAndChecksum(from, to, false), { code: "EEXIST" });
  assert.equal(readFileSync(to, "utf8"), "older");

  await copyAndChecksum(from, to, true);
  assert.equal(readFileSync(to, "utf8"), "new");
});

test("checksumOf, copyAndChecksum: a file that cannot be read throws its error, with its code, and files after it are read", async (t) => {
  const directory = temporaryDirectory(t);
  const missing = path.join(directory, "missing.txt");
  const file = path.join(directory, "a.txt");
  writeFileSync(file, "a");

  await assert.rejects(checksumOf(missing), { code: "ENOENT" });
  await assert.rejects(copyAndChecksum(missing, `${file}-2`, false), {
    code: "ENOENT",
  });
  assert.equal(
    await checksumOf(file),
    createHash("sha256").update("a").digest("hex"),
  );
});
