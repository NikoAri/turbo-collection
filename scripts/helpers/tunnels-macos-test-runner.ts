import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import console from "node:console";
import { once } from "node:events";
import { connect } from "node:net";
import type { Socket } from "node:net";
import { win32 } from "node:path";
import process from "node:process";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import { parseArgs } from "node:util";

import { decodeMultiStream, encode } from "@msgpack/msgpack";

import { generateRunId } from "./run-id.ts";
import { TcError } from "./tc-error.ts";

// Runs this repository's test suite on a Mac, from Windows, through
// the tunnel VS Code already runs on that Mac, as VS Code itself
// reaches it: `devtunnel connect` in WSL forwards that tunnel's
// control port to 127.0.0.1, and `spawn` on VS Code's control server
// there starts a shell on the Mac. Windows' working tree, as `git`
// lists it, goes to that shell's standard input as a tar archive, so
// a run tests uncommitted edits as `test:windows-and-wsl` does.
//
// Finding that tunnel and connecting to it takes longer than its suite,
// about 7 seconds when measured. With --connect this script does only
// that, and holds its connection open for later runs to go through.
//
// VS Code's control server is in microsoft/vscode, under `cli/src/`:
// `tunnels/control_server.rs` serves it, and `tunnels/protocol.rs`
// defines its messages and PROTOCOL_VERSION.

// CONTROL_PORT in VS Code's `cli/src/constants.rs`
export const ControlPort = 31545;
// PROTOCOL_VERSION in VS Code's `cli/src/tunnels/protocol.rs`. Any
// other version ends a run, since version 4 changed how messages are
// framed, and another change could too.
const ProtocolVersion = 6;
// `devtunnel connect` forwarded that port after 2 to 5 seconds when
// measured.
const ControlPortWaitSeconds = 30;
// How long a connection may stay silent before its first message, which
// VS Code's control server sends unasked
const FirstMessageWaitSeconds = 5;
// Where a run's folder goes on the Mac, under its home. macOS cleans
// `/tmp` and `$TMPDIR` of what goes unused for days, and leaves
// `~/Library/Caches` alone.
const MacRunsFolder = "Library/Caches/turbo-collection/tunnels-macos";
// How many runs' folders the Mac keeps, its newest run's included
const KeptMacRuns = 20;

// This script lives in scripts/helpers/, two levels below the
// repository's root, where `git ls-files` lists its working tree.
const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

const SignInAdvice =
  "`devtunnel user login -g -d`, run in WSL, signs devtunnel in to the GitHub account VS Code's tunnel on the Mac uses.";

// What `devtunnel list --json` writes, as far as this script reads it
export type DevTunnelList = {
  tunnels?: {
    tunnelId: string;
    hostConnections: number;
    labels: string[];
  }[];
};

// A message from VS Code's control server, msgpack RPC as
// `tunnels/protocol.rs` writes it: a request or a notification has
// `method`, and a response has `id` and either `result` or `error`.
export type ControlMessage = {
  id?: number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: { exit_code?: number; message?: string };
  error?: unknown;
};

// Lists this account's tunnels that VS Code runs, which carry the
// label `vscode-server-launcher`, with devtunnel in WSL. `bash -ic`
// reads `~/.bashrc`, which puts Homebrew's commands on PATH. Without
// `windowsHide`, here and in startDevtunnel, wsl.exe opens a window of its
// own where its caller has no terminal.
function listVsCodeTunnels(): DevTunnelList {
  let listJson: string;
  try {
    listJson = execFileSync(
      "wsl.exe",
      [
        "-e",
        "bash",
        "-ic",
        "devtunnel list --labels vscode-server-launcher --json",
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
  } catch (e) {
    throw new TcError(
      `devtunnel in WSL could not list this account's tunnels. ${SignInAdvice}`,
      { cause: e },
    );
  }
  try {
    return JSON.parse(listJson) as DevTunnelList;
  } catch (e) {
    throw new TcError(
      `devtunnel in WSL wrote no list of tunnels: ${listJson.trim()} ${SignInAdvice}`,
      { cause: e },
    );
  }
}

// The ID of `tunnelList`'s one tunnel with a host connected. An account
// keeps listing a tunnel whose computer is off, or that VS Code has
// since replaced under another name, so tunnels without a host are
// passed over.
export function macTunnelIdOf(tunnelList: DevTunnelList): string {
  const tunnels = tunnelList.tunnels ?? [];
  if (tunnels.length === 0) {
    throw new TcError(
      "devtunnel lists no tunnel labeled vscode-server-launcher for this account. Start VS Code's tunnel on the Mac with `code tunnel`, signed in to the GitHub account devtunnel in WSL uses.",
    );
  }
  const connected = tunnels.filter((t) => t.hostConnections > 0);
  const [tunnel, ...others] = connected;
  if (tunnel === undefined) {
    throw new TcError(
      `No VS Code tunnel of this account has a host connected, so VS Code's tunnel on the Mac is not running. \`code tunnel status\` on the Mac says why. devtunnel lists: ${describeTunnels(tunnels)}`,
    );
  }
  if (others.length > 0) {
    throw new TcError(
      `More than one VS Code tunnel of this account has a host connected, and this command uses only one: ${describeTunnels(connected)}`,
    );
  }
  return tunnel.tunnelId;
}

// Names each of `tunnels` by its ID and its labels, among which VS Code
// puts its computer's name.
function describeTunnels(
  tunnels: NonNullable<DevTunnelList["tunnels"]>,
): string {
  return tunnels
    .map((t) => `${t.tunnelId} (${t.labels.join(", ")})`)
    .join("; ");
}

// VS Code's version, from `firstMessage`, where it says that VS Code's
// control server speaks ProtocolVersion.
export function vsCodeVersionOf(firstMessage: ControlMessage): string {
  const protocolVersion = firstMessage.params?.["protocol_version"];
  if (
    firstMessage.method !== "version" ||
    protocolVersion !== ProtocolVersion
  ) {
    throw new TcError(
      `VS Code's tunnel on the Mac speaks protocol version ${String(protocolVersion)}, and this command speaks version ${ProtocolVersion} only. Its first message: ${JSON.stringify(firstMessage)}`,
    );
  }
  return String(firstMessage.params?.["version"]);
}

// A zsh script that makes `runId`'s folder under MacRunsFolder, removes
// every folder beside it but the newest KeptMacRuns, newest by name,
// which a run ID sorts by time, then unpacks its standard input there
// and tests it after a clean install. Its glob takes, in descending
// order of name, directories from number KeptMacRuns + 1 on, and
// nothing where there are fewer.
export function macScript(runId: string): string {
  return [
    `runs="$HOME/${MacRunsFolder}"`,
    `dir="$runs/${runId}"`,
    `mkdir -p "$dir"`,
    `rm -rf -- "$runs"/*(N/On[${KeptMacRuns + 1},-1])`,
    `tar -x -f - -C "$dir"`,
    `cd "$dir/scripts"`,
    `echo "Testing in $dir"`,
    `npm ci`,
    `npm test`,
  ].join(" && ");
}

// Connects to the Mac's tunnel with `devtunnel connect` in WSL.
// `devtunnelOutput` gives the end of what it wrote so far. Killing this
// wsl.exe ends devtunnel in WSL too; closing its standard input does
// not, as measured.
export function startDevtunnel(): {
  devtunnel: ChildProcess;
  devtunnelOutput: () => string;
} {
  const tunnelId = macTunnelIdOf(listVsCodeTunnels());
  const devtunnel = spawn(
    "wsl.exe",
    ["-e", "bash", "-ic", 'exec devtunnel connect "$1"', "bash", tunnelId],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  let output = "";
  const keepEnd = (text: string) => {
    output = (output + text).slice(-4000);
  };
  devtunnel.stdout.setEncoding("utf8").on("data", keepEnd);
  devtunnel.stderr.setEncoding("utf8").on("data", keepEnd);
  return { devtunnel, devtunnelOutput: () => output };
}

// Opens a connection to VS Code's control server through `devtunnel`,
// at 127.0.0.1:`port`, trying again while it does not answer yet, until
// ControlPortWaitSeconds pass or `devtunnel` ends. `devtunnelOutput`
// gives what it wrote so far.
export async function openControlServer(
  devtunnel: ChildProcess,
  devtunnelOutput: () => string,
  port = ControlPort,
): Promise<Socket> {
  const deadline = Date.now() + ControlPortWaitSeconds * 1000;
  for (;;) {
    if (devtunnel.exitCode !== null) {
      throw new TcError(
        `devtunnel connect in WSL ended with status ${devtunnel.exitCode} before VS Code's tunnel answered. It wrote: ${devtunnelOutput()}`,
      );
    }
    try {
      return await connectOnce(port);
    } catch (e) {
      if (Date.now() > deadline) {
        throw new TcError(
          `VS Code's tunnel did not answer at 127.0.0.1:${port} within ${ControlPortWaitSeconds} seconds. devtunnel connect wrote: ${devtunnelOutput()}`,
          { cause: e },
        );
      }
      await setTimeout(500);
    }
  }
}

// Connects to VS Code's control server at `port`, and gives that
// connection once its first message arrives, still unread. Being
// accepted is not enough: for a moment after a run, WSL still accepts
// a connection to a port whose devtunnel has ended, then closes it.
export function connectOnce(port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1");
    const giveUp = () =>
      socket.destroy(
        new TcError(
          `127.0.0.1:${port} sent nothing within ${FirstMessageWaitSeconds} seconds.`,
        ),
      );
    socket.once("error", reject);
    socket.setTimeout(FirstMessageWaitSeconds * 1000, giveUp);
    // Emitted too where a connection ends, with nothing to read then
    socket.once("readable", () => {
      if (socket.readableLength === 0) {
        socket.destroy(
          new TcError(`127.0.0.1:${port} closed without a message.`),
        );
        return;
      }
      // Both, since a time limit set to 0 keeps its listener, which would
      // answer for a limit its caller sets later
      socket.setTimeout(0);
      socket.off("timeout", giveUp);
      socket.off("error", reject);
      resolve(socket);
    });
  });
}

async function send(socket: Socket, message: object): Promise<void> {
  if (!socket.write(encode(message))) {
    await once(socket, "drain");
  }
}

// Each file in the working tree at `root`, tracked or untracked, that
// .gitignore does not exclude. A tracked file deleted from disk stays
// in git's list until that deletion is staged, so it is left out here.
export function listWorkingTree(root: string): string[] {
  const listFiles = (...options: string[]) =>
    execFileSync("git", ["ls-files", "-z", ...options], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\0")
      .filter((file) => file !== "");
  const deleted = new Set(listFiles("--deleted"));
  return listFiles("--cached", "--others", "--exclude-standard").filter(
    (file) => !deleted.has(file),
  );
}

// Sends Windows' working tree, as listWorkingTree lists it, to `stream`
// as a tar archive. Windows' own tar writes it, which is bsdtar, as
// macOS's tar is; a tar earlier on PATH, such as Git's, is passed over.
async function sendWorkingTree(socket: Socket, stream: number): Promise<void> {
  const systemRoot = process.env["SystemRoot"] ?? "C:\\Windows";
  const tar = spawn(
    win32.join(systemRoot, "System32", "tar.exe"),
    ["--null", "-T", "-", "-cf", "-"],
    { cwd: repositoryRoot, stdio: ["pipe", "pipe", "inherit"] },
  );
  tar.stdin.end(listWorkingTree(repositoryRoot).join("\0"));
  const tarClosed = once(tar, "close");
  for await (const segment of tar.stdout) {
    await send(socket, {
      id: null,
      method: "stream_data",
      params: { segment, stream },
    });
  }
  const [tarStatus] = await tarClosed;
  if (tarStatus !== 0) {
    throw new TcError(
      `Windows' working tree could not be archived: tar ended with status ${tarStatus}.`,
    );
  }
  await send(socket, { id: null, method: "stream_ended", params: { stream } });
}

// Runs macScript(`runId`) on the Mac through `socket`, writing what it
// writes, and returns its exit status.
async function runSuiteOnMac(socket: Socket, runId: string): Promise<number> {
  const spawnRequestId = 1;
  let versionChecked = false;
  let stdoutStream: unknown;
  let stderrStream: unknown;
  for await (const decoded of decodeMultiStream(socket)) {
    const message = decoded as ControlMessage;
    if (!versionChecked) {
      const vsCodeVersion = vsCodeVersionOf(message);
      versionChecked = true;
      console.log(`Reached VS Code ${vsCodeVersion}'s tunnel on the Mac`);
      await send(socket, {
        id: spawnRequestId,
        method: "spawn",
        params: {
          command: "/bin/zsh",
          args: ["-lc", macScript(runId)],
          cwd: "/",
          env: {},
        },
      });
    } else if (
      message.method === "streams_started" &&
      message.params?.["for_request_id"] === spawnRequestId
    ) {
      const [stdinStream, stdout, stderr] = message.params["stream_ids"] as [
        number,
        number,
        number,
      ];
      stdoutStream = stdout;
      stderrStream = stderr;
      // An error here ends this loop, which then throws it.
      sendWorkingTree(socket, stdinStream).catch((e: unknown) =>
        socket.destroy(e as Error),
      );
    } else if (message.method === "stream_data") {
      const stream = message.params?.["stream"];
      const segment = message.params?.["segment"] as Uint8Array;
      if (stream === stdoutStream) {
        process.stdout.write(segment);
      } else if (stream === stderrStream) {
        process.stderr.write(segment);
      }
    } else if (message.id === spawnRequestId && message.error !== undefined) {
      throw new TcError(
        `VS Code's tunnel could not run the suite on the Mac: ${JSON.stringify(message.error)}`,
      );
    } else if (message.id === spawnRequestId && message.result !== undefined) {
      socket.end();
      return message.result.exit_code ?? 1;
    }
  }
  throw new TcError(
    "VS Code's tunnel closed its connection before the Mac's run ended.",
  );
}

// Holds a connection to the Mac's tunnel open until Ctrl+C, which ends
// devtunnel with this process.
async function keepConnected(): Promise<void> {
  const { devtunnel, devtunnelOutput } = startDevtunnel();
  const devtunnelClosed = once(devtunnel, "close");
  try {
    const socket = await openControlServer(devtunnel, devtunnelOutput);
    socket.destroy();
    console.log(
      "Connected to the Mac. Each run of test:tunnels-macos goes through this connection until Ctrl+C here.",
    );
    const [status] = await devtunnelClosed;
    throw new TcError(
      `devtunnel connect in WSL ended with status ${status}, and this connection with it. Run this command again to connect again. It wrote: ${devtunnelOutput()}`,
    );
  } finally {
    devtunnel.kill();
  }
}

type TunnelsMacosCliArgs = {
  // --connect: hold a connection open, and run no test
  connect: boolean;
  // --help: show UsageMessage, and do nothing else
  help: boolean;
};

// Written as turbo-collection.ts writes its help: options before
// operands, and each option's default.
const UsageMessage = `Usage:
  node helpers/tunnels-macos-test-runner.ts [options]

Run this repository's test suite on a Mac, from Windows, through the tunnel
VS Code runs on that Mac: this account's only VS Code tunnel with a computer
connected. Windows' working tree, each file git lists that .gitignore does not
exclude, goes to a new folder on the Mac, under
~/${MacRunsFolder}, where npm ci and npm test run.
The Mac keeps its newest ${KeptMacRuns} runs' folders. Needs devtunnel in WSL,
signed in to the GitHub account VS Code's tunnel on the Mac uses.

A run goes through a connection that --connect holds open, and makes its own
where there is none.

Options:
      --connect          Connect to that tunnel and stay connected until
                         Ctrl+C, running no test. Default: off; --no-connect
  -h, --help             Show this help and exit.
`;

// Reads command line `argv` as turbo-collection.ts reads its own. An
// unknown option or an operand is an error, which `parseArgs` throws.
export function parseCliArgs(argv: readonly string[]): TunnelsMacosCliArgs {
  const { values } = parseArgs({
    args: [...argv],
    allowNegative: true,
    options: {
      connect: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  return { connect: values.connect, help: values.help };
}

async function main(): Promise<void> {
  // A command line that cannot be read ends its run after UsageMessage,
  // with its error thrown again for Node to report.
  let cliArgs: TunnelsMacosCliArgs;
  try {
    cliArgs = parseCliArgs(process.argv.slice(2));
  } catch (e) {
    console.error(UsageMessage);
    throw e;
  }
  if (cliArgs.help) {
    console.log(UsageMessage);
    return;
  }
  if (process.platform !== "win32") {
    throw new TcError(
      "This command runs on Windows, reaching the Mac through WSL's devtunnel. On the Mac, `npm test` runs the suite.",
    );
  }

  // A connection already open, or none, whatever the reason
  const openSocket = await connectOnce(ControlPort).catch(() => undefined);
  if (cliArgs.connect) {
    if (openSocket !== undefined) {
      openSocket.destroy();
      throw new TcError(
        `127.0.0.1:${ControlPort} reaches the Mac already, through this command in another terminal or through another command. Each run of test:tunnels-macos goes through that connection while it is open. To hold one open here, run this again once that one has ended.`,
      );
    }
    await keepConnected();
    return;
  }
  if (openSocket !== undefined) {
    console.log("Going through a connection already open");
    process.exitCode = await runSuiteOnMac(openSocket, generateRunId());
    return;
  }

  const { devtunnel, devtunnelOutput } = startDevtunnel();
  try {
    const socket = await openControlServer(devtunnel, devtunnelOutput);
    process.exitCode = await runSuiteOnMac(socket, generateRunId());
  } finally {
    devtunnel.kill();
  }
}

// Run only when executed directly, so a test can import every function
// above without reaching the Mac.
if (import.meta.main) {
  await main();
}
