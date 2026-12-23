# A quick verify checks TC Copies by name and size; a deep verify reads every byte

**Status:** Accepted **Date:** 2026-10-19

**`verify copies` is the quick check**, and a verify with no inspection named
runs it (`R-VERIFY-1`). It reads each TC Copy's manifests and directory listings
and no file's content. On each TC Copy, every file a manifest lists must be
there at its recorded size, and every content file must be listed (`R-INT-11`).
Across the TC Copies, each must hold every content file another holds, with the
same checksum, in both directions (`R-INT-12`), and their ignore files must hold
the same patterns, as a backup requires (`R-INT-13`). TC Copies of two
collections are an error. Any finding fails the run (`R-INT-14`), because a
verify after a backup exists to show the TC Copies agree.

**`verify fixity` is the deep check**, run by `verify --deep`. It reads every
byte, which takes hours per terabyte, so it cannot be the check that follows
every backup. It needs no comparison of its own: where each TC Copy's bytes
match its manifests and the manifests agree, the TC Copies hold the same bytes,
so it runs one drive at a time, and an off-site TC Copy can be checked alone.

**What only the deep check sees** is a file whose bytes changed and whose length
did not. The quick check therefore never reports a file as ok, since it compared
no checksum.

## Rejected

- **A quick check of meta files alone.** A manifest says what a TC Copy
  recorded, not what it holds: a photo deleted with a file manager stays listed,
  so comparing manifests says both TC Copies have it. Reading records is
  status's side of the line
  ([the operation-taxonomy decision](2026-10-19-operation-taxonomy-decision.md)).
- **A one-way check** ("off-site holds all of main"). It needs a reference TC
  Copy, and TC Copies are peers. A file missing from either TC Copy is on fewer
  TC Copies than it should be.
- **TC Copies that differ, reported without failing the run.** After a backup, a
  file one TC Copy lacks is the failure the check is there to find. Two files of
  different content at one path are no such difference once each TC Copy holds
  both ([the import-conflict decision](2026-12-23-import-conflict-decision.md)).
- **A bare verify that reads every byte.** At hours per terabyte, nobody would
  run it after each backup.
- **Comparing two drives byte for byte.** Each TC Copy against its own
  manifests, plus the manifests against each other, shows the same thing one
  drive at a time.
- **Comparing ignore files byte for byte.** A line ending would fail the check
  where a backup goes ahead
  ([the backup-mirror decision](2026-10-22-backup-mirror-decision.md)).

## Touches

`verify-spec.md`: `R-INT-11` to `R-INT-14`, and `R-VERIFY-1` leaves fixity to
`--deep` and makes TC Copies of two collections an error.
`turbo-collection-core-spec.md`: `R-CLI-5` names **verify copies**, and Section
8.4 gains the agreement row and gives backup's dry run only "what would a backup
transfer".
