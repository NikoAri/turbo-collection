# package.json

Why [`package.json`](package.json) looks the way it does. It binds nothing; it
explains.

The theme is that **non-default configuration has to earn its keep**. Every flag
and every key is something to maintain, something that can drift out of step
with the tool, and something a reader has to work out later. Several things that
looked necessary in this file turned out not to be, and the reasoning is
recorded here so they do not come back by habit.

## The scripts carry no preference flags

```
check                  node helpers/scripts-runner.ts lint test
check:all              node helpers/scripts-runner.ts lint test test:wsl test:tunnels-macos
lint                   node helpers/scripts-runner.ts lint:typecheck lint:format lint:spell
lint:typecheck         tsc
lint:format            prettier --write .
lint:spell             cspell .
test                   node --test
test:coverage          node --test --experimental-test-coverage
test:wsl               wsl -e bash -ic "npm run test"
test:windows-and-wsl   node helpers/scripts-runner.ts test test:wsl
test:tunnels-macos     node helpers/tunnels-macos-test-runner.ts
test:all               node helpers/scripts-runner.ts test test:wsl test:tunnels-macos
connect:tunnels-macos  node helpers/tunnels-macos-test-runner.ts --connect
update                 node helpers/package-json-npm-updater.ts
```

The flags that do appear (`--write`, `--test`, `--experimental-test-coverage`,
`--connect`, and the `-e` and `-ic` of `test:wsl`) select a mode or turn on a
capability; none tunes a preference, and that is the line worth holding. Each
script is otherwise the tool's default behavior pointed at the current
directory. `node --test` takes no path: it discovers `test/` and any `*.test.ts`
on its own. `test:coverage` adds `--experimental-test-coverage` because Node
exposes coverage no other way; it only reports and sets no threshold, so it
never fails a run, and plain `test` stays without it.

`test:windows-and-wsl` runs `test` under Windows and under Linux in WSL, from a
Windows terminal, so one command covers Windows and the Linux that WSL runs on
the same computer (R-CLI-15). `wsl -e` starts bash in this directory, and `-ic`
makes that bash interactive, so it reads `~/.bashrc`, where WSL's Linux has Node
on its `PATH`. Under macOS, `test` alone is the suite.

**`check`, `check:all`, `lint`, `test:windows-and-wsl`, `test:tunnels-macos`,
`test:all`, `connect:tunnels-macos` and `update` are the exceptions: each runs a
helper of this repository's own**, not a third-party tool.

`check`, `check:all`, `lint`, `test:windows-and-wsl` and `test:all` invoke
[`scripts-runner.ts`](helpers/scripts-runner.ts), which runs the scripts it is
given at once, since none of them waits on another. npm has no way to do that,
and `&` does it in a Linux or macOS shell but not in Windows'. A script that
fails stops no other, so one run reports everything there is to fix.
`lint:format` writes files that both other linters, and under `check` the tests,
read meanwhile. Measured on 2026-12-23 with every file badly formatted, no
linter missed a finding and no test failed.

`test:all` runs `test` on every supported operating system from a Windows
terminal: Windows, Linux in WSL, and a Mac through `test:tunnels-macos`, whose
needs it shares. Where no Mac is connected, that part fails and says so, and
both others still report. `check:all` runs `lint` beside it, once, under Windows
alone: a linter reads text, and gives one answer on every system. It names each
suite rather than `test:all`, whose output would come whole, only once the Mac's
run ends.

`test:tunnels-macos` runs the suite on a Mac from a Windows terminal, even where
that Mac is on another network. It invokes
[`tunnels-macos-test-runner.ts`](helpers/tunnels-macos-test-runner.ts), which
goes through the tunnel VS Code runs on that Mac, as VS Code itself does, so the
Mac needs no server of its own for this. Each run sends Windows' working tree,
uncommitted edits included, to a new folder on the Mac, runs `npm ci` and
`npm test` there, and ends with that suite's exit status. It needs `devtunnel`,
Microsoft's command line for such tunnels, in WSL, signed in to the GitHub
account that tunnel uses, and exactly one of that account's VS Code tunnels
connected. VS Code's control server says which version of its protocol it
speaks, and a run goes on only with the version this helper was written for.

`connect:tunnels-macos` holds a connection to that Mac open in a terminal of its
own until Ctrl+C, and every run on the Mac goes through it, those under
`test:all` and `check:all` included. It is optional: a run that finds no such
connection makes its own. Finding a tunnel and connecting to it takes longer
than the suite does there. Measured on 2026-12-23, `test:tunnels-macos` took 4
seconds with a connection open and 10 to 17 without, and `check:all` took 7 in
place of 15 to 17.

`update` invokes
[`package-json-npm-updater.ts`](helpers/package-json-npm-updater.ts), which
resolves every dependency to its newest allowed release, rewrites both
`package.json` and `package-lock.json`, and reports what moved. A range keeps
its form, whatever npm is configured to write on the machine: what stands in
front of its version (`^`, `~`, `>=`, `=`, or nothing) stays in front of the new
one. Its options choose which steps a run takes, never what to hold back,
because what to hold back is data, not a command-line argument. Each run first
raises `engines.node`, the Node floor, to whichever Node runs it, within that
floor's major, so the floor follows each Node release this code is updated on. A
move to a newer major is a hand edit, and a run that sees a newer major says so.
`npm pkg set` writes that floor, and `npm install --package-lock-only` brings
`package-lock.json`'s copy of `engines` up to date, each changing that one line
and nothing else. `@types/node` is then held to that floor: a floor of
`>=24.19.0` resolves it within `>=24.0.0 <=24.19.0`, so types never carry a
version above the lowest Node this code has to run on, and raising the floor, by
a run or by hand, moves both. The cap is the floor's own version on purpose. The
patch of `@types/node` only counts revisions of the types, so a later `24.19.x`
would describe the same Node, but a plain comparison of two versions is easier
to hold in mind than that numbering, and a few revisions of the types are the
accepted price. Every hold is a range recorded in
[`helpers/npm-version-exceptions.json`](helpers/npm-version-exceptions.json).
The one for `@types/node` is written there right after that raise by
[`node-types-version-exception.ts`](helpers/node-types-version-exception.ts);
any other is recorded by hand, and there is none today. A dry run (`-n`) changes
no file and reports what it would have written and installed, the `@types/node`
range that a raised floor would bring included. `--no-engines-node` leaves out
the raise, `--no-types-node` the writing of that entry, and `--no-dependencies`
the update. Wrapping it as a verb is what lets `npm run update` work from
anywhere, since npm runs a script from this directory and a bare
`node helpers/...` path resolves only from here. What it updates is the package
in its working directory, so another Node project's `package.json` can run it
too, with a `helpers/npm-version-exceptions.json` of its own.

**`tsc` takes no arguments on purpose.** Given no input files it reads
[`tsconfig.json`](tsconfig.json), which is where `noEmit` and
`erasableSyntaxOnly` live. `--noEmit` was on this line once and was removed as
redundant. Note the trap that replaces it: **name a file on this command line
and TypeScript ignores `tsconfig.json` entirely**, silently dropping every
setting in it. Keep the command argument-free.

**`prettier --write .` resolves from this directory**, which is the only thing
keeping it away from the normative documents in [`../specs`](../specs) and
[`../docs`](../docs). Those are hand-authored under
[`language-requirement.md`](../specs/language-requirement.md), their table
alignment is deliberate, and formatting them rewrites 26 files and 46 lines of
the core specification alone. A `.prettierignore` file used to sit here claiming
to enforce that boundary. It did not: the confinement comes from the current
directory, and the ignore file was documentation wearing a config file's
clothes.

Prettier also runs entirely on its defaults. There is no `.prettierrc` and no
`prettier` key, because every setting it offers is a preference, and not having
preferences about formatting is the reason to use it.

## `cspell .` finds its configuration by walking up the directory tree

This is the one behavior worth writing down, because it looks like magic and it
is the reason this line needs neither `--config` nor `--root`.

There is no `cspell.json` in this directory. The configuration lives at the
repository root, in [`../cspell.json`](../cspell.json), and cspell finds it by
searching upward from where it runs.

Demonstrated rather than assumed, in a scratch tree:

| Where the config sat            | Result for a word only that config allows |
| ------------------------------- | ----------------------------------------- |
| Three directories above the run | accepted                                  |
| Removed entirely                | flagged as an unknown word                |
| One directory above the run     | accepted                                  |

**Nothing local stops the search.** Neither a `.git` directory nor an
intervening `package.json` halts it, tested both ways: a config placed _above_ a
git repository still applied to files inside it. That is exactly why this
directory picks up the root configuration despite holding a `package.json` of
its own.

The filenames cspell will accept, read out of the installed `cspell-lib` rather
than from memory:

```
cspell.json    cspell.jsonc    cspell.yaml    cspell.yml
cspell.config.json    cspell.config.jsonc    cspell.config.yaml
cspell.config.yml     cspell.config.js
```

each also accepted with a leading dot, as `.cspell.json` and so on.

Two consequences worth keeping in mind. The search is **not bounded by the
project**, so a stray configuration file in a parent directory would apply
silently, and where the walk finally stops was not established. And the spell
check here is scoped to **this directory only**. The whole repository is checked
from the repository root instead, with `npx cspell .`, because that is where the
prose is and it is a different job for a different reader: somebody running
`npm run lint` is editing code here, not editing specifications.

Sourcing note: `cspell.org` returned 404 on every documentation path tried on
2026-08-22, so the above rests on the behavior of the installed version and on
the filename list inside the package. That is the exact version in use, which is
good evidence, but it is not a vendor promise and may change.

## `version` is not the specification's version

They are different numbers for different things, and they should be free to
diverge.

`logging-spec.md` R-LOG-3 requires a run's log to record **both** the
Turbo-Collection version and the specification version it conforms to. That
obligation only means something if the two are separate. Their bump tests differ
as well: the specification's is artifact-driven (R-VER-1, MAJOR when an artifact
written under the previous version would parse differently), while this one
would follow the command line contract. Coupling them would force meaningless
bumps in both directions, since a prose correction to the specification changes
no code and a bug fix here changes no document.

**No `-draft` suffix here, unlike the specification.** It was tried on
2026-08-22 and dropped the same day. In `version-requirement.md` that suffix is
a normative trigger: `R-PUB-3` makes publication happen the moment a stamp
without it escapes, and `R-PUB-2` freezes the text from then on. Nothing here
works that way, so the suffix would have implied a coupling this section exists
to deny. The `0.x` major already says everything it was saying, per semver.org:
"Major version zero (0.y.z) is for initial development. Anything MAY change at
any time."

**Still open:** nothing decides how this number bumps. R-VER-1 governs the
specification and the `R-PUB-*` rules govern documents, but no requirement
states a bump test for the implementation, and R-LOG-3 asks for the version
without saying how it is chosen. Settle that when logging lands.

Also still open: when a `--version` flag exists, decide whether it prints this
number, the specification version, or both. R-LOG-3 wants both in a log, so
probably both.

## The `.npmrc` enforces the Node floor

[`.npmrc`](.npmrc) sets `engine-strict=true`, which makes `npm install` **fail**
when the running Node is below the `engines` floor instead of only warning.
Verified on this project: below the floor, npm exits non-zero with an
`EBADENGINE` error naming the required and actual versions; at or above it,
install proceeds. The check reads the project's own `engines`, gates
`npm install` only (not running the tool), and yields to `--force`. Since each
`npm run update` raises that floor to whichever Node ran it, a computer whose
Node is older, Linux in WSL included, fails `npm install` until its Node is
updated too.

This **reverses the 2026-08-22 decision** to leave the floor unenforced, which
reasoned that nobody would run an older Node so the scenario was not worth
covering. What changed: the floor rose to cover the `import.meta.main` run-guard
in [`package-json-npm-updater.ts`](helpers/package-json-npm-updater.ts), above
what a stock recent install necessarily carries, so a wrong-Node install became
a real possibility. The flag earns its keep by converting a later, more
confusing failure (`ERR_UNKNOWN_FILE_EXTENSION` on a `.ts` file, which names
neither Node nor its version) into an accurate one at install time. It sits in
the project `.npmrc` so it travels with the repository and binds every
contributor, not only this machine.

## `bin` makes the `turbo-collection` command

`npm link`, which [`README.md`](README.md) gives, reads `bin` and puts a
`turbo-collection` command on PATH, under the name that help and
`import-spec.md`'s examples already use. It changes how a person starts a run,
never what a run does, so no requirement covers it, just as none covers
`npm install`.

## What is deliberately absent

**No `version` was tried, and reversed.** It was removed on 2026-08-22 as inert
metadata and restored the same day. npm tolerates its absence for `install` and
`run`, but `npm publish --dry-run` crashes without it, reporting
`Cannot read properties of null (reading 'prerelease')` rather than anything a
reader could act on.

**No `private`.** It was here until 2026-08-22 and was removed as the first
casualty of the rule at the top of this file. npm documents the key as
preventing `npm publish`, but that could not be verified: with the key present,
`npm publish --dry-run` exits 0 and still enumerates a tarball without ever
mentioning `private`, so the dry run does not exercise the check, and the real
path was not tried for the obvious reason.

An **unverified guard against an action nobody plans to take** is exactly what
"non-default needs a really good reason" excludes. Publishing to npm is not a
plan for this tool, and if it ever becomes one, the key comes back with a test
behind it. Note the field is unrelated to the source being open: the repository
is public and MIT licensed either way.

## Dependencies

Runtime dependencies are **kept few**, which is what `turbo-collection-spec.md`
Section 12 binds: a third-party package it admits implements a documented format
the specification cites, carries no dependencies of its own, and is listed in
that section's table with its license and a link. `ignore`, which matches
`.tcignore` patterns, is listed there, sits under `dependencies`, and is
installed with npm like every package here. Until 2026-10-13 Section 12 had such
a package copied into the repository and not installed. Now npm installs it, and
`package-lock.json` records its exact version and integrity hash.

The development dependencies never ship and never run against a collection:
`typescript` and `@types/node` type check source that Node already understands,
`prettier` and `cspell` check formatting and spelling, and `@msgpack/msgpack`
reads and writes messages of VS Code's control server for `test:tunnels-macos`.
