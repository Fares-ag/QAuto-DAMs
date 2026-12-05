// Version 2 of the Q Auto DAM brochure: an 8-page A4 booklet, built with
// Chrome via the Playwright installed in admin-portal/.
//
//   node marketing/brochure/make-brochure-v2.mjs [output folder]
//
// Writes, into "~/Downloads/Q Auto DAM brochure/v2" unless a folder is given:
//   Q-Auto-DAM-brochure-v2.pdf        A4 pages, for email and screens
//   Q-Auto-DAM-brochure-v2-print.pdf  A4 + 3 mm bleed and crop marks, for a print shop
//   pages/page-1.png … page-8.png     previews
//
// Compared with version 1 (make-brochure.mjs): a cover photo in which the
// phone scans the label the right way round, a photo of a signed hand-over,
// Q-Auto's bilingual wordmark and the diagonal pattern from the sign-in
// screen, numbered sections, and spreads that pair up (light, dark, light).
//
// Sharpness: app screenshots are shown at 70 mm or wider (or as a close-up of
// part of a screen), so their text is not shrunk below what a screen can
// draw cleanly; the Admin portal is a static copy of the page
// (shots/portal-dashboard.html, from snapshot-portal.cjs) and prints as real
// text and shapes; the photos are 2x Real-ESRGAN enlargements (upscale.py).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const require = createRequire(join(root, 'admin-portal', 'package.json'))
const { chromium } = require('@playwright/test')
const QRCode = require('qrcode')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const Lucide = require('lucide-react')

const OUT = process.argv[2] ?? join(homedir(), 'Downloads', 'Q Auto DAM brochure', 'v2')
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.qauto.dam.operator'
const WEB_URL = 'https://qauto-dam.web.app'

// ── Pictures and brand ──────────────────────────────────────────────────────
const fileUrl = (...p) => pathToFileURL(join(...p)).href
const app = (n) => fileUrl(root, 'apps', 'operator', 'play', 'graphics', 'raw', `${n}.png`)
const portal = (n) => fileUrl(here, 'shots', `${n}.html`)
const photo = (n) => fileUrl(here, 'photos', n)
const assetPhoto = (n) => fileUrl(here, 'photos', 'assets', n)

// The portal snapshot is a 1280 x 800 page, scaled into the laptop's screen.
const PORTAL = { width: 1280, height: 800, screenMm: 164 }
const portalScale = (PORTAL.screenMm * 96) / 25.4 / PORTAL.width
// App screenshots are 1236 x 2196 px (412 x 732 CSS px at 3x).
const APP_W = 1236
const asset = (n) => readFileSync(join(root, 'assets', n), 'utf8')

const sized = (svg) => svg.replace(/width="[\d.]+"/, 'width="100%"').replace(/height="[\d.]+"/, 'height="100%"')
const logo = sized(asset('QAuto Logo.svg')).replaceAll('fill="black"', 'fill="currentColor"')
const wordmarkWhite = sized(asset('Q-Auto White.svg'))
const wordmarkInk = sized(asset('QAuto Word.svg'))

/** The diagonal outline pattern from the sign-in screen, in one colour. */
const pattern = (color) =>
  'data:image/svg+xml;base64,' +
  Buffer.from(
    asset('Login Background Pattern.svg')
      .replace('preserveAspectRatio="none"', 'preserveAspectRatio="xMidYMid meet"')
      .replace('width="100%" height="100%"', 'width="1191" height="800"')
      .replace('fill="#FFFFFF"', `fill="${color}"`),
  ).toString('base64')

const icon = (name, stroke = 1.6) =>
  renderToStaticMarkup(React.createElement(Lucide[name], { size: '100%', strokeWidth: stroke }))

const qr = (text) =>
  QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 0, color: { dark: '#0e0e0eff', light: '#00000000' } })

// ── Building blocks ─────────────────────────────────────────────────────────
/**
 * A phone in a frame; its size follows `width` (mm). `scroll` (screenshot px)
 * scrolls the screen, so a close-up can start further down the page.
 */
const phone = (src, width, { dark = false, style = '', scroll = 0 } = {}) => {
  const shift = scroll ? ` style="margin-top:-${((scroll / APP_W) * 100).toFixed(3)}%"` : ''
  return `<div class="phone${dark ? ' on-dark' : ''}" style="font-size:${width}mm;${style}"><div class="scr"><img src="${src}"${shift}></div></div>`
}

/**
 * The top of a phone rising out of a tile: `height` mm of it shows. Centred
 * with auto margins, not left:50% + translate: an untransformed box reaching
 * past the page edge makes Chrome shrink every page of the PDF to fit.
 */
const peek = (src, width, height, { top = 6, scroll = 0 } = {}) =>
  `<div class="peek" style="height:${height}mm">${phone(src, width, { scroll, style: `position:absolute;left:0;right:0;margin:0 auto;top:${top}mm` })}</div>`

const section = (no, title) => `<div class="sec"><span class="no">${no}</span><span class="rule"></span><span>${title}</span></div>`

const footer = (n, dark = false) =>
  `<div class="footer${dark ? ' on-dark' : ''}"><span class="mark">${logo}</span><span>Q Auto DAM</span><span class="num">${String(n).padStart(2, '0')} / 08</span></div>`

const feature = (ic, title, text) => `
  <div class="feature"><div class="ficon">${icon(ic)}</div><div><h3>${title}</h3><p>${text}</p></div></div>`

/** One QR label as the portal prints it: code, name, asset ID. */
async function label(itemId, assetId, name) {
  const code = await qr(JSON.stringify({ itemId, assetId, name }))
  return `<div class="label"><div class="lqr">${code}</div><b>${name}</b><span>${assetId}</span></div>`
}

// ── Pages ───────────────────────────────────────────────────────────────────
async function pages(coverBg) {
  const labels = [
    await label('item-029', 'QA-2025-0029', 'Floor jack 29'),
    await label('item-008', 'QA-2025-0008', 'Air compressor 8'),
    await label('item-021', 'QA-2025-0021', 'Cordless drill 21'),
  ].join('')
  const playQr = await qr(PLAY_URL)
  const webQr = await qr(WEB_URL)

  const cover = `
  <section class="page dark"><div class="sheet">
    <img class="bg" src="${coverBg}">
    <div class="trim">
      <div class="cover-top">
        <div class="wm">${wordmarkWhite}</div>
        <div class="tag">Digital asset management</div>
      </div>
      <div class="cover-copy">
        <div class="kicker"><span class="mark">${logo}</span>Q Auto DAM</div>
        <h1 class="display">Every asset,<br>accounted for.</h1>
        <p class="lead">Scan a label, hand an asset over with a signature, and always know where everything is.</p>
      </div>
      <div class="cover-row">
        <span>Scan</span><span class="dot"></span><span>Hand over</span><span class="dot"></span><span>Track</span>
        <span class="right">For Android and the web</span>
      </div>
    </div>
  </div></section>`

  const why = `
  <section class="page paper"><div class="sheet">
    <div class="band"><img src="${photo('hand-over@2x.jpg')}"><div class="band-cap">Every hand-over is signed on the phone and saved with the asset.</div></div>
    <div class="trim">
      ${section('01', 'Why Q Auto DAM')}
      <h1>Equipment moves all day.<br>The record keeps up.</h1>
      <p class="lead wide">Vehicles, tools and devices pass between people in the workshop, the fleet and the offices many times a day. On paper, items go missing, returns are forgotten and renewals slip by. Q Auto DAM gives every asset one record and a QR label, so a scan shows what it is, where it is and who has it.</p>
      <div class="statements">
        <div><h2>Where it is.</h2><p>Every asset has a department, a location and a status, and turns up in seconds in a search.</p></div>
        <div><h2>Who has it.</h2><p>Each check-out records the person, the due date and their signature.</p></div>
        <div><h2>What needs attention.</h2><p>Overdue returns, open issues and coming renewals are listed every day.</p></div>
      </div>
      ${footer(2)}
    </div>
  </div></section>`

  const sigCrop = `<div class="sigcard"><div class="sigcrop"><img src="${app('05-hand-over')}"></div></div>`
  const steps = [
    ['01', 'Label', 'Administrators print QR labels from the portal, three to a strip, on the label stock already in use. One goes on each asset.', `<div class="strip">${labels}</div>`],
    // Close-ups at 76 mm: the asset's name, place and holder; the first alerts.
    ['02', 'Scan', 'Point the Operator app at the label and the asset opens: its photo, status, location and who has it.', peek(app('03-item-detail'), 76, 48, { top: 5, scroll: 846 })],
    ['03', 'Hand over', 'Pick the colleague, set a due date and let them sign on the phone. The signature is saved with the record.', sigCrop],
    ['04', 'Return and track', 'Check the asset back in with one tap. Overdue returns, open issues and coming renewals show up in Alerts.', peek(app('06-alerts'), 76, 48, { top: 5, scroll: 285 })],
  ]
    .map(
      ([n, t, p, visual]) => `
      <div class="trow">
        <div class="tnum"><span>${n}</span></div>
        <div class="ttext"><h3>${t}</h3><p>${p}</p></div>
        <div class="tvis">${visual}</div>
      </div>`,
    )
    .join('')

  const how = `
  <section class="page white"><div class="sheet"><div class="trim">
    ${section('02', 'How it works')}
    <h1>From label to return,<br>in four steps.</h1>
    <div class="timeline">${steps}</div>
    ${footer(3)}
  </div></div></section>`

  const assets = [
    ['pickup-truck-1.jpg', 'Pickup truck 23', 'Vehicles · Fleet'],
    ['diagnostic-scanner-1.jpg', 'Diagnostic scanner 9', 'Electronics · Workshop'],
    ['hydraulic-lift-1.jpg', 'Hydraulic lift 12', 'Equipment · Workshop'],
    ['laptop-1.jpg', 'Laptop 14', 'Electronics · Finance'],
  ]
    .map(([f, n, m]) => `<div class="asset"><img src="${assetPhoto(f.replace('.jpg', '@2x.jpg'))}"><b>${n}</b><span>${m}</span></div>`)
    .join('')

  const operator = `
  <section class="page dark"><div class="sheet"><div class="trim">
    ${section('03', 'The Operator app')}
    <h1>The asset register,<br>in your pocket.</h1>
    <p class="lead">Where the daily work happens: scanning labels, handing assets over, taking them back and reporting problems.</p>
    <div class="features two">
      ${feature('ScanLine', 'Scan to open', 'Point the camera at a QR label and the asset opens straight away.')}
      ${feature('Search', 'Find anything', 'Search by name, asset ID or description, and filter by status, department or location.')}
      ${feature('ArrowLeftRight', 'Check out and in', 'Hand assets over with a due date and a signature, and take them back with one tap.')}
      ${feature('TriangleAlert', 'Report issues', 'Flag a problem with a priority and follow it until it is resolved.')}
      ${feature('ClipboardCheck', 'Stocktakes', 'Count a location by scanning each label; the app shows what was found and what is missing.')}
      ${feature('Bell', 'Alerts', 'Overdue returns, items due today, open issues and renewals in one list.')}
      ${feature('Camera', 'Photos, notes and history', 'Add photos and comments, and see every change made to an asset.')}
      ${feature('SquarePlus', 'Add new assets', 'Register an asset on the spot; an administrator then approves it.')}
    </div>
    <div class="assets-row">${assets}</div>
    ${footer(4, true)}
  </div></div></section>`

  const showcase = `
  <section class="page dark"><div class="sheet">
    <img class="pattern" src="${pattern('#1d1d1d')}">
    <div class="trim">
      ${section('03', 'The Operator app')}
      <h1>Clear screens.<br>Quick hand-overs.</h1>
      <p class="lead">Each screen does one job, in plain words, so a hand-over takes a few taps.</p>
      <div class="duo">
        <figure>${phone(app('02-items'), 80, { dark: true })}
          <figcaption><b>Every asset, one search</b>Filter by status, department or location and open any item in a tap.</figcaption></figure>
        <figure>${phone(app('05-hand-over'), 80, { dark: true })}
          <figcaption><b>Signed on screen</b>The receiver signs on the phone and the signature stays with the record.</figcaption></figure>
      </div>
      <div class="available">
        <div class="chip"><span class="ci">${icon('Smartphone')}</span>Android · Google Play</div>
        <div class="chip"><span class="ci">${icon('Globe')}</span>Web · qauto-dam.web.app</div>
        <div class="chip quiet">One account, the same data on both</div>
      </div>
      ${footer(5, true)}
    </div>
  </div></section>`

  const admin = `
  <section class="page paper"><div class="sheet"><div class="trim">
    ${section('04', 'The Admin portal')}
    <h1>Run the whole inventory<br>from your desk.</h1>
    <p class="lead wide">Administrators manage people, assets, labels and reports in a web portal. What the Operator app records shows up here as it happens.</p>
    <div class="laptop">
      <div class="lid"><span class="cam"></span>
        <div class="pscr"><iframe src="${portal('portal-dashboard')}" scrolling="no" tabindex="-1" title="Admin portal"></iframe></div></div>
      <div class="base"></div>
    </div>
    <div class="features three">
      ${feature('Users', 'Users and roles', 'Create accounts, choose each person’s role and switch access off when someone leaves.')}
      ${feature('CheckCheck', 'Approvals', 'New assets wait for an administrator to approve or reject them.')}
      ${feature('QrCode', 'QR labels', 'Print labels for one asset or hundreds, as a sharp PDF.')}
      ${feature('FileSpreadsheet', 'Excel import', 'Bring in an existing register, with a preview before anything is saved.')}
      ${feature('FileText', 'Reports', 'Quarterly, department and full-register reports as PDF or CSV.')}
      ${feature('ChartColumn', 'Analytics', 'Value in QAR, activity over time and the most active staff.')}
    </div>
    ${footer(6)}
  </div></div></section>`

  const log = [
    ['ArrowLeftRight', 'Checked out to Joseph Effiong', 'Pickup truck 23 · Signed', 'Today, 09:12'],
    ['CheckCheck', 'Approved by Aisha', 'Hydraulic lift 4 · Workshop', 'Today, 08:40'],
    ['TriangleAlert', 'Issue reported: brake warning light', 'Pickup truck 11 · High priority', 'Yesterday, 16:40'],
    ['Wallet', 'Finance edit: purchase price', 'Laptop 14 · Signed by Noor Ibrahim', 'Yesterday, 15:05'],
    ['Undo2', 'Checked in from Sara Ali', 'Diagnostic scanner 9 · Maryam Hassan', 'Monday, 17:30'],
    ['SquarePlus', 'Asset added', 'Engine hoist 37 · Maryam Hassan', 'Monday, 11:02'],
  ]
    .map(
      ([ic, what, sub, when]) =>
        `<li><span class="li">${icon(ic)}</span><div><b>${what}</b><span>${sub}</span><time>${when}</time></div></li>`,
    )
    .join('')

  const control = `
  <section class="page white"><div class="sheet"><div class="trim">
    ${section('05', 'Control and security')}
    <h1>Every change has<br>a name and a time.</h1>
    <div class="control">
      <div class="points">
        ${feature('Wallet', 'Finance portal', 'The finance team keeps purchase prices, current values and SAP codes up to date. Every finance edit needs a signature.')}
        ${feature('ShieldCheck', 'Roles decide access', 'Each person sees and changes only what their role allows. Administrators define the roles.')}
        ${feature('History', 'A complete history', 'Additions, edits, status changes, check-outs, check-ins and approvals are recorded with who and when.')}
        ${feature('Signature', 'Signatures that stay', 'Hand-over and finance signatures are stored with the record and cannot be replaced afterwards.')}
      </div>
      <div class="activity">
        <div class="ah"><b>Activity</b><span>Every action, as it happened</span></div>
        <ul>${log}</ul>
        <div class="act-sig">
          <div class="sigcrop"><img src="${app('05-hand-over')}"></div>
          <div class="sigcap">Signature stored with the check-out of Pickup truck 23</div>
        </div>
      </div>
    </div>
    <div class="facts">
      <div><span class="fi">${icon('Lock')}</span><div><b>No public sign-up</b><span>Only administrators create accounts.</span></div></div>
      <div><span class="fi">${icon('Cloud')}</span><div><b>Held on Google Cloud</b><span>Data is encrypted in transit.</span></div></div>
      <div><span class="fi">${icon('UserX')}</span><div><b>Access off in one step</b><span>A disabled account can no longer sign in.</span></div></div>
    </div>
    ${footer(7)}
  </div></div></section>`

  const back = `
  <section class="page dark"><div class="sheet">
    <img class="pattern back" src="${pattern('#1d1d1d')}">
    <div class="trim">
      ${section('06', 'Get started')}
      <h1>Up and running<br>in three steps.</h1>
      <ol class="start">
        <li><span class="big">1</span><div><h3>Get your account</h3><p>Ask your administrator. Accounts are created for Q-Auto staff only, and you receive your sign-in details from them.</p></div></li>
        <li><span class="big">2</span><div><h3>Install Q Auto DAM</h3><p>On Android, get it from Google Play. On any computer or phone, open qauto-dam.web.app in the browser.</p>
          <div class="qrs">
            <div class="qrcard"><div class="qq">${playQr}</div><b>Android</b><span>Google Play</span></div>
            <div class="qrcard"><div class="qq">${webQr}</div><b>Web</b><span>qauto-dam.web.app</span></div>
          </div></div></li>
        <li><span class="big">3</span><div><h3>Sign in and scan</h3><p>Scan the label on any asset to open it. From there, hand it over, check it in or report a problem.</p></div></li>
      </ol>
      ${phone(app('01-today'), 70, { dark: true, style: 'position:absolute;right:14mm;top:92mm' })}
      <div class="back-foot">
        <div class="wm">${wordmarkWhite}</div>
        <div class="contact">
          <div><span>Questions</span><b>support@q-auto.com</b></div>
          <div><span>Administrators</span><b>qauto-dam-admin.web.app</b></div>
        </div>
      </div>
    </div>
  </div></section>`

  return [cover, why, how, operator, showcase, admin, control, back].join('\n')
}

// ── Styles ──────────────────────────────────────────────────────────────────
function fontFaces() {
  const weights = { 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' }
  return Object.entries(weights)
    .map(
      ([w, n]) =>
        `@font-face { font-family: 'Manrope Brochure'; font-weight: ${w}; font-style: normal; font-display: block;
          src: url('${fileUrl(here, 'fonts', `Manrope-${n}.ttf`)}') format('truetype') }`,
    )
    .join(' ')
}

function css(mode) {
  const print = mode === 'print'
  const W = print ? 234 : 210
  const H = print ? 321 : 297
  const off = print ? 9 : -3
  return `
  @page { size: ${W}mm ${H}mm; margin: 0 }
  :root { --ink:#0e0e0e; --paper:#f2f1ed; --white:#ffffff; --muted:#62615d; --line:#dcdad4;
          --dark:#0e0e0e; --dmuted:#9b9a95; --dline:#2a2a2a; --card:#171717; }
  * { box-sizing: border-box }
  html, body { margin: 0; padding: 0; background: #888 }
  body { font-family: 'Manrope Brochure', 'Segoe UI', Arial, sans-serif; color: var(--ink);
         -webkit-print-color-adjust: exact; print-color-adjust: exact; font-kerning: normal }
  .page { position: relative; width: ${W}mm; height: ${H}mm; overflow: hidden; background: #fff; break-after: page }
  .page:last-child { break-after: auto }
  .sheet { position: absolute; left: ${off}mm; top: ${off}mm; width: 216mm; height: 303mm; overflow: hidden }
  .trim { position: absolute; left: 3mm; top: 3mm; width: 210mm; height: 297mm; padding: 18mm 16mm 0 }
  .paper .sheet { background: var(--paper) }
  .white .sheet { background: var(--white) }
  .dark .sheet { background: var(--dark); color: #fff }
  .crop { position: absolute; background: #000 }
  .mark { display: inline-block; width: 1em; height: 1em; color: currentColor; flex: none }
  .mark svg, .wm svg { display: block; width: 100%; height: 100% }

  /* Type */
  .sec { display: flex; align-items: center; gap: 3mm; font-size: 7.4pt; font-weight: 700; letter-spacing: .18em;
         text-transform: uppercase; color: var(--muted) }
  .sec .no { color: var(--ink); letter-spacing: .06em }
  .sec .rule { width: 9mm; height: .3mm; background: currentColor; opacity: .5 }
  .dark .sec { color: var(--dmuted) } .dark .sec .no { color: #fff }
  h1 { margin: 6mm 0 0; font-size: 36pt; font-weight: 800; letter-spacing: -0.04em; line-height: 1.02 }
  h2 { margin: 0; font-size: 15pt; font-weight: 800; letter-spacing: -0.02em; line-height: 1.15 }
  h3 { margin: 0; font-size: 10.6pt; font-weight: 800; letter-spacing: -0.01em; line-height: 1.25 }
  p { margin: 0; font-size: 9.3pt; line-height: 1.55; font-weight: 500; color: var(--muted) }
  .dark p { color: var(--dmuted) }
  .lead { margin-top: 6mm; font-size: 12pt; line-height: 1.5; max-width: 150mm }
  .lead.wide { max-width: 172mm }

  .footer { position: absolute; left: 16mm; right: 16mm; bottom: 11mm; display: flex; align-items: center; gap: 2mm;
            font-size: 7.2pt; font-weight: 700; color: var(--muted); letter-spacing: .02em; z-index: 3 }
  .footer .mark { font-size: 9pt; color: var(--ink) }
  .footer .num { margin-left: auto; font-variant-numeric: tabular-nums; letter-spacing: .08em }
  .footer.on-dark, .footer.on-dark .mark { color: var(--dmuted) }

  /* Devices */
  .phone { position: relative; width: 1em; padding: .022em; border-radius: .085em;
           background: linear-gradient(150deg, #3a3a3a 0%, #121212 22%, #0b0b0b 70%, #2a2a2a 100%);
           box-shadow: 0 .05em .12em rgba(0,0,0,.22), 0 .012em .035em rgba(0,0,0,.14) }
  .phone::before { content: ''; position: absolute; right: -.007em; top: .3em; width: .008em; height: .13em; border-radius: 0 .004em .004em 0; background: #1c1c1c }
  .phone::after { content: ''; position: absolute; left: -.007em; top: .24em; width: .008em; height: .2em; border-radius: .004em 0 0 .004em; background: #1c1c1c }
  .phone .scr { overflow: hidden; border-radius: .064em; aspect-ratio: 1236 / 2196 }
  .phone .scr img { display: block; width: 100% }
  .phone.on-dark { background: linear-gradient(150deg, #4a4a4a 0%, #222 22%, #1a1a1a 70%, #3a3a3a 100%);
                   box-shadow: 0 0 0 .25mm #3a3a3a, 0 .06em .16em rgba(0,0,0,.7) }
  .peek { position: relative; overflow: hidden }
  .laptop { margin: 10mm auto 0; width: 170mm }
  .lid { position: relative; background: linear-gradient(180deg, #1c1c1c, #0b0b0b); border-radius: 3.6mm 3.6mm .8mm .8mm;
         padding: 3mm 3mm 3.4mm; box-shadow: 0 0 0 .3mm #2c2c2c, 0 2.4mm 7mm rgba(0,0,0,.18) }
  .lid .cam { position: absolute; left: 50%; top: 1.1mm; width: 1mm; height: 1mm; margin-left: -.5mm; border-radius: 50%; background: #333 }
  .pscr { position: relative; width: 100%; aspect-ratio: ${PORTAL.width} / ${PORTAL.height}; overflow: hidden; border-radius: .6mm; background: #f9fafb }
  .pscr iframe { position: absolute; left: 0; top: 0; width: ${PORTAL.width}px; height: ${PORTAL.height}px; border: 0;
                 transform: scale(${portalScale.toFixed(6)}); transform-origin: 0 0 }
  .base { position: relative; height: 4.4mm; margin: 0 -10mm; border-radius: 0 0 5.5mm 5.5mm / 0 0 3.8mm 3.8mm;
          background: linear-gradient(180deg, #ecebe7 0%, #d6d5d0 50%, #b4b3ae 100%); box-shadow: 0 2.6mm 4.5mm rgba(0,0,0,.16) }
  .base::before { content: ''; position: absolute; left: 50%; top: 0; width: 28mm; height: 1.6mm; transform: translateX(-50%);
                  background: linear-gradient(180deg, #bdbcb7, #cfcec9); border-radius: 0 0 2.2mm 2.2mm }

  /* Features: outlined icon, rule above */
  .features { display: grid; column-gap: 10mm; row-gap: 0; margin-top: 10mm }
  .features.two { grid-template-columns: 1fr 1fr }
  .features.two .feature { padding: 5.4mm 0 5.8mm }
  .features.three { grid-template-columns: repeat(3, 1fr); column-gap: 8mm; margin-top: 11mm }
  .feature { display: flex; gap: 3.6mm; align-items: flex-start; padding: 4.6mm 0 5mm; border-top: .25mm solid var(--line) }
  .dark .feature { border-top-color: var(--dline) }
  .ficon { flex: none; width: 6.4mm; height: 6.4mm; margin-top: .2mm; color: var(--ink) }
  .dark .ficon { color: #fff }
  .feature h3 { margin-bottom: 1.2mm }
  .features.three .feature { flex-direction: column; gap: 3mm }

  /* 1 · Cover */
  .bg { position: absolute; left: 0; top: 0; width: 216mm; height: 303mm; display: block }
  .cover-top { position: relative; display: flex; justify-content: space-between; align-items: flex-start }
  .cover-top .wm { width: 30mm; height: 13.3mm; color: #fff }
  .cover-top .tag { font-size: 7.4pt; font-weight: 700; letter-spacing: .18em; text-transform: uppercase; color: rgba(255,255,255,.82); margin-top: 2mm }
  .cover-copy { position: absolute; left: 16mm; right: 16mm; bottom: 34mm }
  .kicker { display: flex; align-items: center; gap: 2.4mm; font-size: 11pt; font-weight: 800; letter-spacing: -0.01em }
  .kicker .mark { font-size: 6.5mm }
  .display { margin-top: 5mm; font-size: 54pt; line-height: .98; letter-spacing: -0.045em }
  .cover-copy .lead { color: #c9c9c6; margin-top: 6mm; max-width: 120mm }
  .cover-row { position: absolute; left: 16mm; right: 16mm; bottom: 14mm; display: flex; align-items: center; gap: 3mm;
               padding-top: 4.6mm; border-top: .25mm solid rgba(255,255,255,.22); font-size: 8.6pt; font-weight: 700 }
  .cover-row .dot { width: 1mm; height: 1mm; border-radius: 50%; background: #777 }
  .cover-row .right { margin-left: auto; color: #b5b5b2; font-weight: 600 }

  /* 2 · Why */
  .band { position: absolute; left: 0; right: 0; top: 98mm; height: 120mm; overflow: hidden }
  .band img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 45%; display: block }
  .band-cap { position: absolute; left: 19mm; bottom: 6mm; padding: 2.4mm 3.6mm; border-radius: 2mm; background: #0e0e0e;
              color: #fff; font-size: 8.2pt; font-weight: 700 }
  .statements { position: absolute; left: 16mm; right: 16mm; top: 232mm; display: grid; grid-template-columns: repeat(3, 1fr) }
  .statements > div { padding: 0 6mm; border-left: .25mm solid var(--line) }
  .statements > div:first-child { padding-left: 0; border-left: 0 }
  .statements h2 { margin-bottom: 2.4mm }

  /* 3 · How */
  .timeline { margin-top: 10mm }
  .trow { position: relative; display: grid; grid-template-columns: 15mm 1fr 92mm; column-gap: 6mm; height: 54mm }
  .tnum { position: relative }
  .tnum span { display: block; font-size: 20pt; font-weight: 800; letter-spacing: -0.03em; line-height: 1 }
  .trow:not(:last-child) .tnum::after { content: ''; position: absolute; left: 3.4mm; top: 11mm; bottom: 3mm; width: .3mm; background: var(--line) }
  .ttext { padding-top: .6mm; padding-right: 2mm }
  .ttext h3 { font-size: 13pt; margin-bottom: 2mm }
  .tvis { height: 48mm; border-radius: 3mm; background: var(--paper); overflow: hidden; position: relative;
          display: flex; align-items: center; justify-content: center }
  .tvis .peek { width: 100%; align-self: flex-start }
  .strip { display: flex; background: #fff; border-radius: 1.2mm; transform: rotate(-4deg);
           box-shadow: 0 1.2mm 3.5mm rgba(0,0,0,.16), 0 .2mm .6mm rgba(0,0,0,.12) }
  .label { width: 25mm; padding: 2.4mm 1.8mm 2mm; display: flex; flex-direction: column; align-items: center;
           border-left: .2mm dashed #cfcfcb; text-align: center }
  .label:first-child { border-left: 0 }
  .lqr { width: 17mm; height: 17mm }
  .lqr svg, .qq svg { width: 100%; height: 100%; display: block }
  .label b { margin-top: 1.5mm; font-size: 5.2pt; font-weight: 800; line-height: 1.2; white-space: nowrap }
  .label span { font-size: 4.4pt; font-weight: 600; color: var(--muted); letter-spacing: .02em }
  .sigcard { width: 76mm; background: #fff; border-radius: 3mm; padding: 3mm; box-shadow: 0 1mm 3mm rgba(0,0,0,.1), 0 0 0 .25mm var(--line) }
  .sigcrop { position: relative; overflow: hidden; aspect-ratio: 1016 / 450 }
  /* The signature area of 05-hand-over.png: x 110-1126, y 1310-1760 of 1236 px wide */
  .sigcrop img { position: absolute; width: 121.65%; left: -10.83%; top: 0; margin-top: -128.94% }

  /* 4 · Operator */
  .assets-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4mm; margin-top: 9mm }
  .asset { background: var(--card); border-radius: 3mm; padding: 2mm 2mm 3mm; box-shadow: 0 0 0 .25mm var(--dline) }
  .asset img { display: block; width: 100%; height: 38mm; object-fit: cover; border-radius: 2mm; margin-bottom: 2.6mm }
  .asset b { display: block; font-size: 8.4pt; font-weight: 800; padding: 0 1mm }
  .asset span { display: block; font-size: 7.2pt; font-weight: 600; color: var(--dmuted); padding: 0 1mm; margin-top: .4mm }

  /* 5 · Showcase */
  .pattern { position: absolute; width: 300mm; height: 201.5mm; right: -92mm; top: 64mm }
  .pattern.back { right: -70mm; top: auto; bottom: -26mm; width: 330mm; height: 221.6mm }
  .duo { display: flex; justify-content: space-between; margin-top: 12mm; position: relative }
  .duo figure { margin: 0; width: 80mm }
  .duo figcaption { margin-top: 7mm; padding-top: 4.4mm; border-top: .25mm solid #333; font-size: 8.6pt; line-height: 1.5;
                    color: var(--dmuted); font-weight: 500 }
  .duo figcaption b { display: block; color: #fff; font-size: 10.4pt; font-weight: 800; margin-bottom: 1mm }
  .available { position: absolute; left: 16mm; right: 16mm; bottom: 24mm; display: flex; gap: 3mm }
  .chip { display: flex; align-items: center; gap: 2mm; padding: 2.4mm 4mm; border-radius: 10mm; background: var(--card);
          box-shadow: 0 0 0 .25mm var(--dline); font-size: 8.2pt; font-weight: 700 }
  .chip .ci { width: 4mm; height: 4mm }
  .chip.quiet { background: transparent; box-shadow: none; color: var(--dmuted); font-weight: 600 }

  /* 7 · Control */
  .control { display: grid; grid-template-columns: 1fr 84mm; gap: 10mm; margin-top: 10mm }
  .points .feature { padding: 5.6mm 0 6.2mm }
  .points .feature:first-child { border-top: 0; padding-top: 0 }
  .activity { background: var(--ink); color: #fff; border-radius: 4mm; padding: 6mm 6mm 5mm }
  .ah b { display: block; font-size: 11pt; font-weight: 800 }
  .ah span { font-size: 8pt; color: var(--dmuted); font-weight: 600 }
  .activity ul { list-style: none; margin: 5mm 0 0; padding: 0 }
  .activity li { position: relative; display: grid; grid-template-columns: 7.4mm 1fr; column-gap: 3.2mm; padding: 0 0 5.8mm }
  .activity li::before { content: ''; position: absolute; left: 3.7mm; top: 7.4mm; bottom: 0; width: .25mm; background: var(--dline) }
  .activity li:last-child::before { display: none }
  .activity .li { width: 7.4mm; height: 7.4mm; border-radius: 50%; background: #262626; color: #fff; padding: 1.8mm }
  .activity b { display: block; font-size: 8.6pt; font-weight: 700; line-height: 1.3; margin-top: .2mm }
  .activity li span { display: block; font-size: 7.6pt; color: var(--dmuted); font-weight: 500 }
  .activity time { display: block; font-size: 6.8pt; color: #7a7a7a; font-weight: 600; margin-top: .4mm }
  .act-sig { margin-top: 2mm; background: #fff; border-radius: 2.6mm; padding: 3mm 3mm 2.6mm }
  .sigcap { margin-top: 1.6mm; padding-top: 2mm; border-top: .25mm solid var(--line); font-size: 7.2pt; font-weight: 600; color: var(--muted) }

  .facts { position: absolute; left: 16mm; right: 16mm; bottom: 24mm; display: grid; grid-template-columns: repeat(3, 1fr);
           gap: 6mm; padding-top: 6mm; border-top: .25mm solid var(--line) }
  .facts > div { display: flex; gap: 3mm; align-items: flex-start }
  .facts .fi { flex: none; width: 8mm; height: 8mm; border-radius: 50%; background: var(--paper); padding: 1.9mm; color: var(--ink) }
  .facts b { display: block; font-size: 9.4pt; font-weight: 800; margin-bottom: .6mm }
  .facts span { font-size: 8.2pt; color: var(--muted); font-weight: 500; line-height: 1.4 }

  /* 8 · Back */
  .start { list-style: none; margin: 13mm 0 0; padding: 0; display: flex; flex-direction: column; gap: 10mm; width: 104mm; position: relative; z-index: 2 }
  .start li { display: grid; grid-template-columns: 13mm 1fr; align-items: start }
  .start .big { font-size: 26pt; font-weight: 800; letter-spacing: -0.04em; line-height: .9 }
  .start h3 { font-size: 12.6pt; margin-bottom: 1.6mm }
  .start p { font-size: 9.6pt }
  .qrs { display: flex; gap: 4mm; margin-top: 5mm }
  .qrcard { display: flex; flex-direction: column; width: 42mm; background: #fff; color: var(--ink); border-radius: 3mm; padding: 4.2mm }
  .qq { width: 28mm; height: 28mm; margin-bottom: 3.4mm }
  .qrcard b { display: block; font-size: 10.6pt; font-weight: 800 }
  .qrcard span { font-size: 8pt; color: var(--muted); font-weight: 600 }
  .back-foot { position: absolute; left: 16mm; right: 16mm; bottom: 16mm; display: flex; align-items: flex-end;
               padding-top: 6mm; border-top: .25mm solid #2e2e2e }
  .back-foot .wm { width: 34mm; height: 15.1mm; color: #fff }
  .contact { margin-left: auto; display: flex; gap: 10mm }
  .contact span { display: block; font-size: 7pt; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: var(--dmuted); margin-bottom: 1.2mm }
  .contact b { font-size: 9.6pt; font-weight: 700 }
  `
}

/** Crop marks at the four trim corners, in the 9 mm outside the bleed. */
function cropMarks() {
  const t = 12
  const W = 234
  const H = 321
  const len = 6
  const gap = 3.5
  const lw = 0.2
  const marks = []
  for (const x of [t, W - t]) {
    for (const y of [t, H - t]) {
      const hx = x === t ? x - gap - len : x + gap
      const vy = y === t ? y - gap - len : y + gap
      marks.push(`<div class="crop" style="left:${hx}mm;top:${y - lw / 2}mm;width:${len}mm;height:${lw}mm"></div>`)
      marks.push(`<div class="crop" style="left:${x - lw / 2}mm;top:${vy}mm;width:${lw}mm;height:${len}mm"></div>`)
    }
  }
  return marks.join('')
}

async function html(mode, coverBg) {
  let body = await pages(coverBg)
  if (mode === 'print') body = body.replaceAll('<div class="sheet">', `${cropMarks()}<div class="sheet">`)
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
  <title>Q Auto DAM brochure</title>
  <style>${fontFaces()}${css(mode)}</style></head><body>${body}</body></html>`
}

// ── Render ──────────────────────────────────────────────────────────────────
const work = join(tmpdir(), 'qauto-dam-brochure-v2')
mkdirSync(work, { recursive: true })
mkdirSync(join(OUT, 'pages'), { recursive: true })

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })

// The cover background (photo, fades and black) as one 300 ppi picture for
// the 216 x 303 mm bleed box, so the PDF has no see-through layer there.
// photos/cover-scan@2x.jpg is cover-scan.jpg enlarged 2x by upscale.py.
{
  const file = join(work, 'cover.html')
  writeFileSync(
    file,
    `<!doctype html><html><body style="margin:0;background:#0e0e0e">
      <div id="c" style="position:relative;width:216mm;height:303mm;overflow:hidden;background:#0e0e0e">
        <img src="${photo('cover-scan@2x.jpg')}" style="display:block;width:100%;height:100%;object-fit:cover;object-position:50% 58%">
        <div style="position:absolute;inset:0;background:linear-gradient(180deg, rgba(14,14,14,.62) 0%, rgba(14,14,14,0) 17%, rgba(14,14,14,0) 52%, rgba(14,14,14,.72) 68%, #0e0e0e 84%)"></div>
      </div></body></html>`,
  )
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 300 / 96 })
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
  await page.evaluate(() => document.images[0].decode())
  await page.locator('#c').screenshot({ path: join(work, 'cover.jpg'), type: 'jpeg', quality: 92 })
  await page.close()
}
const coverBg = fileUrl(work, 'cover.jpg')

async function open(mode, scale = 1) {
  const file = join(work, `brochure-${mode}.html`)
  writeFileSync(file, await html(mode, coverBg))
  const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width: 900, height: 1200 } })
  await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))))
  const missing = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src.slice(0, 120)))
  if (missing.length) throw new Error('Pictures not found:\n' + missing.join('\n'))
  const fonts = await page.evaluate(() =>
    [500, 600, 700, 800].every((w) => document.fonts.check(`${w} 12pt 'Manrope Brochure'`)),
  )
  if (!fonts) throw new Error('Manrope did not load from fonts/')
  // The portal snapshot (an iframe) must have its static Montserrat loaded.
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue
    const loaded = await frame.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].filter((f) => f.status === 'loaded').length
    })
    if (!loaded) throw new Error('The portal snapshot has no fonts loaded: ' + frame.url())
  }
  return page
}

// Previews at 300 ppi (A4 = 2480 x 3508 px).
const screen = await open('screen', 300 / 96)
writeFileSync(join(OUT, 'Q-Auto-DAM-brochure-v2.pdf'), await screen.pdf({ preferCSSPageSize: true, printBackground: true }))
const sections = await screen.$$('section.page')
for (const [i, s] of sections.entries()) {
  // Chrome paints the portal iframe only once it is on screen.
  await s.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await screen.waitForTimeout(600)
  const b = await s.boundingBox()
  await screen.screenshot({
    path: join(OUT, 'pages', `page-${i + 1}.png`),
    clip: { x: b.x + 0.5, y: b.y + 0.5, width: b.width - 1, height: b.height - 1 },
  })
}
await screen.close()

const printPage = await open('print')
const printPdf = join(OUT, 'Q-Auto-DAM-brochure-v2-print.pdf')
writeFileSync(printPdf, await printPage.pdf({ preferCSSPageSize: true, printBackground: true }))
await printPage.close()
await browser.close()

execFileSync('python', [
  '-I',
  '-c',
  `
import sys
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject
mm = 72 / 25.4
path = sys.argv[1]
reader = PdfReader(path)
writer = PdfWriter()
for page in reader.pages:
    w = float(page.mediabox.width); h = float(page.mediabox.height)
    page.trimbox = RectangleObject([12 * mm, 12 * mm, w - 12 * mm, h - 12 * mm])
    page.bleedbox = RectangleObject([9 * mm, 9 * mm, w - 9 * mm, h - 9 * mm])
    writer.add_page(page)
writer.add_metadata({'/Title': 'Q Auto DAM brochure, version 2 (print)'})
with open(path, 'wb') as f:
    writer.write(f)
`,
  printPdf,
])

console.log('brochure v2 written to', OUT)
