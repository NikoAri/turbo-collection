import {
  closeSync,
  constants,
  copyFileSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeSync,
} from "node:fs";
import path from "node:path";

import { takeCollectionLock } from "./collection-lock.ts";
import {
  copyAndChecksum,
  isTcCopyUnwritable,
  mapAtOnce,
} from "./content-files.ts";
import {
  readTcCopy,
  tcCopyNameOfReceiptFile,
  type TcCopyContents,
} from "./tc-copy-contents.ts";
import { dateToString } from "./helpers/date-helper.ts";
import { TcError } from "./helpers/tc-error.ts";
import {
  tcCopyNameFor,
  filesNotIgnoredIn,
  writeConfigurationFile,
} from "./init.ts";
import { logger } from "./logger.ts";
import {
  contentDigestOf,
  metaDirectoryOf,
  readConfigurationFile,
  writeManifest,
  writeReceiptFile,
  type ManifestEntry,
  type TcConfig,
} from "./meta-files.ts";
import {
  planMirror,
  type CopyPlan,
  type DirectoryCopying,
  type FileCopying,
  type MirrorPlan,
} from "./mirror.ts";
import {
  configurationFileOf,
  ensureNoLinkInPath,
  ensureNotInsideTcCopy,
  isTcDirectory,
  pathKeyOf,
  tcDirectoryOrWorkingDirectory,
} from "./paths.ts";
import {
  compileIgnorePatterns,
  ignoreFileOf,
  readIgnoreFile,
} from "./tcignore.ts";
import { MetaFileSpecVersion } from "./versions.ts";

// Backup (backup-spec.md), which mirrors two TC Copies of one collection, and
// first makes one of its two directories a TC Directory where it is not one
// yet. Nothing here deletes a file (R-BACKUP-6) or needs a network
// (R-BACKUP-3): a backup reads and writes files on its two TC Copies' drives,
// and nothing else.

// What a command line gives backup.
export type BackupArgs = {
  // Two directories to mirror, at least one of them a TC Directory, the second
  // undefined where a command line leaves it out (R-BACKUP-1)
  directories: readonly [string, string | undefined];
  // --tc-copy: a name for a TC Copy this backup creates, which otherwise takes
  // its TC Directory's name (R-BACKUP-1)
  tcCopyName: string | undefined;
  // --dry-run: say what a real backup would copy, and change nothing
  // (R-BACKUP-10)
  dryRun: boolean;
};

// A name for a TC Copy that a backup creates, before that backup has read what
// its partner holds (R-BACKUP-1).
type NewTcCopyName = {
  // That name, in NFC
  tcCopyName: string;
  // Whether it is its TC Directory's name, and so is numbered where taken
  fromTcDirectory: boolean;
};

// One of a backup's two TC Copies: its root, its configuration, and what it
// held before this backup wrote anything, nothing for a TC Copy this backup
// creates.
type BackupTcCopy = {
  root: string;
  tcConfig: TcConfig;
  contents: TcCopyContents;
};

// A receipt file this backup wrote into one TC Copy, which it then writes into
// the other TC Copy too, so that both hold every receipt file (verify-spec.md
// R-REC-6).
type NewReceiptFile = {
  // The TC Copy it goes into, and its directory there
  into: BackupTcCopy;
  directory: string;
  kind: "arrival" | "error";
  tcCopyName: string;
  fields: Record<string, unknown>;
};

// What one backup does as it goes.
type BackupContext = {
  runId: string;
  dryRun: boolean;
  // How many things this backup reported as wrong
  problems: number;
  newReceiptFiles: NewReceiptFile[];
  // Path of each file copied, or that a dry run would copy, where it went
  copiedTo: Set<string>;
};

// What could not be copied out of one directory of a TC Copy, and that
// directory in the TC Copy it was to be copied to.
type MirrorErrors = { intoDirectory: string; messages: string[] };

// What a mirror copied into one TC Copy (logging-spec.md R-LOG-16).
type Copied = {
  files: number;
  bytes: number;
};

// Backs up `directories`, taking the second from this run's working directory
// where it is undefined (R-BACKUP-1, turbo-collection-core-spec.md R-CLI-22).
// `runId` names the receipt files the backup writes (meta-file-spec.md
// R-MFILE-13).
//
// Every check is made before a directory is made or a file written: the paths
// given, each TC Copy's configuration, then, holding the collection's lock, the
// ignore files and what both TC Copies hold. Then a directory that is not a TC
// Directory is made one, and each TC Copy is given what the other holds and it
// lacks. What is wrong is reported as it is found, and once all else is done,
// it ends the run with an error, so the run exits with a non-zero status
// (turbo-collection-core-spec.md R-CLI-1).
export async function backUp(
  { directories, tcCopyName: givenTcCopyName, dryRun }: BackupArgs,
  runId: string,
): Promise<void> {
  const [rootA, rootB] = [
    path.resolve(directories[0]),
    directories[1] === undefined
      ? tcDirectoryOrWorkingDirectory()
      : path.resolve(directories[1]),
  ];
  for (const root of [rootA, rootB]) {
    ensureNoLinkInPath(root);
  }
  if (rootA === rootB) {
    throw new TcError(
      `A backup mirrors two directories, and was given "${rootA}" twice.`,
    );
  }
  const isTcCopyA = isTcDirectory(rootA);
  const isTcCopyB = isTcDirectory(rootB);
  if (!isTcCopyA && !isTcCopyB) {
    throw new TcError(
      `Neither "${rootA}" nor "${rootB}" is a TC Directory, and a backup is given at least one TC Directory.`,
    );
  }
  for (const root of [rootA, rootB]) {
    ensureNotInsideTcCopy(root);
  }

  // A TC Copy's configuration is read before the lock is taken, to learn which
  // collection that TC Copy belongs to (parallel-safety-spec.md R-PARALLEL-4).
  const tcConfigA = isTcCopyA ? readConfiguration(rootA) : undefined;
  const tcConfigB = isTcCopyB ? readConfiguration(rootB) : undefined;
  if (tcConfigA !== undefined && tcConfigB !== undefined) {
    ensureOneCollection(rootA, tcConfigA, rootB, tcConfigB, givenTcCopyName);
  }
  const existingTcConfig = (tcConfigA ?? tcConfigB)!;
  const newTcCopyName =
    tcConfigA === undefined || tcConfigB === undefined
      ? nameForNewTcCopy(
          isTcCopyA ? rootB : rootA,
          existingTcConfig,
          givenTcCopyName,
        )
      : undefined;

  await using _collectionLock = await takeCollectionLock(existingTcConfig);

  const context: BackupContext = {
    runId,
    dryRun,
    problems: 0,
    newReceiptFiles: [],
    copiedTo: new Set(),
  };
  let tcCopyA: BackupTcCopy;
  let tcCopyB: BackupTcCopy;
  if (tcConfigA !== undefined && tcConfigB !== undefined) {
    ensureSameIgnorePatterns(rootA, rootB);
    tcCopyA = readBackupTcCopy(rootA, tcConfigA);
    tcCopyB = readBackupTcCopy(rootB, tcConfigB);
    ensureRegularEntriesOnly(context, tcCopyA, tcCopyB);
  } else {
    const existingRoot = isTcCopyA ? rootA : rootB;
    const newRoot = isTcCopyA ? rootB : rootA;
    ensureEmptyForNewTcCopy(newRoot, existingRoot);
    const existing = readBackupTcCopy(existingRoot, existingTcConfig);
    ensureRegularEntriesOnly(context, existing);
    const created = createTcCopy(
      context,
      newRoot,
      existing,
      newTcCopyName!.fromTcDirectory
        ? freeTcCopyName(newTcCopyName!.tcCopyName, existing)
        : newTcCopyName!.tcCopyName,
    );
    [tcCopyA, tcCopyB] = isTcCopyA ? [existing, created] : [created, existing];
  }

  const plan = planMirror(
    tcCopyA.contents,
    tcCopyB.contents,
    compileIgnorePatterns(readIgnoreFile(isTcCopyA ? rootA : rootB)),
  );
  reportPlan(context, plan, tcCopyA, tcCopyB);

  // Each TC Copy is written to in turn, and a failure against one is reported
  // and does not stop an attempt against the other (R-BACKUP-8).
  for (const [into, from, copyPlan] of [
    [tcCopyB, tcCopyA, plan.b],
    [tcCopyA, tcCopyB, plan.a],
  ] as const) {
    const copied: Copied = { files: 0, bytes: 0 };
    try {
      await mirrorInto(context, into, from, copyPlan, copied);
    } catch (e) {
      logger.error(e);
      context.problems++;
    }
    logger.log({
      event: "mirror",
      path: into.root,
      tcCopyName: into.tcConfig.tcCopyName,
      files: copied.files,
      bytes: copied.bytes,
      toString: () =>
        `${dryRun ? "Would copy" : "Copied"} ${countOfFiles(copied.files)} (${copied.bytes} bytes) into "${into.tcConfig.tcCopyName}" at ${into.root}`,
    });
  }
  writeNewReceiptFilesIntoOtherTcCopies(context);
  reportSeparated(context, plan, tcCopyA, tcCopyB);

  if (context.problems > 0) {
    throw new TcError(
      `The backup of "${rootA}" and "${rootB}" found ${countOf(context.problems, "problem")}, each named above. Everything else ${dryRun ? "would be" : "was"} backed up.`,
    );
  }
}

// "1 file", or "2 files".
function countOfFiles(count: number): string {
  return countOf(count, "file");
}

// "1 thing", or "2 things".
function countOf(count: number, thing: string): string {
  return count === 1 ? `1 ${thing}` : `${count} ${thing}s`;
}

// Reads the configuration of a TC Copy at `tcDirectory` (logging-spec.md
// R-LOG-13).
function readConfiguration(tcDirectory: string): TcConfig {
  const configurationFile = configurationFileOf(tcDirectory);
  const tcConfig = readConfigurationFile(tcDirectory);
  logger.log({
    event: "configuration",
    verbose: true,
    path: configurationFile,
    configuration: tcConfig,
    toString: () => `Read ${configurationFile}: ${JSON.stringify(tcConfig)}`,
  });
  return tcConfig;
}

// Throws where TC Copies at `rootA` and `rootB` belong to two collections
// (R-BACKUP-1), or are named alike without regard to letter case
// (meta-file-spec.md R-MFILE-19), or where `givenTcCopyName` names a TC Copy
// this backup would create, since it creates none (R-BACKUP-1).
function ensureOneCollection(
  rootA: string,
  tcConfigA: TcConfig,
  rootB: string,
  tcConfigB: TcConfig,
  givenTcCopyName: string | undefined,
): void {
  if (tcConfigA.collectionId !== tcConfigB.collectionId) {
    throw new TcError(
      `"${rootA}" holds a TC Copy of the collection "${tcConfigA.collectionName}" (${tcConfigA.collectionId}), and "${rootB}" holds a TC Copy of the collection "${tcConfigB.collectionName}" (${tcConfigB.collectionId}). A backup mirrors two TC Copies of one collection.`,
    );
  }
  if (pathKeyOf(tcConfigA.tcCopyName) === pathKeyOf(tcConfigB.tcCopyName)) {
    throw new TcError(
      `"${rootA}" and "${rootB}" are TC Copies named "${tcConfigA.tcCopyName}" and "${tcConfigB.tcCopyName}", which are one name without regard to letter case. Two TC Copies a run connects have two names.`,
    );
  }
  if (givenTcCopyName !== undefined) {
    throw new TcError(
      `--tc-copy names a TC Copy for a backup to make, and "${rootA}" and "${rootB}" are both TC Directories, so this backup makes none.`,
    );
  }
}

// The name of a new TC Copy that a backup makes at `newRoot` (R-BACKUP-1):
// `givenTcCopyName` in NFC, or else `newRoot`'s own name in NFC, which
// `freeTcCopyName` numbers once its partner has been read. A name that is
// not valid, and a given name that is the name of the TC Copy whose
// configuration is `existing`, without regard to letter case, are each an
// error (meta-file-spec.md R-MFILE-19).
function nameForNewTcCopy(
  newRoot: string,
  existing: TcConfig,
  givenTcCopyName: string | undefined,
): NewTcCopyName {
  if (givenTcCopyName === undefined) {
    const directoryName = path.basename(newRoot);
    if (directoryName === "") {
      throw new TcError(
        `"${newRoot}" has no name of its own for a new TC Copy to take. Name it with --tc-copy for where it will rest, such as --tc-copy home or --tc-copy off-site.`,
      );
    }
    try {
      return {
        tcCopyName: tcCopyNameFor(directoryName),
        fromTcDirectory: true,
      };
    } catch (e) {
      throw new TcError(
        `A backup names a new TC Copy after its directory, and "${directoryName}" cannot be a TC Copy's name. Name it with --tc-copy for where it will rest, such as --tc-copy home or --tc-copy off-site.`,
        { cause: e },
      );
    }
  }
  const tcCopyName = tcCopyNameFor(givenTcCopyName);
  if (pathKeyOf(tcCopyName) === pathKeyOf(existing.tcCopyName)) {
    throw new TcError(
      `"${givenTcCopyName}" is the name of the TC Copy this backup mirrors, without regard to letter case. Give the new TC Copy another name.`,
    );
  }
  return { tcCopyName, fromTcDirectory: false };
}

// `tcCopyName`, or else, where it is taken, the first name after it that is
// not. A name is taken where it is, without regard to letter case, `existing`'s
// name or a name that a receipt file in `existing` carries. A taken name's
// number after a final `-` is raised by one, or `-2` appended where it has none
// (R-BACKUP-1).
function freeTcCopyName(tcCopyName: string, existing: BackupTcCopy): string {
  const taken = new Set([pathKeyOf(existing.tcConfig.tcCopyName)]);
  for (const directory of existing.contents.directories.values()) {
    for (const receiptFile of directory.receiptFiles) {
      taken.add(pathKeyOf(tcCopyNameOfReceiptFile(receiptFile)));
    }
  }
  let free = tcCopyName;
  while (taken.has(pathKeyOf(free))) {
    const number = /-(\d+)$/.exec(free);
    free =
      number === null
        ? `${free}-2`
        : `${free.slice(0, number.index)}-${BigInt(number[1]!) + 1n}`;
  }
  return free;
}

// Throws where TC Copies at `rootA` and `rootB` hold different ignore patterns,
// or the same in another order, naming both ignore files (R-BACKUP-15).
function ensureSameIgnorePatterns(rootA: string, rootB: string): void {
  const patternsA = readIgnoreFile(rootA).map((pattern) => pattern.text);
  const patternsB = readIgnoreFile(rootB).map((pattern) => pattern.text);
  if (
    patternsA.length !== patternsB.length ||
    patternsA.some((pattern, index) => pattern !== patternsB[index])
  ) {
    throw new TcError(
      `The ignore files "${ignoreFileOf(rootA)}" and "${ignoreFileOf(rootB)}" hold different patterns, so nothing is backed up. A backup mirrors two TC Copies once their ignore files hold the same patterns, in the same order; a TC Copy with no ignore file holds none.`,
    );
  }
}

// Throws where `newRoot`, which is not a TC Directory, cannot become one: where
// it is something other than a directory, or holds a file at any depth that no
// pattern of the ignore file at `existingRoot` ignores, after logging every
// such file (R-BACKUP-1).
function ensureEmptyForNewTcCopy(newRoot: string, existingRoot: string): void {
  const stats = statSync(newRoot, { throwIfNoEntry: false });
  if (stats === undefined) {
    return;
  }
  if (!stats.isDirectory()) {
    throw new TcError(
      `"${newRoot}" is not a directory, so a backup cannot make a TC Copy there.`,
    );
  }
  const filesNotIgnored = filesNotIgnoredIn(
    newRoot,
    compileIgnorePatterns(readIgnoreFile(existingRoot)),
  );
  for (const file of filesNotIgnored) {
    logger.log({
      event: "file-not-ignored",
      outcome: "failure",
      path: newRoot,
      file,
      toString: () => path.join(newRoot, file),
    });
  }
  if (filesNotIgnored.length > 0) {
    throw new TcError(
      `"${newRoot}" holds ${countOfFiles(filesNotIgnored.length)} that the ignore file of "${existingRoot}" does not ignore, each named above. A backup makes a TC Copy only in a directory that holds no such file.`,
    );
  }
}

// A TC Copy at `root` whose configuration is `tcConfig`, with what it holds,
// read through its own ignore file.
function readBackupTcCopy(root: string, tcConfig: TcConfig): BackupTcCopy {
  return {
    root,
    tcConfig,
    contents: readTcCopy(root, compileIgnorePatterns(readIgnoreFile(root))),
  };
}

// Throws where any of `tcCopies` holds an entry that is neither a file nor a
// directory, such as a link, after logging each, so that nothing is written
// (turbo-collection-core-spec.md R-CLI-19).
function ensureRegularEntriesOnly(
  context: BackupContext,
  ...tcCopies: BackupTcCopy[]
): void {
  const notRegular = tcCopies.flatMap((tcCopy) => tcCopy.contents.notRegular);
  for (const entry of notRegular) {
    reportError(
      context,
      `"${entry}" is neither a file nor a directory, such as a link, which Turbo-Collection does not follow.`,
      entry,
    );
  }
  if (notRegular.length > 0) {
    throw new TcError(
      "The backup copies nothing, since a TC Copy holds entries that are neither a file nor a directory, each named above. A pattern in .tcignore passes over such an entry.",
    );
  }
}

// Makes a new TC Copy in `newRoot`, named `tcCopyName`, of the collection
// `existing` belongs to, with a duplicate of `existing`'s ignore file, where it
// has one (R-BACKUP-1, R-BACKUP-2). Its configuration file is written first,
// and only where nothing is at its path (parallel-safety-spec.md R-PARALLEL-2,
// R-PARALLEL-3). A dry run makes nothing, and says what it would make.
function createTcCopy(
  context: BackupContext,
  newRoot: string,
  existing: BackupTcCopy,
  tcCopyName: string,
): BackupTcCopy {
  const tcConfig: TcConfig = {
    version: MetaFileSpecVersion,
    collectionId: existing.tcConfig.collectionId,
    collectionName: existing.tcConfig.collectionName,
    tcCopyName,
  };
  const contents: TcCopyContents = {
    directories: new Map([
      ["", { files: new Set(), manifest: undefined, receiptFiles: [] }],
    ]),
    notRegular: [],
    unrecognized: [],
  };
  if (!context.dryRun) {
    mkdirSync(newRoot, { recursive: true });
    const configurationFile = writeConfigurationFile(newRoot, tcConfig);
    logger.log({
      event: "configuration",
      verbose: true,
      path: configurationFile,
      configuration: tcConfig,
      toString: () => `Wrote ${configurationFile}: ${JSON.stringify(tcConfig)}`,
    });
    // Copied byte for byte, and never over a file already there
    if (
      lstatSync(ignoreFileOf(existing.root), { throwIfNoEntry: false }) !==
      undefined
    ) {
      copyFileSync(
        ignoreFileOf(existing.root),
        ignoreFileOf(newRoot),
        constants.COPYFILE_EXCL,
      );
    }
  }
  logger.log(
    `${context.dryRun ? "Would create" : "Created"} for Turbo Collection named "${tcConfig.collectionName}" a TC Copy named "${tcCopyName}", in ${newRoot}`,
  );
  return { root: newRoot, tcConfig, contents };
}

// Logs `message` as an error, naming `file`, and counts it as a problem.
function reportError(
  context: BackupContext,
  message: string,
  file: string,
): void {
  logger.log({
    event: "error",
    outcome: "failure",
    message,
    path: file,
    toString: () => message,
  });
  context.problems++;
}

// Reports what `plan` found wrong in TC Copies `a` and `b`, which a mirror
// copies nowhere: a file no manifest lists (R-BACKUP-12), a file whose path has
// other content and which has no other place either, a directory of two
// provenances (R-BACKUP-14), a path held in two spellings
// (turbo-collection-spec.md R-TGT-14), and an entry of a `.turbo-collection`
// directory that is no meta file (meta-file-spec.md R-MFILE-1).
function reportPlan(
  context: BackupContext,
  plan: MirrorPlan,
  a: BackupTcCopy,
  b: BackupTcCopy,
): void {
  for (const [tcCopy, copyPlan, other] of [
    [a, plan.a, b],
    [b, plan.b, a],
  ] as const) {
    const tcCopyName = tcCopy.tcConfig.tcCopyName;
    for (const { from, to, reason } of copyPlan.unplaced) {
      const file = path.join(other.root, from);
      reportError(
        context,
        `"${file}" is not copied to TC Copy "${tcCopyName}": its path there has other content, and it cannot be stored as "${to}" either, since ${reason}.`,
        file,
      );
    }
    for (const unlisted of copyPlan.unlisted) {
      const file = path.join(tcCopy.root, unlisted);
      reportError(
        context,
        `"${file}" is listed in no manifest of TC Copy "${tcCopyName}", so it is not in the collection, and no backup copies it.`,
        file,
      );
    }
    for (const paths of copyPlan.heldTwice) {
      const files = paths.map((one) => `"${path.join(tcCopy.root, one)}"`);
      reportError(
        context,
        `TC Copy "${tcCopyName}" holds ${files.join(" and ")}, which are one path, since they differ only in letter case or normalization, so nothing is copied at it.`,
        path.join(tcCopy.root, paths[0]!),
      );
    }
    for (const file of tcCopy.contents.unrecognized) {
      reportError(
        context,
        `"${file}" is no meta file Turbo-Collection knows, so it is not read.`,
        file,
      );
    }
  }
  const nameA = a.tcConfig.tcCopyName;
  const nameB = b.tcConfig.tcCopyName;
  for (const mismatch of plan.mismatched) {
    const { a: inA, b: inB } = mismatch;
    reportError(
      context,
      `"${mismatch.path}" holds content that ${inA.importSource.specId} placed under ${inA.layout.specId} in TC Copy "${nameA}", and that ${inB.importSource.specId} placed under ${inB.layout.specId} in TC Copy "${nameB}", so no file is copied into it either way.`,
      path.join(a.root, mismatch.path),
    );
  }
}

// Reports each path at which TC Copies `a` and `b` have differing content, once
// a file of one is stored in the other (R-BACKUP-4, logging-spec.md R-LOG-20).
// It is no problem: each is a file of its own from then on, and no later backup
// reports it (turbo-collection-spec.md R-TGT-16).
function reportSeparated(
  context: BackupContext,
  plan: MirrorPlan,
  a: BackupTcCopy,
  b: BackupTcCopy,
): void {
  const nameA = a.tcConfig.tcCopyName;
  const nameB = b.tcConfig.tcCopyName;
  for (const { path: differingPath, intoA, intoB } of plan.separated) {
    const stored = [
      { into: a, from: nameB, to: intoA },
      { into: b, from: nameA, to: intoB },
    ].flatMap(({ into, from, to }) =>
      to !== undefined && context.copiedTo.has(path.join(into.root, to))
        ? [{ from, into: into.tcConfig.tcCopyName, to }]
        : [],
    );
    if (stored.length > 0) {
      logger.log({
        event: "kept-both",
        path: differingPath,
        stored,
        toString: () =>
          `"${differingPath}" is a different file in "${nameA}" and in "${nameB}". Both ${context.dryRun ? "would be" : "are"} kept: ${stored.map(({ from, into, to }) => `the one from "${from}" goes to "${to}" in "${into}"`).join(", and ")}.`,
      });
    }
  }
}

// Copies into TC Copy `into` from TC Copy `from` what `copyPlan` names, adding
// what it copies to `copied`. A TC Copy that cannot be written at all ends this
// at once, with an error (R-BACKUP-8). Directories are copied in turn, so a
// backup that is stopped keeps each one it finished, listed in its manifest
// (R-BACKUP-9). What could not be copied is recorded either way, in an error
// file of each directory of `from` it was to be copied from (meta-file-spec.md
// R-MFILE-13): one file for each, though files of one directory can go to
// several.
async function mirrorInto(
  context: BackupContext,
  into: BackupTcCopy,
  from: BackupTcCopy,
  copyPlan: CopyPlan,
  copied: Copied,
): Promise<void> {
  const errors = new Map<string, MirrorErrors>();
  try {
    for (const copying of copyPlan.directories) {
      await mirrorDirectory(context, into, from, copying, copied, errors);
    }
  } finally {
    for (const [fromDirectory, { intoDirectory, messages }] of errors) {
      recordMirrorErrors(context, fromDirectory, into, intoDirectory, {
        mirrorErrors: messages.map((message) => ({ message })),
      });
    }
  }
}

// Copies into one directory of TC Copy `into` what `copying` names. Content
// files are copied at once, each written straight to its path and checked
// against its entry as it is copied; once all of them are written, that
// directory's manifest lists those that match (R-BACKUP-9, R-BACKUP-12,
// R-BACKUP-13, turbo-collection-spec.md R-TGT-13). Then it gets its arrival
// file (verify-spec.md R-REC-5), and the receipt files the other TC Copy holds
// there (R-REC-6). A file that cannot be copied is added to `errors`, under
// its directory in TC Copy `from`.
async function mirrorDirectory(
  context: BackupContext,
  into: BackupTcCopy,
  from: BackupTcCopy,
  copying: DirectoryCopying,
  copied: Copied,
  errors: Map<string, MirrorErrors>,
): Promise<void> {
  const intoDirectory = path.join(into.root, copying.to);
  const fromDirectory = path.join(from.root, copying.from);
  const written: FileCopying[] = [];

  // A file this directory's manifest lists, and which is not here, is taken
  // out of that manifest before it is written again, so that what a stopped
  // backup leaves at its path is in no manifest, and the next backup writes
  // over it (R-BACKUP-9, turbo-collection-spec.md R-TGT-13).
  const manifest = into.contents.directories.get(copying.to)?.manifest;
  const copyingKeys = new Set(
    copying.files.map((file) => pathKeyOf(file.entry.file)),
  );
  const kept = (manifest?.files ?? []).filter(
    (entry) => !copyingKeys.has(pathKeyOf(entry.file)),
  );
  if (
    !context.dryRun &&
    manifest !== undefined &&
    kept.length < manifest.files.length
  ) {
    writeManifest(intoDirectory, { ...manifest, files: kept });
  }

  const entries = await mapAtOnce(copying.files, (file) =>
    copyFile(context, into, from, copying, file, errors),
  );
  for (const [index, file] of copying.files.entries()) {
    const entry = entries[index];
    if (entry !== undefined) {
      written.push(file);
      copied.files++;
      copied.bytes += entry.size;
      context.copiedTo.add(path.join(intoDirectory, entry.file));
    }
  }
  if (context.dryRun) {
    return;
  }

  if (written.length > 0) {
    listAndRecordArrival(context, into, from, copying, kept, written);
  }
  for (const name of copying.receiptFiles) {
    copyReceiptFile(context, into, fromDirectory, intoDirectory, name);
  }
}

// Whether `name` names a file in one directory on this system: not empty,
// not `.` or `..`, and holding no separator.
function isOneName(name: string): boolean {
  return (
    name !== "" && name !== "." && name !== ".." && path.basename(name) === name
  );
}

// Copies one content file into a directory of TC Copy `into`, and returns the
// entry it is to be listed with there, or undefined where it copied nothing
// it may list, after logging why and keeping that in `errors`. A dry run
// copies nothing, and returns what a real run would list.
async function copyFile(
  context: BackupContext,
  into: BackupTcCopy,
  from: BackupTcCopy,
  copying: DirectoryCopying,
  file: FileCopying,
  errors: Map<string, MirrorErrors>,
): Promise<ManifestEntry | undefined> {
  const own = file.elsewhere ?? copying;
  const fromDirectory = path.join(from.root, own.from);
  const source = path.join(fromDirectory, file.from);
  const target = path.join(into.root, copying.to, file.entry.file);
  const fail = (reason: string): undefined => {
    const message = `"${source}" is not copied to TC Copy "${into.tcConfig.tcCopyName}": ${reason}`;
    reportError(context, message, source);
    const recorded = errors.getOrInsert(fromDirectory, {
      intoDirectory: path.join(into.root, own.to),
      messages: [],
    });
    recorded.messages.push(message);
    return undefined;
  };

  if (!isOneName(file.entry.file)) {
    return fail(`"${file.entry.file}" is no name a file can have here.`);
  }
  // Only a file no manifest lists is written over (R-BACKUP-5,
  // turbo-collection-spec.md R-TGT-13), and the plan names each one;
  // anything else at that path stays as it is.
  const writesOver =
    into.contents.directories.get(copying.to)?.files.has(file.entry.file) ===
    true;
  const targetStats = lstatSync(target, { throwIfNoEntry: false });
  if (targetStats !== undefined && (!writesOver || !targetStats.isFile())) {
    return fail(`something else is at "${target}".`);
  }

  // A file whose length is not its entry's is copied nowhere, which a dry
  // run learns without reading its content, as a real run does (R-BACKUP-10)
  let sourceSize: number;
  try {
    sourceSize = statSync(source).size;
  } catch (e) {
    return fail(`it cannot be read (${(e as Error).message}).`);
  }
  if (sourceSize !== file.entry.size) {
    return fail(
      `it is ${sourceSize} bytes long, and its manifest says ${file.entry.size}.`,
    );
  }

  if (context.dryRun) {
    logTransfer(context, source, target, file.entry.size);
    return file.entry;
  }

  let written: { size: number; checksum: string } | undefined;
  try {
    mkdirSync(path.dirname(target), { recursive: true });
    written = await copyAndChecksum(source, target, writesOver);
  } catch (e) {
    if (isTcCopyUnwritable(e, into.root)) {
      throw new TcError(
        `TC Copy "${into.tcConfig.tcCopyName}" at "${into.root}" cannot be written: it is gone, read-only or full. Files copied before this are in the collection there.`,
        { cause: e },
      );
    }
    return fail(`it could not be written (${(e as Error).message}).`);
  }
  if (written === undefined) {
    return fail("it changed while it was read.");
  }
  if (written.checksum !== file.entry.checksum) {
    return fail(
      `its checksum is ${written.checksum}, and its manifest says ${file.entry.checksum}, so it is not listed where it was written.`,
    );
  }

  logTransfer(context, source, target, written.size);
  return file.entry;
}

// Logs a file a backup copies, or a dry run would copy (R-LOG-15).
function logTransfer(
  context: BackupContext,
  from: string,
  to: string,
  size: number,
): void {
  logger.log({
    event: "transfer",
    verbose: true,
    from,
    to,
    size,
    toString: () =>
      `${context.dryRun ? "Would copy" : "Copied"} ${from} to ${to}`,
  });
}

// Lists `written`, each a file just written, in the manifest of a directory of
// TC Copy `into`, beside `kept`, the entries it keeps for other files. A
// directory with no manifest gets one holding every field of a manifest that
// lists such a file in TC Copy `from` (R-BACKUP-13). Then writes that
// directory's arrival file over the content files it now holds
// (meta-file-spec.md R-MFILE-14, R-MFILE-15).
function listAndRecordArrival(
  context: BackupContext,
  into: BackupTcCopy,
  from: BackupTcCopy,
  copying: DirectoryCopying,
  kept: readonly ManifestEntry[],
  written: readonly FileCopying[],
): void {
  const entries = written.map((file) => file.entry);
  const intoDirectory = path.join(into.root, copying.to);
  const held = into.contents.directories.get(copying.to);
  const listedIn = (written[0]!.elsewhere ?? copying).from;
  const manifest =
    held?.manifest ?? from.contents.directories.get(listedIn)!.manifest!;
  const files = [...kept, ...entries];
  writeManifest(intoDirectory, { ...manifest, files });

  const present = new Set(
    [...(held?.files ?? []), ...entries.map((entry) => entry.file)].map(
      pathKeyOf,
    ),
  );
  const presentFiles = files.filter((entry) =>
    present.has(pathKeyOf(entry.file)),
  );
  const fields = {
    date: dateToString(new Date()),
    fileCount: presentFiles.length,
    contentDigest: contentDigestOf(presentFiles.map((entry) => entry.checksum)),
  };
  const tcCopyName = into.tcConfig.tcCopyName;
  writeReceiptFile(intoDirectory, "arrival", context.runId, tcCopyName, fields);
  context.newReceiptFiles.push({
    into: from,
    directory: path.join(from.root, copying.from),
    kind: "arrival",
    tcCopyName,
    fields,
  });
}

// Copies a receipt file named `name` from `fromDirectory`'s
// `.turbo-collection` into `intoDirectory`'s, a directory of TC Copy `into`,
// only where nothing is at its path there (verify-spec.md R-REC-6), and has
// it put on its drive. A TC Copy that cannot be written at all is an error.
function copyReceiptFile(
  context: BackupContext,
  into: BackupTcCopy,
  fromDirectory: string,
  intoDirectory: string,
  name: string,
): void {
  const source = path.join(metaDirectoryOf(fromDirectory), name);
  const target = path.join(metaDirectoryOf(intoDirectory), name);
  try {
    mkdirSync(metaDirectoryOf(intoDirectory), { recursive: true });
    const bytes = readFileSync(source);
    const descriptor = openSync(target, "wx");
    try {
      let offset = 0;
      while (offset < bytes.length) {
        offset += writeSync(descriptor, bytes, offset);
      }
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") {
      // Held there already, under a spelling that differs only in letter
      // case (turbo-collection-spec.md R-TGT-14)
      return;
    }
    if (isTcCopyUnwritable(e, into.root)) {
      throw new TcError(
        `TC Copy "${into.tcConfig.tcCopyName}" at "${into.root}" cannot be written: it is gone, read-only or full.`,
        { cause: e },
      );
    }
    reportError(
      context,
      `The receipt file "${source}" could not be copied to "${target}" (${(e as Error).message}).`,
      source,
    );
  }
}

// Writes an error file holding `fields` in `fromDirectory`, a directory of the
// TC Copy files were copied from, for this run and TC Copy `into`, which the
// errors are of (meta-file-spec.md R-MFILE-13, R-MFILE-16), then has it written
// into `intoDirectory` once both TC Copies are mirrored. Where it cannot be
// written, that is reported too.
function recordMirrorErrors(
  context: BackupContext,
  fromDirectory: string,
  into: BackupTcCopy,
  intoDirectory: string,
  fields: Record<string, unknown>,
): void {
  const tcCopyName = into.tcConfig.tcCopyName;
  try {
    writeReceiptFile(fromDirectory, "error", context.runId, tcCopyName, fields);
  } catch (e) {
    reportError(
      context,
      `The errors above could not be recorded in "${fromDirectory}" (${(e as Error).message}).`,
      fromDirectory,
    );
    return;
  }
  context.newReceiptFiles.push({
    into,
    directory: intoDirectory,
    kind: "error",
    tcCopyName,
    fields,
  });
}

// Writes each receipt file this backup wrote into one TC Copy into the other
// TC Copy too, so that both TC Copies end holding every receipt file
// (verify-spec.md R-REC-6). One that cannot be written there is reported,
// and the next backup copies it.
function writeNewReceiptFilesIntoOtherTcCopies(context: BackupContext): void {
  if (context.dryRun) {
    return;
  }
  for (const receipt of context.newReceiptFiles) {
    try {
      writeReceiptFile(
        receipt.directory,
        receipt.kind,
        context.runId,
        receipt.tcCopyName,
        receipt.fields,
      );
    } catch (e) {
      reportError(
        context,
        `A receipt file of TC Copy "${receipt.tcCopyName}" could not be written into "${receipt.directory}" of TC Copy "${receipt.into.tcConfig.tcCopyName}" (${(e as Error).message}). The next backup copies it there.`,
        receipt.directory,
      );
    }
  }
}
