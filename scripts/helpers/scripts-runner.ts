import { spawn } from "node:child_process";
import console from "node:console";
import process from "node:process";

// Runs package.json scripts at once, given their names:
//
//   node helpers/scripts-runner.ts lint:typecheck lint:spell
//
// Each one's output is printed whole as it ends, so that two never mix. One
// that fails stops no other, and makes this run exit with status 1.

export type FinishedScript = { succeeded: boolean; output: string };

// Runs package.json's `script` without blocking.
function runScript(script: string): Promise<FinishedScript> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--run", script], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (output += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (output += text));
    child.on("error", reject);
    child.on("close", (status) => resolve({ succeeded: status === 0, output }));
  });
}

// Runs every one of `scripts` at once by `run`, reporting each by `report` as
// it ends, and returns the names of those that failed.
export async function runAtOnce(
  scripts: readonly string[],
  run: (script: string) => Promise<FinishedScript>,
  report: (text: string) => void,
): Promise<string[]> {
  const failed: string[] = [];
  await Promise.all(
    scripts.map(async (script) => {
      const { succeeded, output } = await run(script);
      report(`> ${script}\n${output}`);
      if (!succeeded) {
        failed.push(script);
      }
    }),
  );
  return failed;
}

// Run only when executed directly, so a test can import `runAtOnce` without
// running a script.
if (import.meta.main) {
  const failed = await runAtOnce(process.argv.slice(2), runScript, (text) =>
    console.log(text),
  );
  if (failed.length > 0) {
    console.error(`Failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
}
