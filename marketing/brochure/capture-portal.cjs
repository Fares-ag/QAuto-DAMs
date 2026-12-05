// Screenshots of the Admin portal for the brochure, taken from the demo data
// on the LOCAL emulators (never real records). Needs, from the repo root:
//   firebase emulators:start --only auth,firestore,storage,functions --project demo-qa
//   (cd admin-portal && node scripts/seed-emulators.mjs) && node apps/operator/play/demo-data.cjs
//   (cd admin-portal && npx vite)                                   -> http://localhost:5173
//   (cd apps/operator/build/web && python -m http.server 8090 --bind 127.0.0.1)   (item photos)
//
//   node marketing/brochure/capture-portal.cjs [page,page,...]
const path = require('path')
const fs = require('fs')
const { chromium } = require(path.join(__dirname, '..', '..', 'admin-portal', 'node_modules', '@playwright', 'test'))

const OUT = path.join(__dirname, 'shots')
const BASE = 'http://localhost:5173'
const only = process.argv[2] ? process.argv[2].split(',') : null

const PAGES = [
  { name: 'portal-dashboard', url: '/', ready: /Recent activity|Activity/i },
  { name: 'portal-assets', url: '/assets?sort=name', ready: /Air compressor 8/ },
  { name: 'portal-labels', url: '/labels', ready: /Air compressor 8/ },
]

;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)))
  await page.goto(BASE + '/login')
  await page.getByLabel('Email').fill('admin@qauto.test')
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 })
  await page.waitForTimeout(2500)

  for (const p of PAGES) {
    if (only && !only.includes(p.name)) continue
    await page.goto(BASE + p.url)
    await page.getByText(p.ready).first().waitFor({ timeout: 30000 })
    // Charts animate in and photos load late; give them time.
    await page.waitForTimeout(3500)
    await page.mouse.move(1430, 890)
    // The top bar marks the demo backend with an "Emulators" badge; hide it.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('header *')) {
        if (el.children.length === 0 && el.textContent.trim() === 'Emulators') el.style.visibility = 'hidden'
      }
    })
    await page.screenshot({ path: path.join(OUT, p.name + '.png') })
    console.log('saved', p.name)
  }
  await browser.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
