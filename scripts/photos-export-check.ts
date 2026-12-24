import console from "node:console";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { setTimeout } from "node:timers/promises";
import { parseArgs } from "node:util";

import { TcError } from "./helpers/tc-error.ts";
import { pathKeyOf } from "./paths.ts";

// Says when an export from Photos on a Mac is done, and whether it is whole:
//
//   node photos-export-check.ts ~/icloud-2025 3558
//
// Photos counts items, and a Live Photo is one item in two files, a photo and
// a video. So this counts items in a folder of exported files, and compares
// them with how many Photos said it would export.
//
// A tool for whoever exports by hand. Turbo-Collection never runs it, and it
// only reads file names and sizes.

const HELP_TEXT = `Usage:
  node photos-export-check.ts [options] <export-directory> <items>

Wait for an export from Photos to finish, and check that it is whole.

  <export-directory>  Folder that holds this export and nothing else.
  <items>             How many items Photos named in File > Export > Export
                      Unmodified Originals.

Options:
  -h, --help          Show this help and exit.
`;

// How long between two looks at a folder
const SecondsBetweenLooks = 5;

// How many looks in a row find nothing new before an export that is not whole
// is an error: a minute of them
const QuietLooksBeforeError = 60 / SecondsBetweenLooks;

const VideoExtensions = new Set(
  [".mov", ".mp4", ".m4v", ".avi", ".3gp", ".mpg"].map(pathKeyOf),
);

// Which extension a Live Photo's video has
const LivePhotoVideoExtension = pathKeyOf(".mov");

// A file that holds a photo's adjustments, which is no item
const AdjustmentsExtension = pathKeyOf(".aae");

export type ExportCounts = {
  // What Photos calls items: each photo, and each video of its own
  items: number;
  photos: number;
  // Those of `photos` that have a Live Photo's video beside them
  livePhotos: number;
  // Videos that belong to no photo
  otherVideos: number;
  aaeFiles: number;
};

// One look at a folder: what it holds, and its size, which still grows while a
// last file is being written.
export type ExportLook = ExportCounts & { files: number; bytes: number };

// Counts items among `filePaths`. A `.mov` beside a photo of its own name is
// that photo's, a Live Photo's video. A video that only happens to share a
// photo's name is taken for one too, so its export counts one item short.
//
// Any file that is no video and no `.aae` counts as a photo, so that no kind of
// photo is missed. A hidden file, such as `.DS_Store`, is passed over.
export function countExport(filePaths: readonly string[]): ExportCounts {
  const photoKeys = new Set<string>();
  const videoKeys: string[] = [];
  let photos = 0;
  let otherVideos = 0;
  let aaeFiles = 0;

  for (const filePath of filePaths) {
    const { dir, name, ext, base } = path.parse(filePath);
    const extension = pathKeyOf(ext);
    const key = pathKeyOf(path.join(dir, name));
    if (base.startsWith(".")) {
      continue;
    } else if (extension === AdjustmentsExtension) {
      aaeFiles++;
    } else if (extension === LivePhotoVideoExtension) {
      videoKeys.push(key);
    } else if (VideoExtensions.has(extension)) {
      otherVideos++;
    } else {
      photos++;
      photoKeys.add(key);
    }
  }

  const livePhotos = videoKeys.filter((key) => photoKeys.has(key)).length;
  otherVideos += videoKeys.length - livePhotos;
  return {
    items: photos + otherVideos,
    photos,
    livePhotos,
    otherVideos,
    aaeFiles,
  };
}

// `filePath`'s size, or `undefined` where it is gone since its folder was
// listed, as a file still being exported can be.
async function sizeOf(filePath: string): Promise<number | undefined> {
  try {
    return (await stat(filePath)).size;
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      return undefined;
    }
    throw e;
  }
}

// Looks at every file in `exportDirectory`, at every depth, since Photos can
// put an export into subfolders.
export async function lookAtExport(
  exportDirectory: string,
): Promise<ExportLook> {
  const entries = await readdir(exportDirectory, {
    recursive: true,
    withFileTypes: true,
  });
  const filePaths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
  const sizes = await Promise.all(filePaths.map(sizeOf));
  return {
    ...countExport(filePaths.filter((_, index) => sizes[index] !== undefined)),
    files: sizes.filter((size) => size !== undefined).length,
    bytes: sizes.reduce<number>((total, size) => total + (size ?? 0), 0),
  };
}

// Looks at an export by `look`, with a `pause` after each look, until it holds
// `expectedItems` items and two looks in a row are alike, and returns its last
// look. Reports by `report` how many items it holds, each time that changes.
//
// An export that is not whole, and stays as it is for `QuietLooksBeforeError`
// looks, is an error.
export async function waitForExport(
  expectedItems: number,
  look: () => Promise<ExportLook>,
  pause: () => Promise<void>,
  report: (text: string) => void,
): Promise<ExportLook> {
  let last = await look();
  report(`${last.items} of ${expectedItems} items`);
  let quietLooks = 0;
  while (true) {
    await pause();
    const current = await look();
    if (current.items !== last.items) {
      report(`${current.items} of ${expectedItems} items`);
    }
    const isQuiet =
      current.files === last.files && current.bytes === last.bytes;
    quietLooks = isQuiet ? quietLooks + 1 : 0;
    last = current;

    if (isQuiet && current.items === expectedItems) {
      return current;
    }
    if (quietLooks === QuietLooksBeforeError) {
      throw new TcError(notWholeMessage(current.items, expectedItems));
    }
  }
}

// What is wrong with an export that stopped at `items` items, and what to do.
function notWholeMessage(items: number, expectedItems: number): string {
  const seconds = QuietLooksBeforeError * SecondsBetweenLooks;
  return items < expectedItems
    ? `this export holds ${items} of ${expectedItems} items, ${expectedItems - items} missing, and nothing new came for ${seconds} seconds. If Photos is still exporting, run this again. Otherwise export those photos again, into a new, empty folder.`
    : `this export holds ${items} items, ${items - expectedItems} more than ${expectedItems}, and nothing new came for ${seconds} seconds. Its folder may hold something else too, or Photos may have named another number of items. Export into a new, empty folder.`;
}

type PhotosExportCheckCliArgs =
  | { help: true }
  | { help: false; exportDirectory: string; expectedItems: number };

// Reads command line `args`. `<items>` may be typed as Photos shows it, with
// commas, such as 3,558.
export function parseCliArgs(
  args: readonly string[],
): PhotosExportCheckCliArgs {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { help: { type: "boolean", short: "h", default: false } },
    allowPositionals: true,
  });
  if (values.help) {
    return { help: true };
  }

  const [exportDirectory, items, ...unexpected] = positionals;
  if (exportDirectory === undefined || items === undefined) {
    throw new TcError(
      "photos-export-check takes a folder, then how many items Photos named: photos-export-check.ts <export-directory> <items>",
    );
  }
  if (unexpected.length > 0) {
    throw new TcError(
      `photos-export-check takes a folder, then a number of items, and was also given: ${unexpected.join(" ")}\nA path that holds a space needs quotes around it.`,
    );
  }
  const expectedItems = /^(\d+|\d{1,3}(,\d{3})+)$/.test(items)
    ? Number(items.replaceAll(",", ""))
    : 0;
  if (expectedItems === 0) {
    throw new TcError(
      `"${items}" is not a number of items. Give a whole number above 0, such as 3558.`,
    );
  }
  return { help: false, exportDirectory, expectedItems };
}

async function main(args: readonly string[]): Promise<void> {
  let cliArgs: PhotosExportCheckCliArgs;
  try {
    cliArgs = parseCliArgs(args);
  } catch (e) {
    console.error(HELP_TEXT);
    throw e;
  }
  if (cliArgs.help) {
    console.log(HELP_TEXT);
    return;
  }

  const { exportDirectory, expectedItems } = cliArgs;
  const whole = await waitForExport(
    expectedItems,
    () => lookAtExport(exportDirectory),
    () => setTimeout(SecondsBetweenLooks * 1000),
    (text) => console.log(text),
  );
  console.log(
    `Export complete: ${whole.photos} photos, ${whole.livePhotos} of them Live Photos, ${whole.otherVideos} other videos, ${whole.aaeFiles} .aae files`,
  );
}

// Run only when executed directly, so a test can import what it tests without
// waiting for an export.
if (import.meta.main) {
  await main(process.argv.slice(2));
}
