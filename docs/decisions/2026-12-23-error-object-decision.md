# An error file keeps import errors and mirror errors in separate lists

**Status:** Accepted **Date:** 2026-12-23

**Replaces the record of 2026-10-04**, whose mirror error was any content that
failed to reach another TC Copy.

An error file holds two arrays, `importErrors` and `mirrorErrors`, and an error
is of one kind or the other by which array it sits in (`R-MFILE-16`). An error
object of either kind states one thing, a `message` a person can read. What else
each kind records is left until real errors show what is needed.

**The two kinds mean different things for the safety of data, so structure
carries the difference.** An import error is content that never entered the
collection, so its import source may hold the only copy of it. A mirror error is
a content file one TC Copy already holds, which a run tried to copy to another
and could not, so the content itself is safe. A `message` is best effort and may
be incomplete, so a fact this important cannot live only in it.

**What a backup does not try to copy is no mirror error.** A path a TC Copy
holds in two spellings, a directory whose manifests name two import sources
(`R-BACKUP-14`), and a file no manifest lists (`R-BACKUP-12`) are reported, are
in the run's log, and fail the run, and no error file is written. Each stays
that way until a person fixes a TC Copy, so every backup until then would add
another error file, and none is ever deleted (`R-REC-7`).

## Rejected

- **A mirror error for each file a backup leaves where it is**, tried or not.
  The log and the failed run say it already.
- **One `errors` array, with import and mirror told apart by whether an error
  names an import source.** The earlier form. It made the one fact that matters
  for safety an inference from an optional field.
- **One array, with each error tagged by a `kind` field.** It carries the
  difference in structure too, and adds a field to do what two arrays do without
  one.
- **Fields for the file concerned, the import source, and opaque detail.** These
  were specified before any error had been produced. A field is added when a
  real error shows what it has to hold.

## Touches

`meta-file-spec.md`: `R-MFILE-16` rewritten to `importErrors` and
`mirrorErrors`, each error object requiring `message` alone, a mirror error
being a content file a run tried to copy, and `R-MFILE-13` reworded so that a
mirror error is recorded in an error file on the TC Copy mirrored from. The
error example in that document and the sample error receipts follow.
