// Draws the Operator app's launcher icons and its Play Store graphics from
// the Q-Auto logo (assets/QAuto Logo.svg), with Chrome via Playwright.
//
//   node apps/operator/play/make-graphics.mjs
//
// Writes the Android icons into apps/operator/android/app/src/main/res and
// the store graphics (512 px icon, 1024×500 feature graphic) into
// apps/operator/play/graphics.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

function featureHtml() {
  return `<html><body style="margin:0">
    <div style="width:1024px;height:500px;background:${PAPER};display:flex;align-items:center;justify-content:center;gap:48px;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:${INK}">
      <div style="width:200px;height:200px">${logo}</div>
      <div>
        <div style="font-size:84px;font-weight:800;letter-spacing:-2px;line-height:1">Q Auto DAM</div>
        <div style="font-size:34px;font-weight:500;margin-top:18px;color:#555">Asset inventory for operators</div>
      </div>
    </div></body></html>`
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
const page = await browser.newPage()

async function shoot(html, width, height, file, transparent = false) {
  await page.setViewportSize({ width, height })
  await page.setContent(html)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, await page.screenshot({ omitBackground: transparent }))
}

// Launcher icons, per screen density (dp × density).
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [name, density] of Object.entries(densities)) {
  // Older Android: a white rounded square with the logo.
  const legacy = Math.round(48 * density)
  await shoot(
    iconHtml(legacy, { scale: 0.62, radius: legacy * 0.22, background: PAPER }),
    legacy,
    legacy,
    join(res, `mipmap-${name}`, 'ic_launcher.png'),
    true,
  )
  // Android 8 and later: the logo as a foreground layer on 108 dp, inside
  // the 66 dp area every launcher mask keeps.
  const adaptive = Math.round(108 * density)
  await shoot(
    iconHtml(adaptive, { scale: 0.4, radius: 0, background: 'transparent' }),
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
  iconHtml(512, { scale: 0.62, radius: 0, background: PAPER }),
  512,
  512,
  join(out, 'icon-512.png'),
)
await shoot(featureHtml(), 1024, 500, join(out, 'feature-graphic-1024x500.png'))

await browser.close()
console.log('icons written to', res, '\nstore graphics written to', out)
