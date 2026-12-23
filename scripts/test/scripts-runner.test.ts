import assert from "node:assert/strict";
import { test } from "node:test";

import { runAtOnce } from "../helpers/scripts-runner.ts";

test("runAtOnce: every script starts before any ends", async () => {
  const events: string[] = [];

  const failed = await runAtOnce(
    ["a", "b"],
    async (script) => {
      events.push(`start ${script}`);
      await Promise.resolve();
      events.push(`end ${script}`);
      return { succeeded: true, output: "" };
    },
    () => {},
  );

  assert.deepEqual(failed, []);
  assert.deepEqual(events, ["start a", "start b", "end a", "end b"]);
});

test("runAtOnce: a script that fails is named, and every other is still reported", async () => {
  const reports: string[] = [];

  const failed = await runAtOnce(
    ["a", "b"],
    async (script) => ({ succeeded: script !== "a", output: `ran ${script}` }),
    (text) => reports.push(text),
  );

  assert.deepEqual(failed, ["a"]);
  assert.deepEqual(reports, ["> a\nran a", "> b\nran b"]);
});
