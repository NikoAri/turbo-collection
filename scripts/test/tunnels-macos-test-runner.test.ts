import assert from "node:assert/strict";
import { test } from "node:test";

import {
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

test("a single VS Code tunnel with a host connected is the Mac's", () => {
  assert.equal(
    macTunnelIdOf({ tunnels: [macTunnel] }),
    "brave-fox-x1y2z3w.usw2",
  );
});

test("no VS Code tunnel is an error", () => {
  assert.throws(() => macTunnelIdOf({ tunnels: [] }), /lists no tunnel/);
  assert.throws(() => macTunnelIdOf({}), /lists no tunnel/);
});

test("more than one VS Code tunnel is an error naming each", () => {
  const windowsTunnel = { ...macTunnel, tunnelId: "quiet-owl-a1b2c3d.usw2" };
  assert.throws(
    () => macTunnelIdOf({ tunnels: [macTunnel, windowsTunnel] }),
    /more than one tunnel.*brave-fox-x1y2z3w\.usw2.*quiet-owl-a1b2c3d\.usw2/,
  );
});

test("a VS Code tunnel with no host connected is an error", () => {
  assert.throws(
    () => macTunnelIdOf({ tunnels: [{ ...macTunnel, hostConnections: 0 }] }),
    /not running/,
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

test("-h asks for help, and an operand or an unknown option is an error", () => {
  assert.equal(parseCliArgs(["-h"]).help, true);
  assert.equal(parseCliArgs([]).help, false);
  assert.throws(() => parseCliArgs(["mac"]));
  assert.throws(() => parseCliArgs(["--dry-run"]));
});
