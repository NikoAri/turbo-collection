# Turbo-Collection: iCloud Importer Procedure

> **Version:** 0.1.0-draft  
> **Created:** 2026-07-25  
> **Status:** Draft. Not yet executed start to finish. R-ICLOUD-1 was withdrawn
> on 2026-12-23 and its number is not reused.  
> **Why any of this:**
> [`icloud-importer-procedure-details.md`](icloud-importer-procedure-details.md)

Copy photos out of iCloud into a folder, each as its unmodified original,
through Photos on a Mac. Then import that folder
([`turbo-collection-import-procedure.md`](../../procedures/turbo-collection-import-procedure.md)
R-IMP-2), from Local-folder Import Source.

Written under [`../../language-requirement.md`](../../language-requirement.md).
Terms: `turbo-collection-spec.md` Section 3. Prefix: `R-ICLOUD-*`.

---

**R-ICLOUD-2.** Select a batch of photos:

1. Launch Photos.
2. In its main window, open Library > Months.
3. Select multiple tiles.

**R-ICLOUD-3.** Export that batch:

1. Select File > Export > Export Unmodified Originals, and note how many items
   it names. An export dialog appears.
2. Set:
   - Export IPTC as XMP: unchecked
   - File Name: Use File Name
   - Subfolder Format: None
3. Click Export.
4. Select a new, empty folder outside every TC Copy, such as `icloud-2019-03`.

**R-ICLOUD-4.** Check that export:

1. Open a terminal on that Mac:
   - At that Mac: open Terminal.
   - From another computer: in VS Code, run
     `Remote-Tunnels: Connect to Tunnel...` and select that Mac. In its window,
     select Terminal > New Terminal.
2. In this repository's directory on that Mac, run this script, with that folder
   and how many items Photos named:

   ```Terminal
   cd ~/Repos/turbo-collection
   node scripts/photos-export-check.ts ~/icloud-2019-03 412
   ```

3. Wait until it prints `Export complete`.
4. If it ends with an error instead, do what that error says before importing
   that folder.
