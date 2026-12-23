import {
  heldEntriesOf,
  type TcCopyContents,
  type DirectoryContents,
} from "./tc-copy-contents.ts";
import type { Manifest, ManifestEntry } from "./meta-files.ts";
import { numberedName, pathKeyOf } from "./paths.ts";
import { PhotoPathLayout, subdirectoryFor } from "./photo-path-layout.ts";
import type { IsIgnored } from "./tcignore.ts";

// Mirroring (backup-spec.md Section 7.1): what a backup of two TC Copies copies
// into each of them, and what it reports instead.
//
// Two paths that differ only in letter case or normalization are one path
// (turbo-collection-spec.md R-TGT-14), so a mirror matches names and
// directories by `pathKeyOf`, and writes into a TC Copy at whichever spelling
// that TC Copy already holds.

// One content file to copy into a directory: `from`, its name where it is
// copied from, and `entry`, what it is to be listed with where it goes. That
// entry holds every field of its entry in the TC Copy it comes from, its `file`
// being its name where it goes (R-BACKUP-13, meta-file-spec.md R-MFILE-10).
//
// `elsewhere` is given only where that file is copied from another directory
// than its DirectoryCopying names, since its own path has other content
// (photo-path-layout-spec.md R-PHOTO-11): that directory's path in the TC Copy
// it is copied from, and in the one it is copied to.
export type FileCopying = {
  from: string;
  entry: ManifestEntry;
  elsewhere?: { from: string; to: string };
};

// What a mirror copies into one directory of a TC Copy, from that directory in
// the other TC Copy. `from` and `to` are its paths in each TC Copy, which
// differ where those TC Copies spell it differently.
export type DirectoryCopying = {
  from: string;
  to: string;
  // Each content file to copy (R-BACKUP-4)
  files: FileCopying[];
  // Name of each receipt file to copy (verify-spec.md R-REC-6, R-REC-9)
  receiptFiles: string[];
};

// What a mirror does in one of its two TC Copies.
export type CopyPlan = {
  // Each directory to copy into
  directories: DirectoryCopying[];
  // Path of each content file here that no manifest lists, and that no file
  // of the other TC Copy is written over (R-BACKUP-12)
  unlisted: string[];
  // Each set of paths here that are one path (R-TGT-14), at which nothing
  // is copied either way
  heldTwice: string[][];
  // Each file the other TC Copy holds that has no place here, and why
  unplaced: Unplaced[];
};

// A file whose path in a TC Copy has other content, and which cannot be stored
// at `to` there either, for `reason`. `from` is its path where it is held.
export type Unplaced = {
  from: string;
  to: string;
  reason: string;
};

// A path at which two TC Copies have differing content, spelled as TC Copy `a`
// spells it, so that each of its files is a file of its own (R-BACKUP-4,
// turbo-collection-spec.md R-TGT-16). `intoA` is where TC Copy `b`'s file goes
// in `a`, and `intoB` where TC Copy `a`'s goes in `b`, each undefined where
// that file is not copied, such as where it is held there already.
export type Separation = {
  path: string;
  intoA: string | undefined;
  intoB: string | undefined;
};

// A directory whose manifests in two TC Copies name another Layout or another
// Import Source (R-BACKUP-14), spelled as TC Copy `a` spells it.
export type Mismatch = {
  path: string;
  a: Manifest;
  b: Manifest;
};

// What a mirror of TC Copies `a` and `b` does, and what it reports.
export type MirrorPlan = {
  a: CopyPlan;
  b: CopyPlan;
  separated: Separation[];
  mismatched: Mismatch[];
};

// One directory as one TC Copy holds it: `path`, where it is in that TC Copy,
// or is to go where that TC Copy does not hold it, and what it holds there.
type DirectorySide = {
  path: string;
  contents: DirectoryContents;
};

// One of a mirror's two TC Copies, and what is planned into it so far.
type MirrorSide = {
  plan: CopyPlan;
  contents: TcCopyContents;
  // Its directories' paths, grouped by key
  directories: ReadonlyMap<string, readonly string[]>;
  // Where a directory of the other TC Copy goes in it
  place: (directoryPath: string) => string;
  // `identityOf` each file it holds
  held: ReadonlySet<string>;
  // What is copied into each directory of it, under that directory's key
  copyingByKey: Map<string, DirectoryCopying>;
  // Each directory planned so far, as it holds it
  planned: DirectorySide[];
};

// A file that one TC Copy holds and the other does not, whose path in that
// other TC Copy has other content (turbo-collection-spec.md R-TGT-16).
type Clash = {
  // That file's name, its directory's path in each TC Copy, and its entry
  name: string;
  directory: { from: string; to: string };
  entry: ManifestEntry;
  // A manifest that lists it
  manifest: Manifest;
  // What its path in that other TC Copy is listed with
  inItsPlace: ManifestEntry;
};

// What clashes at one path, `path` as TC Copy `a` spells it: `b`'s file, which
// `a` lacks, and `a`'s file, which `b` lacks.
type ClashingPath = {
  path: string;
  intoA: Clash | undefined;
  intoB: Clash | undefined;
};

// What a TC Copy holds in a directory it does not have.
const Absent: DirectoryContents = {
  files: new Set(),
  manifest: undefined,
  receiptFiles: [],
};

// Plans a mirror of TC Copies whose contents are `a` and `b`. A TC Copy holds a
// content file only where that file is at its path and its directory's manifest
// lists it (R-BACKUP-4), so a file that one TC Copy has lost, while its
// manifest still lists it, is copied back from the other TC Copy where that TC
// Copy's manifest states the same checksum. Only what a TC Copy lacks is
// copied, so TC Copies in agreement have nothing copied (R-BACKUP-7).
//
// Files of differing content at one path are planned last, once every other
// file has its name, so that a number given to one of them is free
// (turbo-collection-spec.md R-TGT-16). `isIgnored` is both TC Copies' ignore
// file's test: a file is not stored where a TC Copy would ignore it.
export function planMirror(
  a: TcCopyContents,
  b: TcCopyContents,
  isIgnored: IsIgnored = () => false,
): MirrorPlan {
  const sideA = mirrorSideOf(a);
  const sideB = mirrorSideOf(b);
  const plan: MirrorPlan = {
    a: sideA.plan,
    b: sideB.plan,
    separated: [],
    mismatched: [],
  };
  const clashing: ClashingPath[] = [];

  for (const key of new Set([
    ...sideA.directories.keys(),
    ...sideB.directories.keys(),
  ])) {
    const pathsA = sideA.directories.get(key) ?? [];
    const pathsB = sideB.directories.get(key) ?? [];
    if (pathsA.length > 1) {
      plan.a.heldTwice.push([...pathsA]);
    }
    if (pathsB.length > 1) {
      plan.b.heldTwice.push([...pathsB]);
    }
    const [pathA] = pathsA;
    const [pathB] = pathsB;
    if (pathsA.length > 1 || pathsB.length > 1) {
      // Nothing is copied at such a path, and each file in it that no
      // manifest lists is still reported (R-BACKUP-12)
      for (const [side, paths] of [
        [sideA, pathsA],
        [sideB, pathsB],
      ] as const) {
        for (const path of paths) {
          const contents = side.contents.directories.get(path)!;
          side.planned.push({ path, contents });
        }
      }
      continue;
    }
    const inA =
      pathA === undefined
        ? { path: sideA.place(pathB!), contents: Absent }
        : { path: pathA, contents: a.directories.get(pathA)! };
    const inB =
      pathB === undefined
        ? { path: sideB.place(pathA!), contents: Absent }
        : { path: pathB, contents: b.directories.get(pathB)! };
    planDirectory(plan, sideA, sideB, inA, inB, clashing);
  }

  for (const { path, intoA, intoB } of clashing) {
    const separation: Separation = {
      path,
      intoA: intoA && planSeparately(sideA, sideB, intoA, isIgnored),
      intoB: intoB && planSeparately(sideB, sideA, intoB, isIgnored),
    };
    if (separation.intoA !== undefined || separation.intoB !== undefined) {
      plan.separated.push(separation);
    }
  }

  for (const side of [sideA, sideB]) {
    side.plan.directories = [...side.copyingByKey.values()].filter(
      ({ files, receiptFiles }) => files.length > 0 || receiptFiles.length > 0,
    );
    side.plan.unlisted = side.planned.flatMap((directory) =>
      unlistedIn(
        directory,
        side.copyingByKey.get(pathKeyOf(directory.path))?.files ?? [],
      ),
    );
  }
  return plan;
}

// A TC Copy whose contents are `contents`, with nothing planned into it.
function mirrorSideOf(contents: TcCopyContents): MirrorSide {
  const directories = groupByKey(contents.directories.keys(), (path) => path);
  return {
    plan: { directories: [], unlisted: [], heldTwice: [], unplaced: [] },
    contents,
    directories,
    place: placer(directories),
    held: new Set(heldEntriesOf(contents).map(identityOf)),
    copyingByKey: new Map(),
    planned: [],
  };
}

// What makes files of two entries one file, whatever path each is at: a
// checksum and a Supplied path (turbo-collection-spec.md R-TGT-15).
function identityOf(entry: ManifestEntry): string {
  return `${entry.checksum}/${pathKeyOf(entry.suppliedPath)}`;
}

// Plans what a mirror does in one directory, which TC Copy `sideA` holds as
// `inA` and TC Copy `sideB` as `inB`, and adds each path whose files clash
// there to `clashing`.
function planDirectory(
  plan: MirrorPlan,
  sideA: MirrorSide,
  sideB: MirrorSide,
  inA: DirectorySide,
  inB: DirectorySide,
  clashing: ClashingPath[],
): void {
  const intoA = copyingInto(sideA, inA.path, inB.path);
  const intoB = copyingInto(sideB, inB.path, inA.path);
  sideA.planned.push(inA);
  sideB.planned.push(inB);
  const manifestA = inA.contents.manifest;
  const manifestB = inB.contents.manifest;
  if (
    manifestA !== undefined &&
    manifestB !== undefined &&
    !haveOneProvenance(manifestA, manifestB)
  ) {
    plan.mismatched.push({ path: inA.path, a: manifestA, b: manifestB });
    return;
  }
  planContentFiles(sideA, sideB, inA, inB, intoA, intoB, clashing);
  intoA.receiptFiles = receiptFilesLacking(inB.contents, inA.contents);
  intoB.receiptFiles = receiptFilesLacking(inA.contents, inB.contents);
}

// What is copied into `side`'s directory at `to`, whose path in the other TC
// Copy is `from`, planned already or empty.
function copyingInto(
  side: MirrorSide,
  to: string,
  from: string,
): DirectoryCopying {
  const key = pathKeyOf(to);
  let copying = side.copyingByKey.get(key);
  if (copying === undefined) {
    copying = { from, to, files: [], receiptFiles: [] };
    side.copyingByKey.set(key, copying);
  }
  return copying;
}

// Whether manifests `a` and `b` of one directory name one Layout and one
// Import Source. Versions are not compared, since an import into a
// directory stamps it with its own version (import-spec.md R-SRC-16).
function haveOneProvenance(a: Manifest, b: Manifest): boolean {
  return (
    a.layout.specId === b.layout.specId &&
    a.importSource.specId === b.importSource.specId
  );
}

// Adds to `intoA` and `intoB` each content file listed in one directory that
// one TC Copy holds and the other does not, under any path (R-BACKUP-4,
// turbo-collection-spec.md R-TGT-15). One whose path in that other TC Copy has
// other content goes to `clashing` instead, whether that TC Copy still holds
// that other content or only lists it. A file which a TC Copy holds in two
// spellings goes to its plan's `heldTwice`.
function planContentFiles(
  sideA: MirrorSide,
  sideB: MirrorSide,
  inA: DirectorySide,
  inB: DirectorySide,
  intoA: DirectoryCopying,
  intoB: DirectoryCopying,
  clashing: ClashingPath[],
): void {
  const entriesA = groupByKey(
    inA.contents.manifest?.files ?? [],
    (entry) => entry.file,
  );
  const entriesB = groupByKey(
    inB.contents.manifest?.files ?? [],
    (entry) => entry.file,
  );
  const filesA = groupByKey(inA.contents.files, (name) => name);
  const filesB = groupByKey(inB.contents.files, (name) => name);

  for (const key of new Set([...entriesA.keys(), ...entriesB.keys()])) {
    const listedA = entriesA.get(key) ?? [];
    const listedB = entriesB.get(key) ?? [];
    const atA = filesA.get(key) ?? [];
    const atB = filesB.get(key) ?? [];
    const twiceInA = spellingsHeldTwice(inA.path, listedA, atA);
    const twiceInB = spellingsHeldTwice(inB.path, listedB, atB);
    if (twiceInA !== undefined) {
      sideA.plan.heldTwice.push(twiceInA);
    }
    if (twiceInB !== undefined) {
      sideB.plan.heldTwice.push(twiceInB);
    }
    if (twiceInA !== undefined || twiceInB !== undefined) {
      continue;
    }

    const [entryA] = listedA;
    const [entryB] = listedB;
    const [nameA] = atA;
    const [nameB] = atB;
    const aHolds = entryA !== undefined && nameA !== undefined;
    const bHolds = entryB !== undefined && nameB !== undefined;
    if (
      entryA !== undefined &&
      entryB !== undefined &&
      entryA.checksum !== entryB.checksum
    ) {
      clashing.push({
        path: pathOf(inA.path, entryA.file),
        intoA:
          bHolds && !sideA.held.has(identityOf(entryB))
            ? {
                name: nameB,
                directory: { from: inB.path, to: inA.path },
                entry: entryB,
                manifest: inB.contents.manifest!,
                inItsPlace: entryA,
              }
            : undefined,
        intoB:
          aHolds && !sideB.held.has(identityOf(entryA))
            ? {
                name: nameA,
                directory: { from: inA.path, to: inB.path },
                entry: entryA,
                manifest: inA.contents.manifest!,
                inItsPlace: entryB,
              }
            : undefined,
      });
    } else if (aHolds && !bHolds && !sideB.held.has(identityOf(entryA))) {
      intoB.files.push({
        from: nameA,
        entry: { ...entryA, file: nameB ?? entryB?.file ?? nameA },
      });
    } else if (bHolds && !aHolds && !sideA.held.has(identityOf(entryB))) {
      intoA.files.push({
        from: nameB,
        entry: { ...entryB, file: nameA ?? entryA?.file ?? nameB },
      });
    }
  }
}

// Plans where in TC Copy `into` a file of `clash` goes, whose path there has
// other content, and returns that place's path (turbo-collection-spec.md
// R-TGT-16): where an import into that TC Copy would put it. Under photo-path
// layout that is a subdirectory of its month, where its directories differ from
// those of whichever file is in its place (photo-path-layout-spec.md
// R-PHOTO-11). Otherwise it is its own directory, under its Supplied filename
// with a number. Undefined where nothing is copied: where that place holds its
// content already, or where nothing can be stored there, which goes to `into`'s
// plan.
function planSeparately(
  into: MirrorSide,
  from: MirrorSide,
  {
    name: nameWhereHeld,
    directory: ownDirectory,
    entry,
    manifest,
    inItsPlace,
  }: Clash,
  isIgnored: IsIgnored,
): string | undefined {
  const suppliedName = entry.suppliedPath.slice(
    entry.suppliedPath.lastIndexOf("/") + 1,
  );
  let directory = ownDirectory.to;
  let taken: ManifestEntry | undefined = inItsPlace;
  while (taken !== undefined && manifest.layout.specId === PhotoPathLayout) {
    const subdirectory = subdirectoryFor(
      directory,
      entry.suppliedPath,
      taken.suppliedPath,
    );
    if (subdirectory === undefined) {
      break;
    }
    directory = into.place(subdirectory);
    taken = entryAt(into, directory, suppliedName);
    if (taken?.checksum === entry.checksum) {
      if (isAt(into, directory, suppliedName)) {
        return undefined;
      }
      // Listed there and lost, so it is copied back there
      taken = undefined;
    }
  }
  let name = suppliedName;
  for (let number = 2; taken !== undefined; number++) {
    name = numberedName(suppliedName, number);
    taken = entryAt(into, directory, name);
  }

  const file = spellingAt(into, directory, name);
  const to = pathOf(directory, file);
  const there = into.contents.directories.get(directory)?.manifest;
  const reason =
    (into.directories.get(pathKeyOf(directory))?.length ?? 0) > 1
      ? "that directory is held in two spellings"
      : there !== undefined && !haveOneProvenance(there, manifest)
        ? "that directory holds content of another import source or another layout"
        : isIgnored(to)
          ? "a pattern in .tcignore ignores that path"
          : undefined;
  if (reason !== undefined) {
    const heldAt = pathOf(ownDirectory.from, nameWhereHeld);
    into.plan.unplaced.push({ from: heldAt, to, reason });
    return undefined;
  }
  copyingInto(into, directory, from.place(directory)).files.push({
    from: nameWhereHeld,
    entry: { ...entry, file },
    ...(directory === ownDirectory.to ? {} : { elsewhere: ownDirectory }),
  });
  return to;
}

// Entry of a file named `name`, in any spelling, in `side`'s directory at
// `directoryPath`: one planned into it, or one its manifest lists.
function entryAt(
  side: MirrorSide,
  directoryPath: string,
  name: string,
): ManifestEntry | undefined {
  const key = pathKeyOf(name);
  return [
    ...(side.copyingByKey.get(pathKeyOf(directoryPath))?.files ?? []).map(
      (file) => file.entry,
    ),
    ...(side.contents.directories.get(directoryPath)?.manifest?.files ?? []),
  ].find((entry) => pathKeyOf(entry.file) === key);
}

// Whether `side`'s directory at `directoryPath` holds a file named `name`, in
// any spelling, or one is planned into it.
function isAt(side: MirrorSide, directoryPath: string, name: string): boolean {
  const key = pathKeyOf(name);
  return [
    ...(side.contents.directories.get(directoryPath)?.files ?? []),
    ...(side.copyingByKey.get(pathKeyOf(directoryPath))?.files ?? []).map(
      (file) => file.entry.file,
    ),
  ].some((held) => pathKeyOf(held) === key);
}

// `name` as `side`'s directory at `directoryPath` spells it already, on its
// drive or in its manifest, and otherwise as given (turbo-collection-spec.md
// R-TGT-14).
function spellingAt(
  side: MirrorSide,
  directoryPath: string,
  name: string,
): string {
  const key = pathKeyOf(name);
  const contents = side.contents.directories.get(directoryPath);
  return (
    [...(contents?.files ?? [])].find((held) => pathKeyOf(held) === key) ??
    contents?.manifest?.files.find((entry) => pathKeyOf(entry.file) === key)
      ?.file ??
    name
  );
}

// Paths of what a directory at `directoryPath` holds in two spellings or
// more under one key, `listed` being its manifest's entries under that key
// and `at` its files' names: undefined where it holds one at most.
function spellingsHeldTwice(
  directoryPath: string,
  listed: readonly ManifestEntry[],
  at: readonly string[],
): string[] | undefined {
  if (listed.length <= 1 && at.length <= 1) {
    return undefined;
  }
  const names = new Set([...listed.map((entry) => entry.file), ...at]);
  return [...names].map((name) => pathOf(directoryPath, name));
}

// Paths of content files in `side` that its manifest does not list, and
// that none of `writtenOver` is copied over: an error, and copied nowhere
// (R-BACKUP-12).
function unlistedIn(
  side: DirectorySide,
  writtenOver: readonly FileCopying[],
): string[] {
  const listedOrWrittenOver = new Set([
    ...(side.contents.manifest?.files ?? []).map((entry) =>
      pathKeyOf(entry.file),
    ),
    ...writtenOver.map((file) => pathKeyOf(file.entry.file)),
  ]);
  return [...side.contents.files]
    .filter((name) => !listedOrWrittenOver.has(pathKeyOf(name)))
    .map((name) => pathOf(side.path, name));
}

// Names of receipt files `from` holds that `to` lacks (verify-spec.md
// R-REC-6).
function receiptFilesLacking(
  from: DirectoryContents,
  to: DirectoryContents,
): string[] {
  const held = new Set(to.receiptFiles.map(pathKeyOf));
  return from.receiptFiles.filter((name) => !held.has(pathKeyOf(name)));
}

// `items` grouped under the key of each one's name, which `nameOf` gives
// (R-TGT-14).
function groupByKey<T>(
  items: Iterable<T>,
  nameOf: (item: T) => string,
): Map<string, T[]> {
  return Map.groupBy(items, (item) => pathKeyOf(nameOf(item)));
}

// Where in a TC Copy each directory of the other TC Copy goes, that TC Copy's
// own directories being `directories`, grouped by key: at a spelling that TC
// Copy holds, and otherwise under where its parent goes, by its own name
// (R-TGT-14). Each place it gives a directory that TC Copy does not hold is
// kept, so that two spellings of one path go to one place.
function placer(
  directories: ReadonlyMap<string, readonly string[]>,
): (directoryPath: string) => string {
  const placed = new Map<string, string>();
  const place = (directoryPath: string): string => {
    if (directoryPath === "") {
      return "";
    }
    const key = pathKeyOf(directoryPath);
    const held = directories.get(key);
    if (held !== undefined) {
      return held.includes(directoryPath) ? directoryPath : held[0]!;
    }
    let placement = placed.get(key);
    if (placement === undefined) {
      const slash = directoryPath.lastIndexOf("/");
      placement = pathOf(
        slash === -1 ? "" : place(directoryPath.slice(0, slash)),
        directoryPath.slice(slash + 1),
      );
      placed.set(key, placement);
    }
    return placement;
  };
  return place;
}

// Path of `name` in a directory at `directoryPath` of a TC Copy.
function pathOf(directoryPath: string, name: string): string {
  return directoryPath === "" ? name : `${directoryPath}/${name}`;
}
