import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  openSync,
  readSync,
  statSync,
  writeSync,
} from "node:fs";
import { parentPort } from "node:worker_threads";

// What each thread that content-files.ts starts runs: it reads one content
// file at a time, blocking only itself, and answers each task with its result.
// An error ends its thread, and reaches content-files.ts as that thread's
// `error` event.

// What a thread is asked to do, as content-files.ts' functions of these names
// describe
export type Task =
  | { name: "checksumOf"; file: string }
  | { name: "copyAndChecksum"; from: string; to: string; writesOver: boolean };

// What is read and written at a time
const buffer = Buffer.alloc(1024 * 1024);

function checksumOf(file: string): string {
  const hash = createHash("sha256");
  const descriptor = openSync(file, "r");
  try {
    let bytesRead: number;
    while ((bytesRead = readSync(descriptor, buffer)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    closeSync(descriptor);
  }
  return hash.digest("hex");
}

function copyAndChecksum(
  from: string,
  to: string,
  writesOver: boolean,
): { size: number; checksum: string } | undefined {
  const before = statSync(from);
  const hash = createHash("sha256");
  let size = 0;
  const input = openSync(from, "r");
  try {
    const output = openSync(to, writesOver ? "w" : "wx");
    try {
      let bytesRead: number;
      while ((bytesRead = readSync(input, buffer)) > 0) {
        hash.update(buffer.subarray(0, bytesRead));
        // A write may take fewer bytes than it is given.
        let offset = 0;
        while (offset < bytesRead) {
          offset += writeSync(output, buffer, offset, bytesRead - offset);
        }
        size += bytesRead;
      }
      fsyncSync(output);
    } finally {
      closeSync(output);
    }
  } finally {
    closeSync(input);
  }
  const after = statSync(from);
  if (
    after.size !== before.size ||
    after.mtimeMs !== before.mtimeMs ||
    size !== before.size
  ) {
    return undefined;
  }
  return { size, checksum: hash.digest("hex") };
}

parentPort!.on("message", (task: Task) => {
  parentPort!.postMessage(
    task.name === "checksumOf"
      ? checksumOf(task.file)
      : copyAndChecksum(task.from, task.to, task.writesOver),
  );
});
