// Draws the Operator app's launcher icons and its Play Store graphics from
// the Q-Auto logo (assets/QAuto Logo.svg), with Chrome via Playwright.
//
//   node apps/operator/play/make-graphics.mjs
//
// Writes the Android icons into apps/operator/android/app/src/main/res and
// the store graphics (512 px icon, 1024×500 feature graphic) into
// apps/operator/play/graphics.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..', '..')
const res = join(root, 'apps', 'operator', 'android', 'app', 'src', 'main', 'res')
const out = join(here, 'graphics')
const require = createRequire(join(root, 'admin-portal', 'package.json'))
const { chromium } = require('@playwright/test')

const logo = readFileSync(join(root, 'assets', 'QAuto Logo.svg'), 'utf8')
  .replace(/width="\d+"/, 'width="100%"')
  .replace(/height="\d+"/, 'height="100%"')

const INK = '#111111'
const PAPER = '#ffffff'

/** A square with the logo centred, the logo filling `scale` of the side. */
function iconHtml(size, { scale, radius, background }) {
  const inner = Math.round(size * scale)
  return `<html><body style="margin:0;background:transparent">
    <div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:${background};border-radius:${radius}px">
      <div style="width:${inner}px;height:${inner}px;color:${INK}">${logo.replaceAll('fill="black"', `fill="${INK}"`)}</div>
    </div></body></html>`
}

// The feature graphic: name and tagline on the left, the Today screen in a
// phone frame on the right (graphics/raw/01-today.png from
// capture-screens.cjs; the frame is left out when that capture is missing).
function featureHtml() {
  const todayPng = join(here, 'graphics', 'raw', '01-today.png')
  const phone = existsSync(todayPng)
    ? `<div style="position:absolute;left:660px;top:64px;width:300px;padding:10px;border-radius:38px;background:${INK};box-shadow:0 30px 70px rgba(0,0,0,.22)">
         <img src="data:image/png;base64,${readFileSync(todayPng).toString('base64')}" style="display:block;width:300px;border-radius:28px">
       </div>`
    : ''
  return `<html><head><meta charset="utf-8">
    <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;800&display=swap" rel="stylesheet">
    </head><body style="margin:0">
    <div style="position:relative;width:1024px;height:500px;overflow:hidden;background:${PAPER};font-family:Manrope,'Segoe UI',Roboto,Arial,sans-serif;color:${INK}">
      <div style="position:absolute;left:72px;top:88px;width:560px">
        <div style="width:72px;height:72px;margin-bottom:34px">${logo}</div>
        <div style="font-size:78px;font-weight:800;letter-spacing:-2.6px;line-height:1">Q Auto DAM</div>
        <div style="font-size:30px;font-weight:500;line-height:1.3;margin-top:22px;color:#5c5c5c">Scan, check out and track company assets from your phone.</div>
      </div>
      ${phone}
    </div></body></html>`
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
const page = await browser.newPage()

async function shoot(html, width, height, file, transparent = false) {
  await page.setViewportSize({ width, height })
  await page.setContent(html, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, await page.screenshot({ omitBackground: transparent }))
}

// Launcher icons, per screen density (dp × density).
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [name, density] of Object.entries(densities)) {
  // Older Android: a white rounded square with the logo.
  const legacy = Math.round(48 * density)
  await shoot(
    iconHtml(legacy, { scale: 0.8, radius: legacy * 0.22, background: PAPER }),
    legacy,
    legacy,
    join(res, `mipmap-${name}`, 'ic_launcher.png'),
    true,
  )
  // Android 8 and later: the logo as a foreground layer on 108 dp, inside
  // the 66 dp area every launcher mask keeps.
  const adaptive = Math.round(108 * density)
  await shoot(
    iconHtml(adaptive, { scale: 0.62, radius: 0, background: 'transparent' }),
    adaptive,
    adaptive,
    join(res, `mipmap-${name}`, 'ic_launcher_foreground.png'),
    true,
  )
}
mkdirSync(join(res, 'mipmap-anydpi-v26'), { recursive: true })
writeFileSync(
  join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`,
)
writeFileSync(
  join(res, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${PAPER}</color>
</resources>
`,
)

// Store graphics. Play rounds the icon itself, so it is a full square.
await shoot(
  iconHtml(512, { scale: 0.8, radius: 0, background: PAPER }),
  512,
  512,
  join(out, 'icon-512.png'),
)
await shoot(featureHtml(), 1024, 500, join(out, 'feature-graphic-1024x500.png'))

await browser.close()
console.log('icons written to', res, '\nstore graphics written to', out)
