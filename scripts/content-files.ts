import { once } from "node:events";
import { statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { URL } from "node:url";
import { Worker } from "node:worker_threads";

import type { Task } from "./content-files-thread.ts";

// Reading and writing a content file: its checksum, and a copy of it written
// into a TC Copy. Each is done on a thread of its own, by
// content-files-thread.ts, since a checksum keeps a whole core busy.

// How many files are read or written at once: as many as this computer runs
// threads in parallel. Twice as many threads were no faster, measured on
// 2026-12-23.
export const FilesAtOnce = availableParallelism();

// Threads with nothing to do, each kept for whichever file is next
const idleThreads: Worker[] = [];

// What `task` gives, done on an idle thread, or on a new one where none is
// idle. An error there is thrown here, and ends that thread. An idle thread
// does not keep this process running.
async function runOnThread(task: Task): Promise<unknown> {
  const thread =
    idleThreads.pop() ??
    new Worker(new URL("content-files-thread.ts", import.meta.url));
  thread.ref();
  thread.postMessage(task);
  const [result] = await once(thread, "message");
  thread.unref();
  idleThreads.push(thread);
  return result;
}

// Runs `run` on every one of `files` at once, up to FilesAtOnce, and returns
// what each gave, in `files`' order. Where any throws, this throws its error
// once none is still running, so nothing is written after that.
export async function mapAtOnce<T, R>(
  files: readonly T[],
  run: (file: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  // Each runner takes whichever file is next, until none is left
  const remaining = files.entries();
  const runners = Array.from(
    { length: Math.min(FilesAtOnce, files.length) },
    async () => {
      for (const [index, file] of remaining) {
        results[index] = await run(file);
      }
    },
  );
  await Promise.allSettled(runners);
  await Promise.all(runners);
  return results;
}

// `file`'s SHA-256 checksum, in lower-case hexadecimal (meta-file-spec.md
// R-MFILE-8, R-MFILE-10).
export async function checksumOf(file: string): Promise<string> {
  return (await runOnThread({ name: "checksumOf", file })) as string;
}

// Copies a file at `from` to `to`, and returns a length and a checksum of what
// it wrote, once that is on its drive, so that what is read once is both
// written and checked. A file at `to` is written over where `writesOver`, and
// is an error otherwise. Returns undefined where `from` changed in size or
// modification time while it was read (import-spec.md R-SRC-26); what was
// written stays, a file no manifest lists (turbo-collection-spec.md R-TGT-13).
export async function copyAndChecksum(
  from: string,
  to: string,
  writesOver: boolean,
): Promise<{ size: number; checksum: string } | undefined> {
  return (await runOnThread({
    name: "copyAndChecksum",
    from,
    to,
    writesOver,
  })) as { size: number; checksum: string } | undefined;
}

// Whether `error` says that a TC Copy at `tcDirectory` cannot be written at
// all: its drive gone, read-only or full (import-spec.md R-SRC-26,
// backup-spec.md R-BACKUP-8).
export function isTcCopyUnwritable(
  error: unknown,
  tcDirectory: string,
): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOSPC" || code === "EROFS") {
    return true;
  }
  try {
    return statSync(tcDirectory, { throwIfNoEntry: false }) === undefined;
  } catch {
    return true;
  }
}
