// Builds the Q Auto DAM brochure: an 8-page A4 booklet, with Chrome via the
// Playwright installed in admin-portal/.
//
//   node marketing/brochure/make-brochure.mjs [output folder]
//
// Writes, into "~/Downloads/Q Auto DAM brochure" unless a folder is given:
//   Q-Auto-DAM-brochure.pdf        A4 pages, for email and screens
//   Q-Auto-DAM-brochure-print.pdf  A4 + 3 mm bleed and crop marks, for a print shop
//   pages/page-1.png … page-8.png  previews
//
// Pictures it uses: the Operator app captures in apps/operator/play/graphics/raw
// (capture-screens.cjs), the Admin portal captures in shots/ (capture-portal.cjs)
// and the generated photos in photos/. All of them show demo data only.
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

const OUT = process.argv[2] ?? join(homedir(), 'Downloads', 'Q Auto DAM brochure')
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.qauto.dam.operator'
const WEB_URL = 'https://qauto-dam.web.app'

// ── Pictures ────────────────────────────────────────────────────────────────
const fileUrl = (...p) => pathToFileURL(join(...p)).href
const app = (n) => fileUrl(root, 'apps', 'operator', 'play', 'graphics', 'raw', `${n}.png`)
const portal = (n) => fileUrl(here, 'shots', `${n}.png`)
const photo = (n) => fileUrl(here, 'photos', n)
const demoPhoto = (n) => fileUrl(root, 'apps', 'operator', 'play', 'demo-photos', n)

const logo = readFileSync(join(root, 'assets', 'QAuto Logo.svg'), 'utf8')
  .replace(/width="\d+"/, 'width="100%"')
  .replace(/height="\d+"/, 'height="100%"')
  .replaceAll('fill="black"', 'fill="currentColor"')

const icon = (name, stroke = 1.7) =>
  renderToStaticMarkup(React.createElement(Lucide[name], { size: '100%', strokeWidth: stroke }))

const qr = (text) =>
  QRCode.toString(text, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 0,
    color: { dark: '#111111ff', light: '#00000000' },
  })

// ── Building blocks ─────────────────────────────────────────────────────────
/** A phone in a frame; its size follows `width` (mm). */
const phone = (src, width, { dark = false, style = '' } = {}) =>
  `<div class="phone${dark ? ' on-dark' : ''}" style="font-size:${width}mm;${style}"><img src="${src}"></div>`

/** The top of a phone rising out of a tile: `height` mm of it shows. */
const peek = (src, width, height, top = 7) =>
  `<div class="peek" style="height:${height}mm">${phone(src, width, { style: `position:absolute;left:50%;top:${top}mm;transform:translateX(-50%)` })}</div>`

const footer = (n, dark = false) =>
  `<div class="footer${dark ? ' on-dark' : ''}"><span class="mark">${logo}</span><span>Q Auto DAM</span><span class="num">${String(n).padStart(2, '0')}</span></div>`

const feature = (ic, title, text) => `
  <div class="feature">
    <div class="ficon">${icon(ic)}</div>
    <div><h3>${title}</h3><p>${text}</p></div>
  </div>`

/** One QR label as the portal prints it: code, name, asset ID. */
async function label(itemId, assetId, name) {
  const code = await qr(JSON.stringify({ itemId, assetId, name }))
  return `<div class="label"><div class="lqr">${code}</div><b>${name}</b><span>${assetId}</span></div>`
}

// ── Pages ───────────────────────────────────────────────────────────────────
async function pages() {
  const labels = [
    await label('item-029', 'QA-2025-0029', 'Floor jack 29'),
    await label('item-008', 'QA-2025-0008', 'Air compressor 8'),
    await label('item-021', 'QA-2025-0021', 'Cordless drill 21'),
  ].join('')
  const playQr = await qr(PLAY_URL)
  const webQr = await qr(WEB_URL)

  const cover = `
  <section class="page dark" data-n="1"><div class="sheet">
    <div class="cover-photo"><img src="${coverPhotoUrl}"></div>
    <div class="trim">
      <div class="brand on-dark"><span class="mark">${logo}</span>Q Auto DAM</div>
      ${phone(app('01-today'), 58, { dark: true, style: 'position:absolute;right:16mm;top:129mm' })}
      <div class="cover-copy">
        <div class="eyebrow">Digital asset management for Q-Auto</div>
        <h1>Every asset,<br>accounted for.</h1>
        <p class="lead">Scan a label, hand an asset over with a signature, and always know where everything is.</p>
      </div>
      <div class="cover-row">
        <div><span class="ci">${icon('ScanLine')}</span>Scan</div>
        <div><span class="ci">${icon('Signature')}</span>Hand over</div>
        <div><span class="ci">${icon('Bell')}</span>Track</div>
        <div class="right">Android and web</div>
      </div>
    </div>
  </div></section>`

  const why = `
  <section class="page paper" data-n="2"><div class="sheet"><div class="trim">
    <div class="eyebrow">Why Q Auto DAM</div>
    <h1>Equipment moves every day.<br>The record keeps up.</h1>
    <div class="two-col">
      <p>Vehicles, tools and devices change hands across the workshop, the fleet and the offices many times a day. When the record lives on paper or in someone's memory, items go missing, returns are forgotten and renewals slip by.</p>
      <p>Q Auto DAM gives every asset one record and a QR label. A scan opens it on a phone, every hand-over is signed and saved, and the people responsible see what needs attention before it becomes a problem.</p>
    </div>
    <div class="wide-photo"><img src="${photo('workshop.jpg')}"></div>
    <div class="pillars">
      <div><div class="pi">${icon('MapPin')}</div><h3>Where it is</h3><p>Every asset has a department, a location and a status, and turns up in seconds in a search.</p></div>
      <div><div class="pi">${icon('UserCheck')}</div><h3>Who has it</h3><p>Each check-out records the person, the due date and their signature.</p></div>
      <div><div class="pi">${icon('Bell')}</div><h3>What needs attention</h3><p>Overdue returns, open issues and coming renewals are listed every day.</p></div>
    </div>
    ${footer(2)}
  </div></div></section>`

  const how = `
  <section class="page white" data-n="3"><div class="sheet"><div class="trim">
    <div class="eyebrow">How it works</div>
    <h1>From label to return,<br>in four steps.</h1>
    <div class="steps">
      <div class="step">
        <div class="tile labels-tile"><div class="strip">${labels}</div></div>
        <div class="sn">01</div><h3>Label</h3>
        <p>Administrators print QR labels from the portal, three to a strip, on the label stock already in use. One goes on each asset.</p>
      </div>
      <div class="step">
        <div class="tile">${peek(app('03-item-detail'), 52, 64)}</div>
        <div class="sn">02</div><h3>Scan</h3>
        <p>Point the Operator app at the label and the asset opens: its photo, status, location and who has it.</p>
      </div>
      <div class="step">
        <div class="tile">${peek(app('04-check-out'), 52, 64)}</div>
        <div class="sn">03</div><h3>Hand over</h3>
        <p>Pick the colleague, set a due date and let them sign on the phone. The signature is saved with the record.</p>
      </div>
      <div class="step">
        <div class="tile">${peek(app('06-alerts'), 52, 64)}</div>
        <div class="sn">04</div><h3>Return and track</h3>
        <p>Check the asset back in with one tap. Overdue returns, open issues and coming renewals show up in Alerts.</p>
      </div>
    </div>
    ${footer(3)}
  </div></div></section>`

  const operator = `
  <section class="page paper" data-n="4"><div class="sheet"><div class="trim">
    <div class="eyebrow">The Operator app</div>
    <h1>The asset register,<br>in your pocket.</h1>
    <p class="lead narrow">The Operator app is where the daily work happens: scanning labels, handing assets over, taking them back and reporting problems.</p>
    <div class="features two">
      ${feature('ScanLine', 'Scan to open', 'Point the camera at a QR label and the asset opens straight away.')}
      ${feature('Search', 'Find anything', 'Search by name, asset ID or description, and filter by status, department or location.')}
      ${feature('ArrowLeftRight', 'Check out and in', 'Hand assets to colleagues with a due date and a signature, and take them back with one tap.')}
      ${feature('TriangleAlert', 'Report issues', 'Flag a problem with a priority and follow it until it is resolved.')}
      ${feature('ClipboardCheck', 'Stocktakes', 'Count a location by scanning each label; the app shows what was found and what is missing.')}
      ${feature('Bell', 'Alerts', 'Overdue returns, items due today, open issues and renewals in one list.')}
      ${feature('Camera', 'Photos, notes and history', 'Add photos and comments, and see every change made to an asset.')}
      ${feature('SquarePlus', 'Add new assets', 'Register an asset on the spot; an administrator then approves it.')}
    </div>
    <div class="assets-row">
      ${[
        ['pickup-truck-1.jpg', 'Pickup truck 23', 'Vehicles · Fleet'],
        ['diagnostic-scanner-1.jpg', 'Diagnostic scanner 9', 'Electronics · Workshop'],
        ['hydraulic-lift-1.jpg', 'Hydraulic lift 12', 'Equipment · Workshop'],
        ['laptop-1.jpg', 'Laptop 14', 'Electronics · Finance'],
      ]
        .map(
          ([file, name, meta]) =>
            `<div class="asset"><img src="${demoPhoto(file)}"><b>${name}</b><span>${meta}</span></div>`,
        )
        .join('')}
    </div>
    <div class="available">
      <div class="pill"><span class="pic">${icon('Smartphone')}</span><div><b>Android</b><span>Google Play</span></div></div>
      <div class="pill"><span class="pic">${icon('Globe')}</span><div><b>Web</b><span>qauto-dam.web.app</span></div></div>
      <div class="pill quiet"><div><b>One account</b><span>The same sign-in and data on both</span></div></div>
    </div>
    ${footer(4)}
  </div></div></section>`

  const showcase = `
  <section class="page dark" data-n="5"><div class="sheet"><div class="trim">
    <div class="eyebrow">The Operator app</div>
    <h1>Clear screens.<br>Quick hand-overs.</h1>
    <p class="lead">Each screen does one job, in plain words, so a hand-over takes a few taps.</p>
    <div class="trio">
      ${phone(app('02-items'), 52, { dark: true, style: 'position:absolute;left:0;top:30mm' })}
      ${phone(app('05-hand-over'), 70, { dark: true, style: 'position:absolute;left:50%;top:0;transform:translateX(-50%)' })}
      ${phone(app('03-item-detail'), 52, { dark: true, style: 'position:absolute;right:0;top:30mm' })}
    </div>
    <div class="captions">
      <div><b>Every asset, one search</b>Filter by status, department or location and open any item in a tap.</div>
      <div><b>Signed on screen</b>The receiver signs on the phone and the signature stays with the record.</div>
      <div><b>Know who has what</b>Each asset shows its holder, the due date, photos and history.</div>
    </div>
    ${footer(5, true)}
  </div></div></section>`

  const admin = `
  <section class="page paper" data-n="6"><div class="sheet"><div class="trim">
    <div class="eyebrow">The Admin portal</div>
    <h1>Run the whole inventory<br>from your desk.</h1>
    <p class="lead narrow">Administrators manage people, assets, labels and reports in a web portal. What the Operator app records shows up here as it happens.</p>
    <div class="laptop">
      <div class="lid"><img src="${portal('portal-dashboard')}"></div>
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
    ['ArrowLeftRight', 'Checked out to Joseph Effiong', 'Pickup truck 23', 'Signed', 'Today, 09:12'],
    ['CheckCheck', 'Approved by Aisha', 'Hydraulic lift 4', 'Workshop', 'Today, 08:40'],
    ['TriangleAlert', 'Issue reported: brake warning light', 'Pickup truck 11', 'High priority', 'Yesterday, 16:40'],
    ['Wallet', 'Finance edit: purchase price', 'Laptop 14', 'Signed by Noor Ibrahim', 'Yesterday, 15:05'],
    ['Undo2', 'Checked in from Sara Ali', 'Diagnostic scanner 9', 'Maryam Hassan', 'Monday, 17:30'],
    ['SquarePlus', 'Asset added', 'Engine hoist 37', 'Maryam Hassan', 'Monday, 11:02'],
  ]
    .map(
      ([ic, what, item, who, when]) => `
      <li><span class="li">${icon(ic)}</span><div><b>${what}</b><span>${item} · ${who}</span></div><time>${when}</time></li>`,
    )
    .join('')

  const control = `
  <section class="page dark" data-n="7"><div class="sheet"><div class="trim">
    <div class="eyebrow">Control and security</div>
    <h1>Every change has<br>a name and a time.</h1>
    <div class="control">
      <div class="points">
        ${feature('Wallet', 'Finance portal', 'The finance team keeps purchase prices, current values and SAP codes up to date. Every finance edit needs a signature.')}
        ${feature('ShieldCheck', 'Roles decide access', 'Each person sees and changes only what their role allows. Administrators define the roles.')}
        ${feature('History', 'A complete history', 'Additions, edits, status changes, check-outs, check-ins and approvals are recorded with who and when.')}
        ${feature('Signature', 'Signatures that stay', 'Hand-over and finance signatures are stored with the record and cannot be replaced afterwards.')}
        ${feature('Lock', 'Private by design', 'Accounts are created by administrators; there is no public sign-up. Data is held on Google Cloud and encrypted in transit.')}
      </div>
      <div class="right-col">
        <div class="activity">
          <div class="ah"><b>Activity</b><span>Every action, as it happened</span></div>
          <ul>${log}</ul>
        </div>
        <div class="sigcard">
          <div class="sigcrop"><img src="${app('05-hand-over')}"></div>
          <div class="sigcap">Stored with the check-out of Pickup truck 23</div>
        </div>
      </div>
    </div>
    ${footer(7, true)}
  </div></div></section>`

  const back = `
  <section class="page paper" data-n="8"><div class="sheet">
    <div class="back-band"></div>
    <div class="trim">
      <div class="eyebrow">Get started</div>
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
      ${phone(app('01-today'), 62, { style: 'position:absolute;right:16mm;top:142mm;z-index:2' })}
      <div class="back-foot">
        <div class="brand on-dark big"><span class="mark">${logo}</span><div>Q Auto DAM<span>Digital asset management for Q-Auto</span></div></div>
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
function css(mode) {
  const print = mode === 'print'
  // Screen: the A4 trim. Print: trim + 3 mm bleed + 9 mm for crop marks.
  const W = print ? 234 : 210
  const H = print ? 321 : 297
  const off = print ? 9 : -3
  return `
  @page { size: ${W}mm ${H}mm; margin: 0 }
  :root { --ink:#111111; --paper:#f4f4f2; --white:#ffffff; --muted:#5c5c5c; --line:#deded9;
          --dark:#0f0f0f; --dmuted:#a3a3a3; --dline:#2a2a2a; }
  * { box-sizing: border-box }
  html, body { margin: 0; padding: 0; background: #888 }
  body { font-family: 'Manrope Brochure', 'Segoe UI', Arial, sans-serif; color: var(--ink);
         -webkit-print-color-adjust: exact; print-color-adjust: exact; font-kerning: normal }
  .page { position: relative; width: ${W}mm; height: ${H}mm; overflow: hidden; background: #fff;
          break-after: page }
  .page:last-child { break-after: auto }
  .sheet { position: absolute; left: ${off}mm; top: ${off}mm; width: 216mm; height: 303mm; overflow: hidden }
  .trim { position: absolute; left: 3mm; top: 3mm; width: 210mm; height: 297mm; padding: 18mm 16mm 0 }
  .paper .sheet { background: var(--paper) }
  .white .sheet { background: var(--white) }
  .dark .sheet { background: var(--dark); color: #fff }

  .crop { position: absolute; background: #000 }

  .eyebrow { font-size: 7.6pt; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: var(--muted) }
  .dark .eyebrow { color: var(--dmuted) }
  h1 { margin: 4mm 0 0; font-size: 32pt; font-weight: 800; letter-spacing: -0.035em; line-height: 1.04 }
  h3 { margin: 0; font-size: 10.6pt; font-weight: 800; letter-spacing: -0.01em; line-height: 1.25 }
  p { margin: 0; font-size: 9.2pt; line-height: 1.55; font-weight: 500; color: var(--muted) }
  .dark p { color: var(--dmuted) }
  .lead { margin-top: 6mm; font-size: 11.4pt; line-height: 1.5 }
  .lead.narrow { max-width: 150mm }

  .mark { display: inline-block; width: 1em; height: 1em; color: currentColor }
  .footer { position: absolute; left: 16mm; right: 16mm; bottom: 11mm; display: flex; align-items: center; gap: 2mm;
            font-size: 7.2pt; font-weight: 700; color: var(--muted); letter-spacing: .02em }
  .footer .mark { font-size: 9pt; color: var(--ink) }
  .footer .num { margin-left: auto; font-variant-numeric: tabular-nums }
  .footer.on-dark, .footer.on-dark .mark { color: var(--dmuted) }

  /* Phone frame, sized by font-size = its width */
  .phone { width: 1em; padding: .021em; border-radius: .079em; background: var(--ink);
           box-shadow: 0 .05em .12em rgba(0,0,0,.22), 0 .012em .035em rgba(0,0,0,.14) }
  .phone img { display: block; width: 100%; border-radius: .058em }
  .phone.on-dark { background: #262626; box-shadow: 0 0 0 .3mm #3a3a3a, 0 .06em .16em rgba(0,0,0,.7) }
  .peek { position: relative; overflow: hidden }

  /* 1 · Cover */
  .cover-photo { position: absolute; left: 0; top: 0; width: 216mm; height: 303mm }
  .cover-photo img { display: block; width: 100%; height: 100% }
  .brand { position: relative; display: flex; align-items: center; gap: 2.6mm; font-size: 12pt; font-weight: 800; letter-spacing: -0.01em }
  .brand .mark { font-size: 9mm }
  .cover-copy { position: absolute; left: 16mm; top: 176mm; width: 114mm }
  .cover-copy .eyebrow { color: #b9b9b9 }
  .cover-copy h1 { font-size: 44pt; margin-top: 5mm; line-height: 1.0 }
  .cover-copy .lead { color: #b9b9b9; margin-top: 7mm; max-width: 100mm }
  .cover-row { position: absolute; left: 16mm; right: 16mm; bottom: 14mm; display: flex; gap: 9mm; align-items: center;
               padding-top: 5mm; border-top: .25mm solid #333; font-size: 9pt; font-weight: 700 }
  .cover-row > div { display: flex; align-items: center; gap: 2mm }
  .cover-row .ci { width: 4.6mm; height: 4.6mm; color: #fff }
  .cover-row .right { margin-left: auto; color: var(--dmuted); font-weight: 600 }

  /* 2 · Why */
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; margin-top: 8mm }
  .two-col p { font-size: 10pt }
  .wide-photo { margin-top: 10mm; height: 112mm; border-radius: 3mm; overflow: hidden }
  .wide-photo img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 62% }
  .pillars { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8mm; margin-top: 12mm }
  .pi { width: 9mm; height: 9mm; border-radius: 50%; background: var(--ink); color: #fff; padding: 2.2mm; margin-bottom: 4mm }
  .pillars h3 { margin-bottom: 1.6mm }

  /* 3 · How */
  .steps { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8mm; row-gap: 10mm; margin-top: 12mm }
  .tile { height: 64mm; border-radius: 3mm; background: var(--paper); overflow: hidden; margin-bottom: 4.5mm; position: relative }
  .sn { font-size: 7.6pt; font-weight: 800; letter-spacing: .12em; color: var(--muted); margin-bottom: 1.2mm }
  .step h3 { font-size: 12pt; margin-bottom: 1.6mm }
  .labels-tile { display: flex; align-items: center; justify-content: center }
  .strip { display: flex; background: #fff; border-radius: 1.2mm; transform: rotate(-4deg);
           box-shadow: 0 1.2mm 3.5mm rgba(0,0,0,.16), 0 .2mm .6mm rgba(0,0,0,.12) }
  .label { width: 27mm; padding: 2.6mm 2mm 2.2mm; display: flex; flex-direction: column; align-items: center;
           border-left: .2mm dashed #cfcfcb; text-align: center }
  .label:first-child { border-left: 0 }
  .lqr { width: 19mm; height: 19mm }
  .lqr svg, .qq svg { width: 100%; height: 100%; display: block }
  .label b { margin-top: 1.6mm; font-size: 5.4pt; font-weight: 800; line-height: 1.2; white-space: nowrap }
  .label span { font-size: 4.6pt; font-weight: 600; color: var(--muted); letter-spacing: .02em }

  /* 4 · Operator */
  .features { display: grid; column-gap: 9mm; row-gap: 7mm; margin-top: 11mm }
  .features.two { grid-template-columns: 1fr 1fr }
  .features.three { grid-template-columns: repeat(3, 1fr); column-gap: 7mm; row-gap: 6mm; margin-top: 10mm }
  .feature { display: flex; gap: 4mm; align-items: flex-start }
  .ficon { flex: none; width: 9mm; height: 9mm; border-radius: 2.4mm; background: var(--ink); color: #fff; padding: 2.15mm }
  .feature h3 { margin: .4mm 0 1.2mm }
  .features.three .feature { flex-direction: column; gap: 3mm }
  .features.three .ficon { width: 8mm; height: 8mm; padding: 1.9mm; border-radius: 2.2mm }
  .features.three p { font-size: 8.6pt }
  .assets-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5mm; margin-top: 12mm }
  .asset { background: #fff; border-radius: 3mm; padding: 2mm 2mm 3mm; box-shadow: 0 0 0 .25mm var(--line) }
  .asset img { display: block; width: 100%; height: 26mm; object-fit: cover; border-radius: 2mm; margin-bottom: 2.6mm }
  .asset b { display: block; font-size: 8.6pt; font-weight: 800; padding: 0 1mm }
  .asset span { display: block; font-size: 7.4pt; font-weight: 600; color: var(--muted); padding: 0 1mm; margin-top: .4mm }
  .available { position: absolute; left: 16mm; right: 16mm; bottom: 26mm; display: flex; gap: 4mm }
  .pill { display: flex; align-items: center; gap: 3mm; padding: 3.6mm 5mm 3.6mm 4mm; border-radius: 3mm; background: #fff;
          box-shadow: 0 0 0 .25mm var(--line) }
  .pill .pic { width: 6mm; height: 6mm }
  .pill b { display: block; font-size: 9.6pt; font-weight: 800 }
  .pill span { font-size: 8pt; color: var(--muted); font-weight: 600 }
  .pill.quiet { background: transparent; box-shadow: none; padding-left: 2mm }

  /* 5 · Showcase */
  .trio { position: relative; height: 124mm; margin-top: 25mm }
  .trio .phone.on-dark { box-shadow: 0 0 0 .3mm #3a3a3a, 0 3mm 9mm rgba(0,0,0,.75) }
  .captions { position: absolute; left: 16mm; right: 16mm; bottom: 30mm; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8mm; padding-top: 6mm;
              border-top: .25mm solid #333; font-size: 8.8pt; line-height: 1.5; color: var(--dmuted); font-weight: 500 }
  .captions b { display: block; color: #fff; font-size: 10.6pt; font-weight: 800; margin-bottom: 1mm }

  /* 6 · Admin */
  .laptop { margin: 11mm auto 0; width: 164mm }
  .lid { background: var(--ink); border-radius: 3.4mm 3.4mm .8mm .8mm; padding: 2.8mm 2.8mm 3.2mm;
         box-shadow: 0 2mm 6mm rgba(0,0,0,.16) }
  .lid img { display: block; width: 100%; border-radius: .6mm }
  .base { position: relative; height: 4.2mm; margin: 0 -9mm; border-radius: 0 0 5mm 5mm / 0 0 3.6mm 3.6mm;
          background: linear-gradient(180deg, #e7e7e3 0%, #d2d2cd 55%, #b8b8b3 100%);
          box-shadow: 0 2.4mm 4mm rgba(0,0,0,.16) }
  .base::before { content: ''; position: absolute; left: 50%; top: 0; width: 26mm; height: 1.5mm; transform: translateX(-50%);
                  background: #c4c4bf; border-radius: 0 0 2mm 2mm }

  /* 7 · Control */
  .control { display: grid; grid-template-columns: 1fr 86mm; gap: 10mm; margin-top: 12mm }
  .points { display: flex; flex-direction: column; gap: 9.5mm }
  .right-col { display: flex; flex-direction: column; gap: 6mm }
  .dark .ficon { background: #fff; color: var(--ink) }
  .activity { background: #181818; border-radius: 4mm; box-shadow: 0 0 0 .25mm var(--dline); padding: 6mm 6mm 3mm }
  .ah b { display: block; font-size: 11pt; font-weight: 800 }
  .ah span { font-size: 8pt; color: var(--dmuted); font-weight: 600 }
  .activity ul { list-style: none; margin: 5mm 0 0; padding: 0 }
  .activity li { position: relative; display: grid; grid-template-columns: 8mm 1fr; column-gap: 3.4mm; padding: 0 0 6mm }
  .activity li::before { content: ''; position: absolute; left: 4mm; top: 8mm; bottom: 0; width: .25mm; background: var(--dline) }
  .activity li:last-child::before { display: none }
  .activity .li { width: 8mm; height: 8mm; border-radius: 50%; background: #2a2a2a; color: #fff; padding: 2mm }
  .activity b { display: block; font-size: 8.8pt; font-weight: 700; line-height: 1.3; margin-top: .3mm }
  .activity span { font-size: 7.8pt; color: var(--dmuted); font-weight: 500 }
  .activity time { grid-column: 2; font-size: 7pt; color: #7a7a7a; font-weight: 600; margin-top: .6mm }

  .sigcard { background: #fff; border-radius: 4mm; padding: 4mm 4mm 3.6mm }
  .sigcrop { position: relative; overflow: hidden; aspect-ratio: 1016 / 450 }
  /* The signature area of 05-hand-over.png: x 110-1126, y 1310-1760 of 1236 px wide */
  .sigcrop img { position: absolute; width: 121.65%; left: -10.83%; top: 0; margin-top: -128.94% }
  .sigcap { margin-top: 2mm; padding-top: 2.4mm; border-top: .25mm solid var(--line); font-size: 7.8pt; font-weight: 600; color: var(--muted) }

  /* 8 · Back */
  .back-band { position: absolute; left: 0; right: 0; bottom: 0; height: 66mm; background: var(--dark) }
  .start { list-style: none; margin: 15mm 0 0; padding: 0; display: flex; flex-direction: column; gap: 12mm; width: 112mm }
  .start li { display: grid; grid-template-columns: 16mm 1fr; align-items: start }
  .start .big { font-size: 30pt; font-weight: 800; letter-spacing: -0.04em; line-height: .9; color: var(--ink) }
  .start h3 { font-size: 13pt; margin-bottom: 1.6mm }
  .start p { font-size: 10pt }
  .qrs { display: flex; gap: 5mm; margin-top: 5mm }
  .qrcard { display: flex; flex-direction: column; width: 44mm; background: #fff; border-radius: 3mm; padding: 4.5mm;
            box-shadow: 0 0 0 .25mm var(--line) }
  .qq { width: 29mm; height: 29mm; margin-bottom: 3.6mm }
  .qrcard b { display: block; font-size: 11pt; font-weight: 800 }
  .qrcard span { font-size: 8.4pt; color: var(--muted); font-weight: 600 }
  .back-foot { position: absolute; left: 16mm; right: 16mm; bottom: 18mm; display: flex; align-items: flex-end; color: #fff }
  .brand.big { font-size: 15pt; gap: 3.6mm; align-items: center }
  .brand.big .mark { font-size: 12mm }
  .brand.big span { display: block; font-size: 8.4pt; font-weight: 600; color: var(--dmuted); letter-spacing: 0; margin-top: .6mm }
  .contact { margin-left: auto; display: flex; gap: 10mm; text-align: left }
  .contact span { display: block; font-size: 7pt; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--dmuted); margin-bottom: 1.2mm }
  .contact b { font-size: 9.6pt; font-weight: 700 }
  `
}

/**
 * Manrope as four static weights (fonts/, made from the variable font with
 * fontTools). A variable font would be embedded in the PDF as Type 3 glyphs,
 * which print shops' checks often reject; static files embed as TrueType.
 */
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

/** Crop marks at the four trim corners, in the 9 mm outside the bleed. */
function cropMarks() {
  const t = 12 // trim offset from the page edge, mm
  const W = 234
  const H = 321
  const len = 6
  const gap = 3.5 // start just outside the 3 mm bleed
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

async function html(mode) {
  let body = await pages()
  if (mode === 'print') body = body.replaceAll('<div class="sheet">', `${cropMarks()}<div class="sheet">`)
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
  <title>Q Auto DAM brochure</title>
  <style>${fontFaces()}${css(mode)}</style></head><body>${body}</body></html>`
}

// ── Render ──────────────────────────────────────────────────────────────────
const work = join(tmpdir(), 'qauto-dam-brochure')
let coverPhotoUrl
mkdirSync(work, { recursive: true })
mkdirSync(join(OUT, 'pages'), { recursive: true })

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })

// The cover background (photo, its fade and the black below it) as one
// 300 ppi picture for the full 216 x 303 mm bleed box. A see-through
// gradient over the photo left a faint seam, and print shops prefer files
// without transparency.
const COVER_FADE =
  'linear-gradient(180deg, rgba(15,15,15,.72) 0%, rgba(15,15,15,.18) 26%, rgba(15,15,15,0) 52%, rgba(15,15,15,.6) 82%, #0f0f0f 100%)'
{
  const file = join(work, 'cover-photo.html')
  writeFileSync(
    file,
    `<!doctype html><html><body style="margin:0;background:#0f0f0f">
      <div id="c" style="position:relative;width:216mm;height:303mm;overflow:hidden;background:#0f0f0f">
        <div style="position:relative;width:216mm;height:158mm">
          <img src="${photo('scan-floor-jack.jpg')}" style="display:block;width:100%;height:100%;object-fit:cover;object-position:62% 50%">
          <div style="position:absolute;inset:0;background:${COVER_FADE}"></div>
        </div>
      </div></body></html>`,
  )
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 300 / 96 })
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
  await page.evaluate(() => document.images[0].decode())
  await page.locator('#c').screenshot({ path: join(work, 'cover-photo.jpg'), type: 'jpeg', quality: 92 })
  await page.close()
}
coverPhotoUrl = fileUrl(work, 'cover-photo.jpg')

async function open(mode, scale = 1) {
  const file = join(work, `brochure-${mode}.html`)
  writeFileSync(file, await html(mode))
  const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width: 900, height: 1200 } })
  await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))))
  const missing = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src))
  if (missing.length) throw new Error('Pictures not found:\n' + missing.join('\n'))
  const fonts = await page.evaluate(() =>
    [500, 600, 700, 800].every((w) => document.fonts.check(`${w} 12pt 'Manrope Brochure'`)),
  )
  if (!fonts) throw new Error('Manrope did not load from fonts/')
  return page
}

// Screen PDF and page previews.
const screen = await open('screen', 2.5)
writeFileSync(join(OUT, 'Q-Auto-DAM-brochure.pdf'), await screen.pdf({ preferCSSPageSize: true, printBackground: true }))
const sections = await screen.$$('section.page')
for (const [i, s] of sections.entries()) {
  // Pages are not a whole number of pixels tall; trim half a pixel so the
  // neighbouring page does not show as a line along the edge.
  const b = await s.boundingBox()
  await screen.screenshot({
    path: join(OUT, 'pages', `page-${i + 1}.png`),
    clip: { x: b.x + 0.5, y: b.y + 0.5, width: b.width - 1, height: b.height - 1 },
    fullPage: true,
  })
}
await screen.close()

// Print PDF: bleed and crop marks, then the trim and bleed boxes for the printer.
const printPage = await open('print')
const printPdf = join(OUT, 'Q-Auto-DAM-brochure-print.pdf')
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
writer.add_metadata({'/Title': 'Q Auto DAM brochure (print)'})
with open(path, 'wb') as f:
    writer.write(f)
`,
  printPdf,
])

console.log('brochure written to', OUT)
