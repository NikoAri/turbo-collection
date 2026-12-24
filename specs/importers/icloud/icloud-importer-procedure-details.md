# Turbo-Collection: iCloud Importer Procedure, Details

Background for [`icloud-importer-procedure.md`](icloud-importer-procedure.md),
whose steps are complete without it: why each step is there, how an export is
checked, and where its clicks have been seen to work. This document binds
nobody.

## Why iCloud has a procedure

In this version iCloud is not an Import Source of its own. A person copies
photos out of iCloud into a folder, through Photos on a Mac, and an import from
Local-folder Import Source then takes that folder in.

## Why each step is there

**No download first.** With Optimize Mac Storage on, Photos may keep only a
smaller copy of a photo on your Mac, with its original in iCloud. Photos is
expected to fetch each original as it exports it, which has not been seen here
yet: a year's export on 2026-12-23 left that Mac's free space as it was, so its
originals were probably on that Mac already. Download Originals to this Mac, in
Photos > Settings > iCloud, would fetch them beforehand, but it downloads a
whole library, not one batch, and a Mac may have no room for that. R-ICLOUD-1,
now withdrawn, asked for it.

**A batch small enough to count.** `turbo-collection-import-procedure.md`
R-IMP-5 asks for it, until export completeness at scale has been measured. A
new, empty folder holds that batch and nothing else, so its files can be
counted. Its name says where its photos came from and which batch it holds.

**Export settings.** Together, R-ICLOUD-3's settings give each photo as its
unmodified original:

| Setting            | Value         | What it gives                                     |
| ------------------ | ------------- | ------------------------------------------------- |
| Export IPTC as XMP | off           | No `.xmp` file beside a photo                     |
| File Name          | Use File Name | Each photo under its own filename                 |
| Subfolder Format   | None          | A folder for each date, with no place in its name |

That menu item reads "Export Unmodified Originals For" and a number of items.
Another item beside it, "Export" and a number of items, is not the one to use:
it can convert a photo, and gives it with its edits.

**Subfolder Format.** Photos puts each photo in a folder named by its date, such
as `Apr 6, 2025`, even with None. Moment Name adds a folder inside that one, and
its name holds a place, such as `Home, April 6, 2025`. An import keeps those
names in its manifest entries, so None keeps places out of them.

**Dates in folder names.** Some files hold no capture time, such as a video
saved from a message. Photos still has a date for each, and in an export only
its folder's name holds that date. An import files such a file by its
modification time, which can be wrong. In an export of all of 2025, a dry run
found 10 such files, and none would go into its folder's month.

**Checking before an import.** An export that falls short leaves out photos
without an import being able to tell, and Photos has not been seen to say when
an export is done.

## How that script checks an export

[`photos-export-check.ts`](../../../scripts/photos-export-check.ts) looks at
that folder every few seconds. Once it holds as many items as Photos named, and
has stopped changing, that export is complete. If nothing new comes for a minute
before then, that script ends with an error.

It counts items as Photos does, since a folder normally holds more files than
that:

- **A Live Photo** is one item in two files, a still and a `.mov` of its name.
- **Any other video** is an item of its own.
- **An `.aae` file** is no item. Photos adds one to some photos, such as
  `IMG_O1234.aae` beside `IMG_1234.HEIC`, and one opened on 2026-12-23 held
  adjustments from Apple's Camera.

A video that only happens to share a photo's name is taken for a Live Photo's,
so that export counts one item short. How a RAW photo with a JPEG beside it
counts has not been seen.

## Running that script on a Mac

That script runs on whichever Mac holds that export, in that Mac's own clone of
this repository. Where that clone has no such script yet, `git pull` there
brings it. It needs Node.js, and no `npm install`.

From another computer, VS Code reaches that Mac through a tunnel, once it is set
up on that Mac:
[VS Code's Remote Tunnels](https://code.visualstudio.com/docs/remote/tunnels).
What is typed in that window's terminal runs on that Mac.

macOS asks before a terminal, or VS Code, reads Documents, Desktop or Downloads.
Refused, that script ends with an `operation not permitted` error. That answer
is changed in System Settings > Privacy & Security > Files and Folders. A folder
directly in a home folder, as in R-ICLOUD-3's example, needs no such permission.

## Where this was seen to work

This procedure has not been executed start to finish.

| Date       | macOS                | Seen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-07-27 | 26.5.2 (build 25F84) | Export Unmodified Original's File Name and Subfolder Format settings; each Live Photo exported as a still and a `.mov`, so 6 items gave 11 files and 12 items gave 23 files                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-12-23 | 27.2.1               | Months view and Export Unmodified Originals, for all of 2025: 3,558 items gave 3,316 stills, 2,779 videos beside a still of the same name, 242 videos alone and 92 `.aae` files, so none was missing. Of 3,299 HEIC and JPEG stills, 3,292 had 7 megapixels or more. Its files were in folders named by date, as in another export with Subfolder Format set to None, and a trial import copied every file, byte for byte equal. A second export, with Moment Name, gave as many files of each kind, in folders named by place inside those |

Taken from Apple's documentation and not observed: what Export IPTC as XMP
writes. Not checked at all: whether an export fetches an original that is in
iCloud alone.

Each execution in full adds its date and its macOS version here. Each major
macOS release is a reason to execute this procedure again, since Photos can
change with it.

## Writing steps in that procedure

A step says what it achieves as well as where to click: "each as its unmodified
original", then "File > Export > Export Unmodified Original". A click path alone
cannot migrate. When a step becomes automatable, what it achieves is already
written down and moves into whichever importer specification automates it.
Expect traffic in both directions: a vendor removing an interface moves an
automated step back out. Where clicks alone do not show what they achieve, this
document says so.
