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
`pages/` (300 ppi previews) into `~/Downloads/Q Auto DAM brochure/v2`. On top
of version 1's inputs it uses `photos/cover-scan@2x.jpg` (the phone scanning
the label the right way round), `photos/hand-over@2x.jpg`,
`photos/assets/*@2x.jpg`, `shots/portal-dashboard.html`, the bilingual
wordmark (`assets/Q-Auto White.svg`) and the sign-in screen's pattern
(`assets/Login Background Pattern.svg`). Version 1 uses
`photos/scan-floor-jack.jpg`, in which the phone faces the wrong way.

Version 2 keeps everything sharp on screen as well as in print:

- **App screens** are never shown narrower than 70 mm, or they are shown as
  a close-up of part of a screen (the phone's `scroll` option). A whole
  phone at 45-55 mm shrinks the app's text to about 4 pt, which a screen
  can only draw as a grey smudge next to the brochure's own text.
- **The Admin portal** is a static copy of the dashboard
  (`shots/portal-dashboard.html`, made by `snapshot-portal.cjs` from the
  demo data), placed in an iframe and printed as real text and shapes. It
  uses static Montserrat files (`fonts/Montserrat-*.ttf`), as the
  portal's variable font would turn into Type 3 glyphs in the PDF.
- **Photos** are enlarged 2x by `upscale.py` (Real-ESRGAN x2plus on the CPU,
  mixed 4:1 with a Lanczos enlargement; the docstring says where the
  weights come from). The originals are 1152 x 2048 (cover), 2048 x 1152
  (hand-over) and 1280 x 720 (assets).

## What it uses

| Input                                       | Made by                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/operator/play/graphics/raw/*.png`     | `apps/operator/play/capture-screens.cjs` (Operator app, demo data)      |
| `shots/portal-*.png`                        | `capture-portal.cjs` (Admin portal, demo data; see the comment at its top for the servers it needs) |
| `shots/portal-dashboard.html`               | `snapshot-portal.cjs` (same servers)                                    |
| `photos/*.jpg`, `apps/operator/play/demo-photos/*.jpg` | Generated stock-style pictures, not photos of real Q-Auto assets |
| `photos/**/*@2x.jpg`                        | `upscale.py` from the pictures above                                    |
| `fonts/Manrope-*.ttf`                       | Static weights cut from the Manrope variable font (SIL OFL, `fonts/OFL-Manrope.txt`) with fontTools |
| `fonts/Montserrat-*.ttf`                    | Static weights cut from `@fontsource-variable/montserrat` in `admin-portal/` (SIL OFL, `fonts/OFL-Montserrat.txt`) |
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
