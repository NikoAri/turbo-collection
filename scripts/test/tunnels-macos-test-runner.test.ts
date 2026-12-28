import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import {
  connectOnce,
  listWorkingTree,
  macScript,
  macTunnelIdOf,
  parseCliArgs,
  vsCodeVersionOf,
} from "../helpers/tunnels-macos-test-runner.ts";

const macTunnel = {
  tunnelId: "brave-fox-x1y2z3w.usw2",
  hostConnections: 1,
  labels: ["my-mac", "vscode-server-launcher"],
};

const offTunnel = {
  tunnelId: "quiet-owl-a1b2c3d.usw2",
  hostConnections: 0,
  labels: ["old-mac", "vscode-server-launcher"],
};

test("a single VS Code tunnel with a host connected is the Mac's", () => {
  assert.equal(
    macTunnelIdOf({ tunnels: [macTunnel] }),
    "brave-fox-x1y2z3w.usw2",
  );
});

test("a VS Code tunnel with no host connected is passed over", () => {
  assert.equal(
    macTunnelIdOf({ tunnels: [offTunnel, macTunnel] }),
    "brave-fox-x1y2z3w.usw2",
  );
});

test("no VS Code tunnel is an error", () => {
  assert.throws(() => macTunnelIdOf({ tunnels: [] }), /lists no tunnel/);
  assert.throws(() => macTunnelIdOf({}), /lists no tunnel/);
});

test("more than one VS Code tunnel with a host connected is an error naming each", () => {
  const secondTunnel = { ...macTunnel, tunnelId: "calm-elk-d4e5f6g.usw2" };
  assert.throws(
    () => macTunnelIdOf({ tunnels: [macTunnel, offTunnel, secondTunnel] }),
    /More than one VS Code tunnel.*only one: brave-fox-x1y2z3w\.usw2 \([^)]*\); calm-elk-d4e5f6g\.usw2 \([^)]*\)$/,
  );
});

test("no VS Code tunnel with a host connected is an error naming each", () => {
  assert.throws(
    () =>
      macTunnelIdOf({
        tunnels: [offTunnel, { ...macTunnel, hostConnections: 0 }],
      }),
    /not running.*quiet-owl-a1b2c3d\.usw2 \(old-mac.*brave-fox-x1y2z3w\.usw2 \(my-mac/,
  );
});

test("protocol version 6 gives VS Code's version", () => {
  assert.equal(
    vsCodeVersionOf({
      method: "version",
      params: { version: "1.150.0", protocol_version: 6 },
    }),
    "1.150.0",
  );
});

test("any protocol version but 6 is an error naming both", () => {
  for (const protocolVersion of [5, 7, "6"]) {
    assert.throws(
      () =>
        vsCodeVersionOf({
          method: "version",
          params: { version: "1.150.0", protocol_version: protocolVersion },
        }),
      new RegExp(
        `protocol version ${protocolVersion}, and this command speaks version 6 only`,
      ),
    );
  }
});

test("a first message other than version is an error", () => {
  assert.throws(
    () => vsCodeVersionOf({ method: "stream_data", params: {} }),
    /protocol version undefined/,
  );
});

test("a working tree's list holds tracked and untracked files, and no ignored or deleted one", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "tc-working-tree-"));
  t.after(() => rm(root, { recursive: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  git("init", "--quiet");
  await writeFile(join(root, ".gitignore"), "ignored.txt\n");
  await writeFile(join(root, "tracked.txt"), "");
  await writeFile(join(root, "deleted.txt"), "");
  git("add", ".gitignore", "tracked.txt", "deleted.txt");
  await rm(join(root, "deleted.txt"));
  await writeFile(join(root, "untracked é.txt"), "");
  await writeFile(join(root, "ignored.txt"), "");

  assert.deepEqual(listWorkingTree(root).sort(), [
    ".gitignore",
    "tracked.txt",
    "untracked é.txt",
  ]);
});

test("the Mac's script makes its run's folder before removing all but the newest 20, then tests", () => {
  const script = macScript("20261213T120000Z-a1b5");
  assert.match(script, /dir="\$runs\/20261213T120000Z-a1b5"/);
  const steps = [
    'mkdir -p "$dir"',
    'rm -rf -- "$runs"/*(N/On[21,-1])',
    'tar -x -f - -C "$dir"',
    "npm ci",
    "npm test",
  ];
  const positions = steps.map((step) => script.indexOf(step));
  assert.ok(!positions.includes(-1), script);
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
  );
});

// Starts a server that answers each connection with `answer`, and gives
// its port.
async function listen(
  t: TestContext,
  answer: (socket: Socket) => void,
): Promise<number> {
  const server = createServer(answer).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

test("a connection is given once its first message arrives, with that message unread", async (t) => {
  const port = await listen(t, (socket) => socket.end("first"));
  const received: Buffer[] = [];
  for await (const segment of await connectOnce(port)) {
    received.push(segment as Buffer);
  }
  assert.equal(Buffer.concat(received).toString(), "first");
});

test("a connection given keeps no time limit of its own, so a caller's is the only one", async (t) => {
  const port = await listen(t, (socket) => socket.write("first"));
  const socket = await connectOnce(port);
  t.after(() => socket.destroy());
  assert.equal(socket.timeout, 0);
  assert.equal(socket.listenerCount("timeout"), 0);
});

test("a connection that closes without a message, and a port where nothing listens, are errors", async (t) => {
  const port = await listen(t, (socket) => socket.end());
  await assert.rejects(connectOnce(port), /closed without a message/);

  const unused = createServer().listen(0, "127.0.0.1");
  await once(unused, "listening");
  const unusedPort = (unused.address() as AddressInfo).port;
  unused.close();
  await once(unused, "close");
  await assert.rejects(connectOnce(unusedPort), { code: "ECONNREFUSED" });
});

test("--connect holds a connection open, a later --no-connect overrides it, and it is off by default", () => {
  assert.equal(parseCliArgs(["--connect"]).connect, true);
  assert.equal(parseCliArgs(["--connect", "--no-connect"]).connect, false);
  assert.equal(parseCliArgs([]).connect, false);
});

test("-h asks for help, and an operand or an unknown option is an error", () => {
  assert.equal(parseCliArgs(["-h"]).help, true);
  assert.equal(parseCliArgs([]).help, false);
  assert.throws(() => parseCliArgs(["mac"]));
  assert.throws(() => parseCliArgs(["--dry-run"]));
});
