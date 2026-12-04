// Composes the Play Store phone screenshots: each raw capture from
// capture-screens.cjs (graphics/raw/*.png, 1236×2196) is placed in a phone
// frame under a headline, on a 1080×1920 (9:16) canvas, with Chrome via
// Playwright. Light and dark pages alternate.
//
//   node apps/operator/play/make-screenshots.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..', '..')
const raw = join(here, 'graphics', 'raw')
const out = join(here, 'graphics', 'screenshots')
const require = createRequire(join(root, 'admin-portal', 'package.json'))
const { chromium } = require('@playwright/test')

const INK = '#111111'
const PAPER = '#f4f4f2'

const logo = readFileSync(join(root, 'assets', 'QAuto Logo.svg'), 'utf8')
  .replace(/width="\d+"/, 'width="100%"')
  .replace(/height="\d+"/, 'height="100%"')

const SHOTS = [
  {
    file: '01-today',
    title: 'Your day at a glance',
    text: 'What is out, what is due back today and what is overdue.',
  },
  {
    file: '02-items',
    title: 'Every asset, one search',
    text: 'Filter by status, department or location and open any item in a tap.',
  },
  {
    file: '03-item-detail',
    title: 'Know who has what',
    text: 'Each asset shows its holder, the due date and its full history.',
  },
  {
    file: '04-check-out',
    title: 'Hand over in seconds',
    text: 'Pick a colleague, set a due date, done.',
  },
  {
    file: '05-hand-over',
    title: 'Signed on screen',
    text: 'The receiver signs on the phone and the signature stays with the record.',
  },
  {
    file: '06-alerts',
    title: 'Nothing slips through',
    text: 'Overdue returns, open issues and renewals, all in one place.',
  },
]

function pageHtml({ title, text }, png, dark) {
  const bg = dark ? INK : PAPER
  const fg = dark ? '#ffffff' : INK
  const muted = dark ? '#a3a3a3' : '#5c5c5c'
  const frame = dark
    ? 'background:#262626;border:2px solid #3a3a3a;box-shadow:0 60px 140px rgba(0,0,0,.65)'
    : `background:${INK};box-shadow:0 60px 140px rgba(0,0,0,.24),0 14px 36px rgba(0,0,0,.12)`
  return `<!doctype html><html><head><meta charset="utf-8">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;800&display=swap" rel="stylesheet">
  <style>
    body { margin: 0; }
    .canvas { position: relative; width: 1080px; height: 1920px; overflow: hidden; background: ${bg};
      font-family: Manrope, 'Segoe UI', Roboto, Arial, sans-serif; color: ${fg}; }
    .brand { position: absolute; left: 80px; top: 104px; display: flex; align-items: center; gap: 16px;
      font-size: 30px; font-weight: 600; letter-spacing: -0.3px; }
    .brand .mark { width: 44px; height: 44px; color: ${fg}; }
    .copy { position: absolute; left: 80px; right: 80px; top: 214px; }
    h1 { margin: 0; font-size: 78px; font-weight: 800; line-height: 1.04; letter-spacing: -2.6px; }
    p { margin: 26px 0 0; font-size: 37px; font-weight: 500; line-height: 1.34; color: ${muted}; max-width: 880px; }
    .phone { position: absolute; left: 50%; top: 620px; transform: translateX(-50%); width: 840px;
      padding: 18px; border-radius: 66px; ${frame} }
    .phone img { display: block; width: 840px; height: auto; border-radius: 48px; }
  </style></head><body><div class="canvas">
    <div class="brand"><div class="mark">${logo.replaceAll('fill="black"', 'fill="currentColor"')}</div>Q Auto DAM</div>
    <div class="copy"><h1>${title}</h1><p>${text}</p></div>
    <div class="phone"><img src="data:image/png;base64,${png}"></div>
  </div></body></html>`
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })
mkdirSync(out, { recursive: true })

for (const [index, shot] of SHOTS.entries()) {
  const png = readFileSync(join(raw, `${shot.file}.png`)).toString('base64')
  await page.setContent(pageHtml(shot, png, index % 2 === 1), { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  writeFileSync(join(out, `${shot.file}.png`), await page.screenshot())
  console.log('wrote', shot.file)
}

await browser.close()
