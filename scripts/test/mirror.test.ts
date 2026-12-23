import assert from "node:assert/strict";
import { test } from "node:test";

import type { TcCopyContents, DirectoryContents } from "../tc-copy-contents.ts";
import type { Manifest, ManifestEntry } from "../meta-files.ts";
import { planMirror } from "../mirror.ts";

// An entry listing `file`, whose checksum `checksum` stands for a SHA-256
// checksum, since a plan only compares checksums.
function entry(file: string, checksum = `checksum of ${file}`): ManifestEntry {
  return { file, size: 1, checksum, suppliedPath: `moon-laptop/${file}` };
}

// A manifest listing `entries`, of content that `importSource` placed under
// `layout`, both at `version`.
function manifest(
  entries: ManifestEntry[],
  {
    importSource = "local-folder",
    layout = "supplied-path-layout",
    version = "0.1.0-draft",
  } = {},
): Manifest {
  return {
    version: "0.1.0-draft",
    layout: { specId: layout, version },
    importSource: { specId: importSource, version },
    checksumAlgorithm: "SHA-256",
    files: entries,
  };
}

// What a directory holds: content files at their paths, by name, its
// manifest where it has one, and its receipt files.
function directory({
  files = [],
  manifest,
  receiptFiles = [],
}: {
  files?: string[];
  manifest?: Manifest;
  receiptFiles?: string[];
}): DirectoryContents {
  return { files: new Set(files), manifest, receiptFiles };
}

// A directory holding a file at its path for each of `entries`, which its
// manifest lists.
function holding(...entries: ManifestEntry[]): DirectoryContents {
  return directory({
    files: entries.map((listed) => listed.file),
    manifest: manifest(entries),
  });
}

// What a TC Copy holds: `directories`, each by its path.
function tcCopy(
  directories: Record<string, DirectoryContents>,
): TcCopyContents {
  return {
    directories: new Map(Object.entries(directories)),
    notRegular: [],
    unrecognized: [],
  };
}

// A receipt file's name, of run number `run` and TC Copy `tcCopyName`.
function receipt(run: number, tcCopyName: string, kind: string): string {
  return `receipt-20261022T150000Z-000${run}-${tcCopyName}.${kind}.json`;
}

test("R-BACKUP-4, R-BACKUP-13: a mirror copies into each TC Copy every content file the other holds and it does not, each with every field of its entry", () => {
  const dated = { ...entry("a.jpg"), date: "2024-08-01T10:00:00" };

  const plan = planMirror(
    tcCopy({
      "": directory({}),
      d: holding(dated),
      e: holding(entry("c.txt")),
    }),
    tcCopy({ "": directory({}), d: holding(entry("b.jpg")) }),
  );

  assert.deepEqual(plan.b.directories, [
    {
      from: "d",
      to: "d",
      files: [{ from: "a.jpg", entry: dated }],
      receiptFiles: [],
    },
    {
      from: "e",
      to: "e",
      files: [{ from: "c.txt", entry: entry("c.txt") }],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.a.directories, [
    {
      from: "d",
      to: "d",
      files: [{ from: "b.jpg", entry: entry("b.jpg") }],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.separated, []);
  assert.deepEqual(plan.mismatched, []);
  assert.deepEqual(plan.a.unlisted, []);
  assert.deepEqual(plan.b.unlisted, []);
});

test("R-BACKUP-7: TC Copies in agreement have nothing copied into either", () => {
  const contents = () =>
    tcCopy({
      "": directory({ receiptFiles: [receipt(1, "main", "location")] }),
      d: holding(entry("a.jpg")),
    });

  const plan = planMirror(contents(), contents());

  assert.deepEqual(plan, {
    a: { directories: [], unlisted: [], heldTwice: [], unplaced: [] },
    b: { directories: [], unlisted: [], heldTwice: [], unplaced: [] },
    separated: [],
    mismatched: [],
  });
});

test("R-BACKUP-4, R-TGT-16: files of differing content at one path are each stored in the other TC Copy under a number, whether both TC Copies hold theirs or one has lost it", () => {
  const plan = planMirror(
    tcCopy({ d: holding(entry("both.jpg", "1"), entry("one.jpg", "1")) }),
    tcCopy({
      d: directory({
        files: ["both.jpg"],
        manifest: manifest([entry("both.jpg", "2"), entry("one.jpg", "2")]),
      }),
    }),
  );

  assert.deepEqual(plan.separated, [
    { path: "d/both.jpg", intoA: "d/both-2.jpg", intoB: "d/both-2.jpg" },
    { path: "d/one.jpg", intoA: undefined, intoB: "d/one-2.jpg" },
  ]);
  assert.deepEqual(plan.a.directories, [
    {
      from: "d",
      to: "d",
      files: [
        {
          from: "both.jpg",
          entry: { ...entry("both.jpg", "2"), file: "both-2.jpg" },
        },
      ],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.b.directories, [
    {
      from: "d",
      to: "d",
      files: [
        {
          from: "both.jpg",
          entry: { ...entry("both.jpg", "1"), file: "both-2.jpg" },
        },
        {
          from: "one.jpg",
          entry: { ...entry("one.jpg", "1"), file: "one-2.jpg" },
        },
      ],
      receiptFiles: [],
    },
  ]);
});

test("R-TGT-15, R-BACKUP-7: a file each TC Copy holds under another name, or in another directory, is held in both, and nothing is copied or reported", () => {
  const cat = entry("a.jpg", "cat");
  const dog = entry("a.jpg", "dog");
  const plan = planMirror(
    tcCopy({ d: holding(cat, { ...dog, file: "a-2.jpg" }), e: holding() }),
    tcCopy({ d: holding(dog), e: holding(cat) }),
  );

  assert.deepEqual(plan.a.directories, []);
  assert.deepEqual(plan.b.directories, []);
  assert.deepEqual(plan.separated, []);
});

test("R-TGT-15: files of identical content supplied under two names are two files, and each is copied", () => {
  const plan = planMirror(
    tcCopy({ d: holding(entry("a.txt", "same"), entry("b.txt", "same")) }),
    tcCopy({ d: holding(entry("a.txt", "same")) }),
  );

  assert.deepEqual(plan.b.directories[0]!.files, [
    { from: "b.txt", entry: entry("b.txt", "same") },
  ]);
});

test("R-TGT-16: a number is given once every other file has its name, so no two files are given one name", () => {
  const plan = planMirror(
    // "a-2.jpg" here is a file supplied under that name
    tcCopy({ d: holding(entry("a.jpg", "1"), entry("a-2.jpg")) }),
    tcCopy({ d: holding(entry("a.jpg", "2")) }),
  );

  assert.deepEqual(
    plan.b.directories[0]!.files.map((file) => file.entry.file),
    ["a-2.jpg", "a-3.jpg"],
  );
  assert.deepEqual(plan.separated, [
    { path: "d/a.jpg", intoA: "d/a-3.jpg", intoB: "d/a-3.jpg" },
  ]);
});

test("R-PHOTO-11, R-TGT-16: under photo-path layout, a photo whose path has other content goes to a subdirectory named from its own directories, and to a number where none differs", () => {
  const photo = (
    file: string,
    suppliedPath: string,
    checksum: string,
  ): ManifestEntry => ({ file, size: 1, checksum, suppliedPath });
  const month = (...entries: ManifestEntry[]) =>
    directory({
      files: entries.map((listed) => listed.file),
      manifest: manifest(entries, { layout: "photo-path-layout" }),
    });
  const cat = photo("1.jpg", "trip/camera/1.jpg", "cat");
  const dog = photo("1.jpg", "trip/phone/1.jpg", "dog");
  const edited = photo("2.jpg", "trip/phone/2.jpg", "edited");
  const original = photo("2.jpg", "trip/phone/2.jpg", "original");

  const plan = planMirror(
    tcCopy({ "2021/2021-03": month(cat, edited) }),
    tcCopy({ "2021/2021-03": month(dog, original) }),
  );

  assert.deepEqual(plan.b.directories, [
    {
      from: "2021/2021-03",
      to: "2021/2021-03",
      files: [{ from: "2.jpg", entry: { ...edited, file: "2-2.jpg" } }],
      receiptFiles: [],
    },
    {
      from: "2021/2021-03/camera",
      to: "2021/2021-03/camera",
      files: [
        {
          from: "1.jpg",
          entry: cat,
          elsewhere: { from: "2021/2021-03", to: "2021/2021-03" },
        },
      ],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.separated, [
    {
      path: "2021/2021-03/1.jpg",
      intoA: "2021/2021-03/phone/1.jpg",
      intoB: "2021/2021-03/camera/1.jpg",
    },
    {
      path: "2021/2021-03/2.jpg",
      intoA: "2021/2021-03/2-2.jpg",
      intoB: "2021/2021-03/2-2.jpg",
    },
  ]);
});

test("R-TGT-16: a file whose other place its TC Copy would ignore is not copied, and is reported", () => {
  const plan = planMirror(
    tcCopy({ d: holding(entry("a.jpg", "1")) }),
    tcCopy({ d: directory({ manifest: manifest([entry("a.jpg", "2")]) }) }),
    (path) => path.endsWith("-2.jpg"),
  );

  assert.deepEqual(plan.b.directories, []);
  assert.deepEqual(plan.separated, []);
  assert.deepEqual(plan.b.unplaced, [
    {
      from: "d/a.jpg",
      to: "d/a-2.jpg",
      reason: "a pattern in .tcignore ignores that path",
    },
  ]);
});

test("R-BACKUP-4: a file a TC Copy has lost, while its manifest lists it with the checksum the other TC Copy's manifest states, is copied back, and one both have lost is not", () => {
  const plan = planMirror(
    tcCopy({
      d: directory({
        manifest: manifest([entry("lost.jpg"), entry("gone.jpg")]),
      }),
    }),
    tcCopy({
      d: directory({
        files: ["lost.jpg"],
        manifest: manifest([entry("lost.jpg"), entry("gone.jpg")]),
      }),
    }),
  );

  assert.deepEqual(plan.a.directories, [
    {
      from: "d",
      to: "d",
      files: [{ from: "lost.jpg", entry: entry("lost.jpg") }],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.b.directories, []);
});

test("R-BACKUP-12: a content file no manifest lists is copied nowhere, and is reported unless a file of the other TC Copy is written over it", () => {
  const plan = planMirror(
    tcCopy({
      d: directory({ files: ["by-hand.jpg", "left-over.jpg"] }),
      e: directory({ manifest: manifest([entry("lost.jpg")]) }),
    }),
    tcCopy({
      d: holding(entry("left-over.jpg")),
      e: directory({ files: ["lost.jpg"] }),
    }),
  );

  assert.deepEqual(plan.a.directories, [
    {
      from: "d",
      to: "d",
      files: [{ from: "left-over.jpg", entry: entry("left-over.jpg") }],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.a.unlisted, ["d/by-hand.jpg"]);
  assert.deepEqual(plan.b.directories, []);
  assert.deepEqual(plan.b.unlisted, ["e/lost.jpg"]);
});

test("R-BACKUP-14: a directory whose manifests name another import source or layout has nothing copied into it and is reported, every other directory is mirrored, and versions are not compared", () => {
  const plan = planMirror(
    tcCopy({
      d: directory({
        files: ["a.jpg", "by-hand.jpg"],
        manifest: manifest([entry("a.jpg")]),
        receiptFiles: [receipt(1, "main", "arrival")],
      }),
      e: holding(entry("c.jpg")),
      f: directory({
        files: ["x.jpg"],
        manifest: manifest([entry("x.jpg")], { version: "0.2.0" }),
      }),
    }),
    tcCopy({
      d: directory({
        files: ["b.jpg"],
        manifest: manifest([entry("b.jpg")], {
          importSource: "icloud",
          layout: "photo-path-layout",
        }),
      }),
      f: holding(entry("y.jpg")),
    }),
  );

  assert.deepEqual(
    plan.mismatched.map((mismatch) => mismatch.path),
    ["d"],
  );
  assert.deepEqual(
    plan.b.directories.map((copying) => copying.to),
    ["e", "f"],
  );
  assert.deepEqual(
    plan.a.directories.map((copying) => copying.to),
    ["f"],
  );
  assert.deepEqual(plan.a.unlisted, ["d/by-hand.jpg"]);
});

test("R-REC-6, R-REC-9: each TC Copy gets every receipt file the other holds in a directory and it lacks, the root's location receipt files among them", () => {
  const plan = planMirror(
    tcCopy({
      "": directory({ receiptFiles: [receipt(1, "main", "location")] }),
      d: directory({
        receiptFiles: [
          receipt(1, "main", "arrival"),
          receipt(2, "main", "error"),
        ],
      }),
      e: directory({ receiptFiles: [receipt(3, "main", "error")] }),
    }),
    tcCopy({
      "": directory({}),
      d: directory({
        receiptFiles: [
          receipt(2, "main", "error"),
          receipt(4, "home", "arrival"),
        ],
      }),
    }),
  );

  assert.deepEqual(plan.b.directories, [
    {
      from: "",
      to: "",
      files: [],
      receiptFiles: [receipt(1, "main", "location")],
    },
    {
      from: "d",
      to: "d",
      files: [],
      receiptFiles: [receipt(1, "main", "arrival")],
    },
    {
      from: "e",
      to: "e",
      files: [],
      receiptFiles: [receipt(3, "main", "error")],
    },
  ]);
  assert.deepEqual(plan.a.directories, [
    {
      from: "d",
      to: "d",
      files: [],
      receiptFiles: [receipt(4, "home", "arrival")],
    },
  ]);
});

test("R-TGT-14: a mirror takes names that differ only in letter case or normalization for one, and writes at the spelling a TC Copy already holds", () => {
  const cafeComposed = "café.jpg";
  const cafeDecomposed = "café.jpg";

  const plan = planMirror(
    tcCopy({
      Photos: holding(
        entry("IMG_1.jpg", "1"),
        entry(cafeComposed, "2"),
        entry("LOST.jpg", "3"),
        entry("extra.jpg", "4"),
        entry("new.jpg", "5"),
      ),
      "Photos/2024": holding(entry("a.jpg")),
    }),
    tcCopy({
      photos: directory({
        files: ["img_1.jpg", cafeDecomposed, "EXTRA.jpg"],
        manifest: manifest([
          entry("img_1.jpg", "1"),
          entry(cafeDecomposed, "2"),
          entry("lost.jpg", "3"),
        ]),
      }),
    }),
  );

  assert.deepEqual(plan.b.directories, [
    {
      from: "Photos",
      to: "photos",
      files: [
        // Respelled where a TC Copy holds another spelling, each entry keeps
        // its Supplied path
        {
          from: "LOST.jpg",
          entry: { ...entry("LOST.jpg", "3"), file: "lost.jpg" },
        },
        {
          from: "extra.jpg",
          entry: { ...entry("extra.jpg", "4"), file: "EXTRA.jpg" },
        },
        { from: "new.jpg", entry: entry("new.jpg", "5") },
      ],
      receiptFiles: [],
    },
    {
      from: "Photos/2024",
      to: "photos/2024",
      files: [{ from: "a.jpg", entry: entry("a.jpg") }],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.a.directories, []);
  assert.deepEqual(plan.b.unlisted, []);
  assert.deepEqual(plan.separated, []);
});

test("R-TGT-14, R-BACKUP-12: a path a TC Copy holds in two spellings is reported, nothing is copied at it either way, and a file in it that no manifest lists is reported", () => {
  const plan = planMirror(
    tcCopy({
      d: directory({
        files: ["a.jpg", "A.jpg", "b.jpg"],
        manifest: manifest([entry("a.jpg"), entry("b.jpg")]),
      }),
      e: holding(entry("c.jpg")),
      E: directory({
        files: ["C.jpg", "by-hand.jpg"],
        manifest: manifest([entry("C.jpg")]),
      }),
    }),
    tcCopy({ d: directory({}) }),
  );

  assert.deepEqual(plan.a.heldTwice, [
    ["d/a.jpg", "d/A.jpg"],
    ["e", "E"],
  ]);
  assert.deepEqual(plan.a.unlisted, ["E/by-hand.jpg"]);
  assert.deepEqual(plan.b.directories, [
    {
      from: "d",
      to: "d",
      files: [{ from: "b.jpg", entry: entry("b.jpg") }],
      receiptFiles: [],
    },
  ]);
  assert.deepEqual(plan.b.heldTwice, []);
});
