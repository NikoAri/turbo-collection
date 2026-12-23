# Turbo-Collection: Supplied-Path Layout Specification

> **Version:** 0.1.0-draft  
> **Created:** 2026-10-06  
> **Status:** Draft.

This document is normative over one **Layout**: a content file is stored at
whichever path its import source supplied for it, so a tree of files enters a TC
Copy in whatever shape it had at its import source. It states which items that
Layout is able to place ([`import-spec.md`](../import-spec.md) R-SRC-15), and
which path each file receives.

It governs **content files** and nothing else. Where a manifest, a receipt, or a
configuration file sits is stated by whichever requirements define each of
those, never here.

Requirement ID prefix: **`R-FOUND-*`**.

> **Rationale.** Why this Layout sits beneath every other as a floor:
> [layout-selection decision](../../docs/decisions/2026-10-26-layout-selection-decision.md).

---

## 0. Role and scope

This document binds Turbo-Collection's implementation. It answers one question:
given a file and a path its import source supplied for it, where in a TC Copy
does that file go.

One rule serves each of these roles:

- **Primary Layout.** An Importer specification names this Layout to govern an
  Import's Items (`import-spec.md` R-SRC-15).
- **Floor.** This Layout takes an item that another primary layout is not able
  to place, so no item is left out of a collection for want of a place
  (`import-spec.md` R-SRC-20).

It does not decide what a file inside a directory is called, which `R-NAME-*`
requirements own, and it does not decide which files a TC Copy ignores, which an
ignore file does (`meta-file-spec.md` R-MFILE-20).

## 1. Terminology

Per `language-requirement.md` R-LANG-5, this section is self-contained.

- **Collection.** A set of files this project preserves, held as one or more
  peer TC Copies.

- **TC Copy.** One physical instance of a collection, held on one storage
  medium; TC stands for Turbo-Collection. TC Copies are peers.

- **TC Directory.** A TC Copy's root directory, which holds every file of that
  TC Copy.

- **Content file.** Any file a TC Copy holds that is neither a meta file nor an
  ignored file.

- **Meta file.** A file that describes a TC Copy or what happened to it, such as
  a manifest or a receipt.

- **Ignored file.** A file in a TC Copy that matches a pattern in that TC Copy's
  ignore file.

- **Item.** One logical thing supplied by an import source, which may comprise
  several content files.

- **Import Source.** One way of getting files into a collection, such as a
  camera card or a directory of existing files. An import source is an instance,
  named by an operator; a leaf manifest records which one placed a directory
  (`meta-file-spec.md` R-MFILE-9).

- **Importer.** A component that brings files into a collection from one import
  source.

- **Layout.** A rule that determines where in a TC Copy a content file is
  stored, given that file's own bytes, any metadata its import source supplied
  with it, and that import source.

- **Primary Layout.** A single Layout that governs an Import's Items, as its
  Importer specification states.

- **Layout identifier.** This Layout's name as recorded in a TC Copy:
  **`supplied-path-layout`**.

- **Supplied path.** A path a file has at its import source, relative to a root
  its importer specification states. An importer supplies it with every file
  (`import-spec.md` R-SRC-21).

- **Collection filename.** A name a content file carries inside a TC Copy.

## 2. What this Layout places

**R-FOUND-1.** This Layout is able to place every item. Turbo-Collection MUST
NOT decline to place an item under this Layout on account of that item's bytes,
its kind, or its filename extension.

> **Example.** A spreadsheet, a PDF, and a file with no extension are all
> placed, each at its supplied path.

## 3. A file's path

**R-FOUND-3.** For an Item from any Import Source, Turbo-Collection MUST store
every Content file it places under this Layout at
`<import source>/<supplied path>`, relative to a TC Directory, where
`<import source>` is that Import Source's identifier, recorded as
`importSource.specId` in each manifest beneath that directory
(`meta-file-spec.md` R-MFILE-9), and `<supplied path>` is that file's Supplied
path. This rule applies alike to an Item of an Import whose Primary Layout is
this Layout, and to an Item this Layout takes in its role as floor. Where that
path already has differing content, `turbo-collection-spec.md` R-TGT-16 states
which filename that file gets.

> **Example.** Local-folder Import Source reads a folder named `moon-laptop` and
> supplies `moon-laptop/Woodwork/birdhouse/drawing.pdf` as one file's Supplied
> path. That file is stored at
> `local-folder/moon-laptop/Woodwork/birdhouse/drawing.pdf`, so trees from two
> Import Sources never merge into one directory.

**R-FOUND-4.** An importer MUST supply a relative path, and Turbo-Collection
MUST write that path with segments joined by `/`. Turbo-Collection MUST NOT
store a file outside whichever directory R-FOUND-3 names for it.
Turbo-Collection MUST refuse an item holding a file whose supplied path is
absolute, is empty, or contains a segment that is `.` or `..`, and MUST report
every item refused this way.

> **Example.** A supplied path of `../../Windows/notes.txt` is refused and
> reported, never resolved to a place outside its TC Copy.

## 4. Filenames

**R-FOUND-5.** Turbo-Collection MUST preserve every segment of a supplied path
exactly as supplied, including its letter case, except where a TC Copy already
holds that segment in another letter case or another Unicode normalization
(`turbo-collection-spec.md` R-TGT-14), or where `turbo-collection-spec.md`
R-TGT-16 adds a number to a filename. This Layout MUST NOT alter a collection
filename, which is governed by `R-NAME-*` requirements in
[`verify-spec.md`](../verify-spec.md).

## 5. Recording this Layout

**R-FOUND-6.** Turbo-Collection MUST record `supplied-path-layout`, this
Layout's identifier, together with this document's version, for every directory
it fills under this Layout. Which file carries that record, and under which
field name, is stated by whichever requirements define that file.

## 6. This document's bump test

Required of every normative document by `version-requirement.md` R-PUB-1. This
test is measured on **paths**, because a path is what this document gives a file
in a TC Copy.

| Level     | Test                                                                                                                                                                                                                                                                                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MAJOR** | A file this Layout places would receive a different path than it received under this document's previous version; or this Layout stops placing an item it placed; or an obligation is withdrawn or narrowed; or its document language or obligation vocabulary changes (`version-requirement.md` R-PUB-9). |
| **MINOR** | Additions only. Every file placed under this document's previous version keeps its path, and every file already placed stays validly placed.                                                                                                                                                               |
| **PATCH** | Prose improvement that changes no obligation and moves no file.                                                                                                                                                                                                                                            |
