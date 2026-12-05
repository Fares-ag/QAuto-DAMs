# Q Auto DAM brochure

An 8-page A4 booklet about Q Auto DAM for Q-Auto staff and managers, made
from HTML with Chrome (through the Playwright installed in `admin-portal/`).

```sh
node marketing/brochure/make-brochure.mjs [output folder]
```

The default output folder is `~/Downloads/Q Auto DAM brochure`. It gets:

| File                            | For                                                                   |
| ------------------------------- | --------------------------------------------------------------------- |
| `Q-Auto-DAM-brochure.pdf`       | Email and screens: A4 pages                                           |
| `Q-Auto-DAM-brochure-print.pdf` | The print shop: 3 mm bleed, crop marks, trim and bleed boxes set     |
| `pages/page-1.png` … `page-8.png` | Previews                                                           |

### Version 2

```sh
node marketing/brochure/make-brochure-v2.mjs [output folder]
```

Writes `Q-Auto-DAM-brochure-v2.pdf`, `Q-Auto-DAM-brochure-v2-print.pdf` and
`pages/` into `~/Downloads/Q Auto DAM brochure/v2`. It uses the same inputs
plus `photos/cover-scan@2x.jpg` (the phone scanning the label the right way
round; `cover-scan.jpg` enlarged 2x with Lanczos and a light unsharp mask,
to be replaced by a true 4K version), `photos/hand-over.jpg`, the
bilingual wordmark (`assets/Q-Auto White.svg`) and the sign-in screen's
pattern (`assets/Login Background Pattern.svg`). Version 1 uses
`photos/scan-floor-jack.jpg`, in which the phone faces the wrong way.

## What it uses

| Input                                       | Made by                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/operator/play/graphics/raw/*.png`     | `apps/operator/play/capture-screens.cjs` (Operator app, demo data)      |
| `shots/portal-*.png`                        | `capture-portal.cjs` (Admin portal, demo data; see the comment at its top for the servers it needs) |
| `photos/*.jpg`, `apps/operator/play/demo-photos/*.jpg` | Generated stock-style pictures, not photos of real Q-Auto assets |
| `fonts/Manrope-*.ttf`                       | Static weights cut from the Manrope variable font (SIL OFL, `fonts/OFL.txt`) with fontTools |
| `assets/QAuto Logo.svg`                     | The logo                                                                |

Two choices that keep the print PDF clean for print shops:

- **Static fonts.** Chrome embeds a variable font as Type 3 glyphs, which
  print shops' checks often reject. The four static Manrope files embed as
  TrueType.
- **Baked cover.** The cover photo, its fade and the black below it are
  rendered to one 300 ppi JPEG first, so the PDF has no see-through layer
  there.

All screenshots come from the local emulators (project `demo-qa`), never
from the live project. The Google Play QR code works once the app is
published.
