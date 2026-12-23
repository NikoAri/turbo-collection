# Turbo-Collection: Photo Path Layout Specification

> **Version:** 0.1.0-draft  
> **Created:** 2026-08-27  
> **Status:** Draft. Implemented for JPEG, PNG, HEIF, QuickTime and MP4 so far.

This document is normative over one **Layout**: where a photograph or a video is
stored inside a TC Copy. It states which items that Layout is able to place
([`import-spec.md`](../import-spec.md) R-SRC-15), and which directory each such
item receives.

It governs **content files** and nothing else. Where a manifest, a receipt, or a
configuration file sits is stated by whichever requirements define each of
those, never here.

Requirement ID prefix: **`R-PHOTO-*`**.

> **Rationale.** Why items are placed by local-time month, why not by import
> source, and alternatives weighed:
> [import-source decision](../../docs/decisions/2026-11-14-import-source-decision.md),
> [layout-conventions decision](../../docs/decisions/2026-08-01-layout-conventions-decision.md),
> and [design-record](../../docs/design-record.md). Why an import source, not
> this document, selects which items come here:
> [layout-selection decision](../../docs/decisions/2026-10-26-layout-selection-decision.md).

---

## 0. Role and scope

This document binds Turbo-Collection's implementation. It answers one question,
for one kind of content: given an item, which directory does it go in.

It does not decide what a collection holds, which is scope
([`turbo-collection-spec.md`](../turbo-collection-spec.md) Section 1), and it
does not decide what a file inside a directory is called, which `R-NAME-*`
requirements own. It also does not decide which items are sent to it: an
importer specification states which Layout is an import's primary layout
(`import-spec.md` R-SRC-15), and this document states only what this Layout is
able to place once an item arrives. A second Layout, for a kind of content this
one does not place, is a second document and changes nothing here.

## 1. Terminology

Per `language-requirement.md` R-LANG-5, this section is self-contained.

- **Collection.** A set of files this project preserves, held as one or more
  peer TC Copies.

- **TC Copy.** One physical instance of a collection, held on one storage
  medium; TC stands for Turbo-Collection. TC Copies are peers.

- **TC Directory.** A TC Copy's root directory, which holds every file of that
  TC Copy.

- **Content file.** Any file a TC Copy holds that is neither a meta file nor an
  ignored file. This Layout places photographs and videos (R-PHOTO-1).

- **Meta file.** A file that describes a TC Copy or what happened to it, such as
  a manifest or a receipt.

- **Ignored file.** A file in a TC Copy that matches a pattern in that TC Copy's
  ignore file.

- **Still image.** A content file encoding one photographic image.

- **Motion picture.** A content file encoding a sequence of images for playback
  over time, with or without sound.

- **Item.** One logical thing supplied by an import source, which may comprise
  several content files (a still image and its paired motion clip, for example).

- **Primary file.** A single content file of an item, which this document reads
  to place that whole item (R-PHOTO-2).

- **Import source.** One way of getting files into a collection, such as iCloud
  or a camera card. An import source is an instance, named by an operator; a
  leaf manifest records which one placed a directory (`meta-file-spec.md`
  R-MFILE-9).

- **Run.** A single invocation of Turbo-Collection, which performs its work once
  and exits.

- **Layout.** A rule that determines where in a TC Copy a content file is
  stored, given that file's own bytes, any metadata its import source supplied
  with it, and that import source.

- **Layout identifier.** This Layout's name as recorded in a TC Copy:
  **`photo-path-layout`**.

- **Governing timestamp.** A single local wall-clock date and time this document
  uses to place an entire item (R-PHOTO-5, R-PHOTO-6).

- **Local wall-clock time.** A date and time as a clock where it was captured
  showed it, carrying no time zone and no offset.

- **Capture timestamp.** A date and time a content file states for when its
  content was recorded.

- **Supplied filename.** A name a file carries at its import source when
  Turbo-Collection reads it.

- **Supplied path.** A path a file has at its import source, relative to a root
  its importer specification states (`import-spec.md` R-SRC-21).

- **Uncertain date.** An item's state where its governing timestamp was not read
  from a capture timestamp that item itself states (R-PHOTO-8).

- **Collection filename.** A name a content file carries inside a TC Copy.

## 2. What this Layout places

**R-PHOTO-1.** This Layout is able to place an item whose primary file is a
still image or a motion picture, and no other item. Turbo-Collection MUST decide
whether a file is a still image or a motion picture from that file's own bytes,
and MUST NOT decide it from a filename extension.

> **Example.** A file renamed `.txt` is still placed as a still image, as its
> bytes show it to be. An item this Layout is not able to place is not skipped:
> it goes to supplied-path layout (`import-spec.md` R-SRC-20).

**R-PHOTO-2.** Turbo-Collection MUST take as an item's primary file: that item's
only content file, where that item holds one; otherwise that item's still image;
otherwise that item's motion picture of longest duration. Where two motion
pictures are equally long, Turbo-Collection MUST take, among them, whichever
one's SHA-256 checksum is lowest.

## 3. An item's directory

**R-PHOTO-3.** Turbo-Collection MUST store every content file of an item this
Layout places in `<YYYY>/<YYYY>-<MM>/`, relative to a TC Directory, where
`<YYYY>` and `<MM>` state in which year and month that item's governing
timestamp falls, or in a subdirectory of it, as R-PHOTO-11 states.

> **Example.** A photo taken in July 2019 is stored in `2019/2019-07/`,
> whichever import source supplied it. That import source is recorded as
> `importSource.specId` in that directory's manifest (`meta-file-spec.md`
> R-MFILE-9), and where that import source held that photo, as that file's
> `suppliedPath` (`meta-file-spec.md` R-MFILE-10).

**R-PHOTO-4.** Turbo-Collection MUST write `<YYYY>` as four digits and `<MM>` as
two digits, zero-padded, as proleptic Gregorian years and months, following ISO
8601 basic format.

**R-PHOTO-5.** Turbo-Collection MUST place every content file of one item in one
directory, under one governing timestamp.

**R-PHOTO-11.** Where a TC Copy that an item is brought to already has, in its
Collection, a content file of differing content at a path where R-PHOTO-3 would
store a content file of that item (`turbo-collection-spec.md` R-TGT-16),
Turbo-Collection MUST store that item in a subdirectory of whichever directory
R-PHOTO-3 names for it. That subdirectory MUST be named by that arriving file's
supplied path's last directories, as few of them as differ from as many last
directories of that held file's supplied path (`meta-file-spec.md` R-MFILE-10),
comparing names as `turbo-collection-spec.md` R-TGT-14 compares paths. Where
that subdirectory holds such a file in turn, Turbo-Collection MUST compare with
that file in this way, and MUST take whichever subdirectory of R-PHOTO-3's
directory that comparison gives. Where a comparison finds no directory that
differs, Turbo-Collection MUST store that item in whichever directory that
comparison began in, under a filename that `turbo-collection-spec.md` R-TGT-16
gives.

> **Example.** `2019/2019-07/IMG_0101.JPG` holds a photo supplied as
> `trip/camera/IMG_0101.JPG`. A different photo supplied as
> `trip/phone/IMG_0101.JPG` is stored at `2019/2019-07/phone/IMG_0101.JPG`,
> since `phone` and `camera` differ. Had that held photo been supplied as
> `card-a/DCIM/IMG_0101.JPG`, a different photo supplied as
> `card-b/DCIM/IMG_0101.JPG` would be stored at
> `2019/2019-07/card-b/DCIM/IMG_0101.JPG`, since `DCIM` does not differ. A
> different photo supplied as `trip/camera/IMG_0101.JPG`, as that held photo
> was, finds no directory that differs, and is stored at
> `2019/2019-07/IMG_0101-2.JPG`.

## 4. Governing timestamp

**R-PHOTO-6.** Turbo-Collection MUST determine an item's governing timestamp
from its primary file, taking, in this order, whichever of these is available
first: a capture timestamp stating local wall-clock time; a capture timestamp
stating an instant together with whatever offset was in force at capture,
converted to local wall-clock time; a capture timestamp stating an instant with
no stated offset, read as local wall-clock time; a date stated in that file's
Supplied filename; that file's modification time at its import source.

**R-PHOTO-7.** Turbo-Collection MUST NOT convert a governing timestamp to UTC,
and MUST NOT shift it to whichever time zone a machine performing a run is in. A
day begins at 00:00:00 local wall-clock time and ends at 23:59:59.999 local
wall-clock time.

> **Example.** A 21:00 Helsinki photo is filed by local time, not shifted to UTC
> where it could fall in a different month.

**R-PHOTO-8.** Turbo-Collection MUST mark an item as having an **uncertain
date** when that item's governing timestamp came from a capture timestamp with
no stated offset, from a date stated in a Supplied filename, or from a file
modification time. Turbo-Collection MUST report every item with an uncertain
date, and MUST place that item under its governing timestamp regardless.

> **Example.** An item dated only from its filename is placed and flagged
> uncertain, never refused, which would leave it unpreserved.

## 5. Filenames

**R-PHOTO-9.** This Layout MUST NOT alter a collection filename. A collection
filename is governed by `R-NAME-*` requirements in
[`verify-spec.md`](../verify-spec.md), and by `turbo-collection-spec.md`
R-TGT-16 where its path has differing content.

## 6. Recording this Layout

**R-PHOTO-10.** Turbo-Collection MUST record `photo-path-layout`, this Layout's
identifier, together with this document's version, for every directory it fills
under this Layout. Which file carries that record, and under which field name,
is stated by whichever requirements define that file.

## 7. This document's bump test

Required of every normative document by `version-requirement.md` R-PUB-1. This
test is measured on **directories**, because a directory is what this document
puts into a TC Copy.

| Level     | Test                                                                                                                                                                                                                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MAJOR** | An item this Layout places would receive a different directory than it received under this document's previous version; or this Layout stops placing an item it placed; or an obligation is withdrawn or narrowed; or its document language or obligation vocabulary changes (`version-requirement.md` R-PUB-9). |
| **MINOR** | Additions only. Every item placed under this document's previous version keeps its directory, and every item already placed stays validly placed.                                                                                                                                                                |
| **PATCH** | Prose improvement that changes no obligation and moves no item.                                                                                                                                                                                                                                                  |
