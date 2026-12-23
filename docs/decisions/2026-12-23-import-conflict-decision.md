# Different content at one path is a different file, and both are kept

**Status:** Accepted **Date:** 2026-12-23

**Replaces the record of 2026-10-06**, which had an import leave a differing
file out and fail, as a backup did where two TC Copies differed at one path.
Keeping both was then called versioning, a non-goal. It is not: nothing tracks
one file as a version of another, and leaving a file out left it unprotected
while every later run failed until a person deleted something by hand.

Where an import or a backup brings a file to a path that has other content, both
files are kept, as two separate files from then on (`R-TGT-16`). Nothing already
there is overwritten or renamed, the run succeeds, and cleaning up is for a
person to do later, or never.

- **Where the arriving file goes.** A photo goes where photo-path layout puts a
  second photo of one name: in a subdirectory named from its own folders
  (`R-PHOTO-11`). Where no folder differs, as for a document that was edited and
  imported again, it takes `-2`, or the next free number, after its name. A
  number is free where no manifest lists its name. A file that no manifest lists
  can be one that a stopped run left half written, which the next run is to
  write again (`R-TGT-13`).
- **A file is recognized by its content, not its name** (`R-TGT-15`).
  `notes-2.pdf` can be one file in one TC Copy and the other file in another,
  since nothing is renamed. A TC Copy holds a file where it has that content at
  that path, or that checksum and supplied path at any path, so a run done again
  adds nothing.
- **A backup reports it once**, on the run that adds the files (`R-BACKUP-4`),
  and an import reports each file it numbers (`R-SRC-23`). Neither fails the
  run. An import does not report a photo it puts in a subdirectory: cameras and
  phones reuse names all the time, and such reports would bury one about an
  edited file. A verify of two TC Copies that hold both files finds nothing to
  report (`R-INT-12`).
- **Damage is another matter, and stays an error.** A manifest keeps the
  checksum its import stated, so a damaged file stops matching its own manifest
  and does not make two manifests disagree.

**Costs accepted.** One path can name different files in two TC Copies until a
person cleans up. Each edit of a file, imported again, adds a file, so a program
that rewrites photos in place, and a second import of their folder, add a second
copy of each photo it changed. An import reads every manifest of its TC Copy
before it writes, to recognize a file by its content: under half a second for
100,000 files on a computer's own drive (measured under Windows; no external
drive was measured).

## Rejected

- **Leaving the arriving file out and failing the run**, the previous answer.
- **Failing the whole import**, as an import does when it meets a symbolic link
  (`R-SRC-22`). One edited file would block every later import from its folder.
- **A name or a directory taken from a checksum.** Every TC Copy would derive it
  alike, and a person can read nothing in it.
- **A TC Copy's name as a directory** (`home/notes.pdf`). One file reaching a TC
  Copy from two others would be stored twice.
- **A reminder on every backup, or a list from verify, of files kept this way.**
  They are two files like any others.
- **Overwriting.** Import and backup only add.

## Touches

`turbo-collection-spec.md`: `R-TGT-15` and `R-TGT-16` added, `R-COL-4` amended.
`import-spec.md`: `R-SRC-10`, `R-SRC-23`. `backup-spec.md`: `R-BACKUP-4`,
`R-BACKUP-13`. `verify-spec.md`: `R-INT-7`, `R-INT-12`.
`photo-path-layout-spec.md`: `R-PHOTO-9`, `R-PHOTO-11`.
`supplied-path-layout-spec.md`: `R-FOUND-3`, `R-FOUND-5`.
