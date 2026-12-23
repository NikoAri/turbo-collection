> **Version:** that of [`turbo-collection-spec.md`](turbo-collection-spec.md),
> of which this file is a part.

## 7. Backup (`R-BACKUP-*`)

**R-BACKUP-1.**  
**Backup Operation**  
In a **backup**, Turbo-Collection MUST take from that backup's command line two
directories, the second of them an optional TC Directory (R-CLI-22), and MUST
mirror both (Section 7.1). Turbo-Collection MUST refuse a backup given no
directory, or given a directory after that backup's second directory.
Turbo-Collection MUST refuse a backup unless at least one of that backup's two
directories is a TC Directory. Turbo-Collection MUST refuse a backup of two TC
Copies unless both state one `collectionId`, comparing those values character
for character (`meta-file-spec.md` R-MFILE-18). On that refusal,
Turbo-Collection MUST report both TC Copies' `collectionId` and
`collectionName`. Where one of those two directories is not a TC Directory,
Turbo-Collection MUST, before mirroring, create a new TC Copy there if that
directory does not exist or holds no file at any depth except files matching a
pattern in its partner's ignore file, its partner being an existing TC Copy.
Turbo-Collection MUST take that new TC Copy's `tcCopyName` from a name given on
its command line for that TC Copy and, where none is given, from that TC Copy's
TC Directory's name, unchanged unless it is taken. A name is taken where it is,
without regard to letter case, that existing TC Copy's `tcCopyName` or the
`tcCopyName` of a receipt file in that existing TC Copy (`meta-file-spec.md`
R-MFILE-13). Where that TC Directory's name is taken, Turbo-Collection MUST
raise by one a number that follows a final `-` at that name's end, or append
`-2` where none does, until that name is not taken. Turbo-Collection MUST refuse
a name that is not valid, or that is that existing TC Copy's `tcCopyName`
without regard to letter case (`meta-file-spec.md` R-MFILE-19), before it makes
a directory or writes a file. Turbo-Collection MUST refuse a backup given a name
for a new TC Copy where that backup creates no TC Copy. To create a new TC Copy,
Turbo-Collection MUST write into its TC Directory a configuration file
(`meta-file-spec.md` R-MFILE-17, R-MFILE-19) and, where that existing TC Copy
has an ignore file, a duplicate of that ignore file (R-MFILE-20). Where either
of a backup's two directories is not a TC Directory and holds any file not
matching such a pattern, Turbo-Collection MUST refuse that backup, and MUST
report every such file.

> **Example.** A backup creates a TC Copy only in an empty directory, so files
> already there are not pulled into a collection by a two-way mirror. Two
> folders named `Photos`, each made a TC Directory by its own init, belong to
> different Collections, so a backup given both refuses and copies nothing,
> although both state `Photos` as `collectionName`. A backup given a working TC
> Copy, `main`, and an empty directory makes a TC Copy named `home` there when
> given that name, and refuses `MAIN` as a name before it makes anything. Given
> no name, a backup makes a TC Copy named `off-site` in an empty folder
> `F:\off-site`, or `off-site-2` where receipt files in its partner already
> carry `off-site`, and a folder `F:\photos-2` gives `photos-3` where `photos-2`
> is taken, while `F:\Photos 2019` gives `Photos 2019-2` where its name is
> taken. A backup given only `F:\photos`, from a working directory inside a TC
> Copy at `E:\photos`, mirrors `E:\photos` and `F:\photos` (R-CLI-22). A backup
> given only `E:\photos` and a name, `home`, from an empty working directory in
> no TC Copy, makes a TC Copy named `home` in that working directory and fills
> it.

**R-BACKUP-2.** Where backup creates a directory, Turbo-Collection MUST also
create every directory above it that does not exist.

> **Example.** A backup given `archive/photos`, where `archive` does not exist,
> creates both directories.

**R-BACKUP-3.** Turbo-Collection MUST NOT require network access to back up to a
locally-attached TC Copy.

### 7.1 Mirroring

A mirror's semantics, as distinct from `turbo-collection-spec.md` Section 6's
storage layout contract. Mirroring is symmetric between peer TC Copies, and is
what a **backup** (R-CLI-5) performs.

**R-BACKUP-4.** When mirroring two TC Copies, Turbo-Collection MUST copy to each
TC Copy every Content File its partner holds and it does not hold already
(`turbo-collection-spec.md` R-TGT-15), where a TC Copy holds a Content File only
where that file is at its path and a manifest of its directory lists it
(`turbo-collection-spec.md` R-TGT-13). Where both TC Copies have differing
content at one path, each of those files is a separate Content File, which
Turbo-Collection MUST store in the other TC Copy as `turbo-collection-spec.md`
R-TGT-16 states. Turbo-Collection MUST report each path for which it stores a
file so, and that report MUST NOT by itself cause a non-zero exit status.

> **Example.** `main` and `home` have different files at `docs/notes.pdf`. A
> backup overwrites neither, stores each in its other TC Copy as
> `docs/notes-2.pdf`, reports `docs/notes.pdf`, and exits 0. Whichever backup
> runs next finds both files in both TC Copies, copies nothing, and reports
> nothing about them. Had `home` lost its own `docs/notes.pdf` while its
> manifest still lists that file, `main`'s file would go to `home` as
> `docs/notes-2.pdf` all the same.

**R-BACKUP-5.** Mirroring MUST NOT modify, rename, move, or delete a **content
file** already present in a TC Copy, except as `turbo-collection-spec.md`
R-TGT-13 states. Mirroring MUST record each arrival it makes in that directory's
receipt (R-REC-5). Into a TC Copy, mirroring MUST write only these files:

- each Content File it copies to that TC Copy (R-BACKUP-4);
- a manifest, or an entry added to one, as R-BACKUP-13 states;
- an arrival file or an error file of that Run, and each receipt file this TC
  Copy lacks that its partner holds (`meta-file-spec.md` R-MFILE-13,
  `verify-spec.md` R-REC-6, R-REC-9);
- in a TC Copy that a backup creates, its configuration file and its ignore file
  (R-BACKUP-1).

**R-BACKUP-6.** Turbo-Collection MUST NOT delete a file in any TC Copy, and MUST
NOT provide a configuration setting or a command-line flag that permits deletion
in a TC Copy.

**R-BACKUP-7.**  
**Idempotence.**  
Mirroring TC Copies already in agreement MUST transfer no file data.

**R-BACKUP-8.** Turbo-Collection MUST support more than one TC Copy and MUST
treat each independently: a failure against one MUST NOT prevent an attempt
against another, and MUST still be reported.

**R-BACKUP-9.** An interrupted run (power loss, disconnected drive, termination)
MUST leave a TC Copy in a state from which a subsequent run converges to a
correct mirror. A run MUST NOT leave a partially-written file that a later run
would mistake for a complete one. Mirroring MUST write each file straight to its
path in a TC Copy, and MUST list a Content File it writes in a manifest only as
`turbo-collection-spec.md` R-TGT-13 states.

> **Example.** A backup is stopped while it copies `photo.jpg`. What it wrote so
> far is at `photo.jpg`'s path, and no manifest lists it, so it is not in its
> Collection, and whichever backup runs next writes `photo.jpg` over it.

**R-BACKUP-10.**  
**Dry-Run**  
Turbo-Collection MUST support a Dry-Run mode that reports exactly what a real
run would transfer, and mutates nothing.

**R-BACKUP-12.** Turbo-Collection MUST verify a Content File against its TC
Copy's manifest as it copies that file to another TC Copy. Where that file's
checksum does not match its own TC Copy's manifest, Turbo-Collection MUST NOT
list it in a manifest of whichever TC Copy it is copied to, and MUST report it
as an error. Turbo-Collection MUST NOT copy a Content File that its TC Copy's
manifest does not list (`verify-spec.md` R-INT-8), and MUST report each such
file as an error, unless that Run writes over it from that Run's other TC Copy
(R-BACKUP-4).

> **Example.** A file that corrupted silently in one TC Copy is caught as it is
> copied, and no manifest of whichever TC Copy it is copied to lists it, so it
> is not in its Collection there. A file a person put into a TC Copy with a file
> manager, at a path where its partner TC Copy holds nothing, is reported as an
> error, and no backup carries it to another TC Copy. What an interrupted backup
> left half-written at `photo.jpg`'s path is written over by whichever backup
> runs next, which reports nothing about it.

**R-BACKUP-13.** Where mirroring copies a Content File, it MUST leave whichever
manifests list that file in both TC Copies holding identical entries for it,
except for `file` where `turbo-collection-spec.md` R-TGT-16 gives that file
another filename. Turbo-Collection MUST take that entry, every other field
included (`meta-file-spec.md` R-MFILE-5, R-MFILE-10, R-MFILE-11), from a
manifest in whichever TC Copy that file is copied from, and MUST NOT compute
that entry anew. Where a directory that file is copied into has no manifest,
Turbo-Collection MUST write one there, holding every field of whichever manifest
lists that file in its source TC Copy, with `files` holding only entries of
files mirroring copied there.

> **Example.** A photo's manifest entry holds a `date` its import source
> supplied. A backup copies that photo to a new TC Copy, and its entry goes with
> it, `date` included, which no reading of that new TC Copy's files could
> recover.

**R-BACKUP-14.** Where one directory's manifests in both TC Copies name
different Layouts or different Import Sources (`meta-file-spec.md` R-MFILE-9,
`specId`), Turbo-Collection MUST copy no Content File into that directory in
either TC Copy, MUST report that directory as an error, and MUST still mirror
every other directory. A Run that reports such a directory MUST exit with a
non-zero status.

**R-BACKUP-15.** Turbo-Collection MUST refuse to mirror two TC Copies unless
their ignore files hold identical patterns in identical order
(`meta-file-spec.md` R-MFILE-20), where a TC Copy with no ignore file holds no
pattern. Turbo-Collection MUST refuse before it writes into either TC Copy, and
MUST report each TC Copy's ignore file.

> **Example.** A pattern added to a working TC Copy's `.tcignore` and not to its
> home TC Copy's stops their next backup, which names both files. Once both hold
> identical patterns, that backup runs. A comment or a blank line that only one
> of them holds changes nothing.
