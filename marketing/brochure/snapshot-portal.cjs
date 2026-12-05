// A static copy of an Admin portal page for the brochure, so the PDF shows
// the portal as real text and shapes (sharp at any zoom and in print)
// instead of a screenshot. Takes the demo data on the LOCAL emulators (never
// real records). Needs the same servers as capture-portal.cjs:
//   firebase emulators:start --only auth,firestore,storage,functions --project demo-qa
//   (cd admin-portal && node scripts/seed-emulators.mjs) && node apps/operator/play/demo-data.cjs
//   (cd admin-portal && npx vite)                                   -> http://localhost:5173
//
//   node marketing/brochure/snapshot-portal.cjs
//
// Writes shots/portal-dashboard.html: the rendered page with its CSS inlined,
// no scripts, and Montserrat from the static files in fonts/ (Chrome writes a
// variable font into a PDF as Type 3 glyphs, which print shops reject).
const path = require('path')
const fs = require('fs')
const { chromium } = require(path.join(__dirname, '..', '..', 'admin-portal', 'node_modules', '@playwright', 'test'))

const BASE = 'http://localhost:5173'
const OUT = path.join(__dirname, 'shots')
const WIDTH = 1280
const HEIGHT = 800

const PAGES = [{ name: 'portal-dashboard', url: '/', ready: /Recent activity|Activity/i }]

const FONTS = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' }
const fontFaces = Object.entries(FONTS)
  .map(
    ([w, n]) =>
      `@font-face{font-family:'Montserrat Variable';font-style:normal;font-weight:${w};font-display:block;src:url('../fonts/Montserrat-${n}.ttf') format('truetype')}`,
  )
  .join('\n')

;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, colorScheme: 'light' })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)))
  await page.goto(BASE + '/login')
  await page.getByLabel('Email').fill('admin@qauto.test')
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd!')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 })
  await page.waitForTimeout(2500)

  for (const p of PAGES) {
    await page.goto(BASE + p.url)
    await page.getByText(p.ready).first().waitFor({ timeout: 30000 })
    // Charts animate in; let them settle.
    await page.waitForTimeout(3500)
    await page.mouse.move(WIDTH - 10, HEIGHT - 10)

    const html = await page.evaluate(async (fontFaces) => {
      // The top bar marks the demo backend with an "Emulators" badge.
      for (const el of document.querySelectorAll('header *')) {
        if (el.children.length === 0 && el.textContent.trim() === 'Emulators') el.style.visibility = 'hidden'
      }
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur()

      const css = []
      for (const sheet of document.styleSheets) {
        let rules
        try {
          rules = sheet.cssRules
        } catch {
          continue
        }
        for (const r of rules) {
          if (r instanceof CSSFontFaceRule) continue // replaced by the static faces
          css.push(r.cssText)
        }
      }

      const toDataUrl = async (src) => {
        const blob = await (await fetch(src)).blob()
        return await new Promise((resolve) => {
          const fr = new FileReader()
          fr.onload = () => resolve(fr.result)
          fr.readAsDataURL(blob)
        })
      }

      const doc = document.documentElement.cloneNode(true)
      for (const el of doc.querySelectorAll('script, style, link, noscript, iframe')) el.remove()
      for (const img of doc.querySelectorAll('img')) {
        const live = [...document.images].find((i) => i.getAttribute('src') === img.getAttribute('src'))
        img.setAttribute('src', await toDataUrl(live ? live.currentSrc || live.src : img.src))
        img.removeAttribute('srcset')
        img.removeAttribute('loading')
      }
      // Form fields keep their live values.
      const liveInputs = document.querySelectorAll('input, textarea')
      doc.querySelectorAll('input, textarea').forEach((el, i) => {
        if (liveInputs[i]) el.setAttribute('value', liveInputs[i].value)
      })

      const head = doc.querySelector('head')
      head.innerHTML =
        '<meta charset="utf-8"><title>Admin portal snapshot</title>' +
        '<style>' +
        fontFaces +
        '\n' +
        css.join('\n') +
        '\n*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' +
        '\nhtml,body{overflow:hidden!important}' +
        '</style>'
      return '<!doctype html>\n' + doc.outerHTML
    }, fontFaces)

    const file = path.join(OUT, p.name + '.html')
    fs.writeFileSync(file, html)
    console.log('saved', path.relative(process.cwd(), file), Math.round(html.length / 1024) + ' KB')
  }
  await browser.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
