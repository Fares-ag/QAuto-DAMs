# Bodyshop equipment import

A one-time import of the **Bodyshop Master Equipment List** workbook into Q Auto DAM. The portal's
Excel import only reads vehicle lists, so it can't take this workbook, which has:

- three equipment lists;
- quantities;
- 141 embedded photos.

These scripts do the import in three steps: review, test, live.

The workbook, the review sheet and the photos are company data and stay out of git. By default
everything is written to `~/Downloads/Bodyshop import/`.

## 1. Make the review sheet

```sh
python -I admin-portal/scripts/bodyshop/extract.py "<path to>/Bodyshop Master Equipment List.xlsx"
```

This writes `review.xlsx`, with one row per line of equipment, plus `photos/`.

The script proposes for each line:

- a name, with obvious typos corrected and the original kept beside it;
- a department, category and location;
- whether each unit becomes its own asset ("Each unit": one asset and one QR label per unit) or the line becomes one asset with a quantity ("One asset", used for small consumables);
- a photo.

The Flags column lists what needs a look: corrected names, photos shared between lines, unclear names, and lines with no site photo.

Lines without a site photo start their description with "To verify (no site photo)", so a search for "To verify" finds them in the portal and the app.

Edit `review.xlsx` in Excel and save it. The Read me sheet explains each column.

## 2. Try it on the emulators

```sh
# emulators running and seeded (see the portal README), then from admin-portal/:
node scripts/bodyshop/import.mjs                 # dry run: what would be created, asset IDs
node scripts/bodyshop/import.mjs --write         # import
node scripts/bodyshop/import.mjs --undo          # remove it again
```

## 3. Live

```sh
node scripts/bodyshop/import.mjs --target live                                   # dry run, reads only
node scripts/bodyshop/import.mjs --target live --write --confirm --actor <uid>   # import
```

`--target live` uses the service-account key (`secrets/qauto-dam-sa.json`, `--key` or
`GOOGLE_APPLICATION_CREDENTIALS`).

`--actor` is the uid of the admin the history entries are credited to: the last part of the
address of their page under **Users** in the portal. Without it the entries read "Unknown user",
with the note "Imported from the Bodyshop Master Equipment List".

Check the dry run before writing:

- **Departments, categories, locations.** The dry run says which existing ones are used and which would be created. Rename them in the review sheet to match existing ones if needed.
- **Asset IDs.** The new IDs continue the system's own sequence (`assetCounter/default`). The lifts keep their bay tags (`WS-BAY-AU01.LF01`).

What the import writes:

- **Assets.** Each asset gets its photo under `items/{itemId}/`, a `create` history entry in the same batch, and `customFields.importRef` (`bodyshop-2026-12:<ref>:<unit>`). The ref makes a re-run skip what is already in, so a stopped run can simply be started again.
- **Counter.** The asset-ID counter is moved on.
- **Log files**, in the output folder: `plan-<target>.json`, `import-log-<target>.csv` and `undo-<target>.json`.

`--undo` (with `--confirm` on live):

- removes the listed assets, their history entries and photos;
- skips any asset that has been used since;
- removes the departments, categories and locations the import created, if nothing uses them;
- puts the asset-ID counter back, if nothing else has moved it.

Tests for the row-to-document mapping: `node --test scripts/bodyshop/mapping.test.mjs`.

## Audi lifts recorded twice

The live dry run showed that the workbook's Lifts & Machines sheet was already in the system, twice. There were two records per lift:

- the 2025 tagging round, such as `2025_00400`, with QR tags, photos and SAP data;
- an Aug 2026 import, such as `AU01`, with serial numbers and models.

Those lines were left out of the import. `merge-audi-lifts.mjs` merges the 21 Audi pairs that the site list confirms. For each pair it:

- keeps the tagged record;
- copies the serial number, model and AU code onto it, filling only empty fields and touching no finance field;
- removes the AU record;
- writes a history entry for each change.

```sh
node scripts/bodyshop/merge-audi-lifts.mjs --target live                    # dry run: checks every pair
node scripts/bodyshop/merge-audi-lifts.mjs --target live --write --confirm  # backup, then merge
node scripts/bodyshop/merge-audi-lifts.mjs --target live --undo --confirm   # restore from the backup
```

The backup is `lift-merge-backup-<target>.json` in the output folder.

The VW lifts and the unmatched records are left as they are. `lift-reconciliation.xlsx` lists them for a site check.
