// Final capture: Play Store phone screenshots at 412x732 CSS px, DPR 3.
const { chromium } = require(require('path').join(__dirname, '..', '..', '..', 'admin-portal', 'node_modules', '@playwright', 'test'));
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || path.join(__dirname, 'graphics', 'raw');
const URL = 'http://127.0.0.1:8090/';
const only = process.argv[3] ? process.argv[3].split(',') : null;

async function enableSemantics(page) {
  await page.evaluate(() => {
    const ph = document.querySelector('flt-semantics-placeholder');
    if (ph) ph.click();
  });
  await page.waitForTimeout(500);
}

async function hideEmulatorBanner(page) {
  await page.addStyleTag({ content: '.firebase-emulator-warning{display:none !important}' }).catch(() => {});
}

async function shot(page, name) {
  if (only && !only.some((o) => name.startsWith(o))) return;
  // Park the pointer at the blank top centre, away from buttons and the
  // scrollbar (which Flutter shows when the pointer is near the right edge).
  await page.mouse.move(206, 4);
  await page.waitForTimeout(2000);
  await hideEmulatorBanner(page);
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  console.log('saved', name);
}

/** A loose handwritten-looking signature, drawn with the mouse. */
async function drawSignature(page) {
  const stroke = async (pts) => {
    await page.mouse.move(pts[0][0], pts[0][1]);
    await page.mouse.down();
    for (const [x, y] of pts.slice(1)) await page.mouse.move(x, y, { steps: 2 });
    await page.mouse.up();
  };
  const range = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  // Everything leans right, as handwriting does.
  const slant = ([x, y]) => [x + (400 - y) * 0.28, y];
  const bez = (p0, p1, p2, t) => [
    (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
    (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1],
  ];
  // H: a bowed left stem, then cross bar, right stem and down in one stroke.
  await stroke(range(18, (t) => slant(bez([102, 312], [92, 360], [98, 406], t))));
  await stroke([
    ...range(10, (t) => slant(bez([84, 374], [112, 352], [140, 364], t))),
    ...range(12, (t) => slant(bez([140, 364], [146, 330], [144, 310], t))).slice(1),
    ...range(16, (t) => slant(bez([144, 310], [138, 370], [146, 404], t))).slice(1),
  ]);
  // Joined loops for "ana".
  const r = 6;
  await stroke(range(80, (t) => {
    const th = 0.9 + t * 5.6 * Math.PI;
    const d = 11 + 3 * Math.sin(t * 4);
    return slant([150 + r * th - d * Math.sin(th), 392 - (r - d * Math.cos(th)) * 1.4]);
  }));
  // Y with a long tail curling back.
  await stroke(range(10, (t) => slant(bez([268, 352], [272, 378], [286, 384], t))));
  await stroke(range(24, (t) => slant(bez([300, 346], [284, 430], [244, 446], t))));
  // Underline flourish.
  await stroke(range(30, (t) => bez([78, 436], [210, 456], [344, 414], t)));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 412, height: 732 }, deviceScaleFactor: 3 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
  await page.goto(URL);
  await page.waitForSelector('flutter-view', { timeout: 60000 });
  await page.waitForTimeout(3000);
  await enableSemantics(page);
  await hideEmulatorBanner(page);
  const host = page.locator('flt-semantics-host');
  await host.getByRole('textbox', { name: 'Enter your email' }).fill('operator@qauto.test');
  await host.getByRole('textbox', { name: 'Enter Password' }).fill('Passw0rd!');
  await host.getByRole('button', { name: 'Sign In' }).click();
  const itemsTab = host.getByRole('button', { name: 'Items', exact: true });
  await itemsTab.waitFor({ timeout: 30000 });
  await host.getByRole('button', { name: /Laptop 14 Maryam Hassan/ }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(3000);
  await shot(page, '01-today');

  // Items list, Active filter.
  await itemsTab.click();
  await page.waitForTimeout(2500);
  await host.getByRole('button', { name: 'Active', exact: true }).click();
  await host.getByRole('button', { name: /^Diagnostic scanner 29/ }).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  await shot(page, '02-items');

  // Detail of an item that is out with someone.
  await host.getByRole('button', { name: /^Diagnostic scanner 9 Sara Ali/ }).first().click();
  await host.getByRole('button', { name: /Check in from Sara/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000);
  await shot(page, '03-item-detail');
  await host.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForTimeout(2000);

  // Check-out: choose who takes the item.
  await host.getByRole('textbox', { name: 'Name, asset ID or description' }).fill('Pickup truck 23');
  await page.waitForTimeout(2500);
  await host.getByRole('button', { name: /^Pickup truck 23/ }).first().click();
  await page.waitForTimeout(2500);
  await host.getByRole('button', { name: 'Check out', exact: true }).click();
  await host.getByRole('button', { name: /Tariq Mansour/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  await shot(page, '04-check-out');

  // Hand-over: due date and signature, ready to confirm.
  await host.getByRole('button', { name: /Hana Youssef/ }).click();
  await page.waitForTimeout(1200);
  await host.getByRole('button', { name: 'Tomorrow', exact: true }).click();
  await page.waitForTimeout(1200);
  await host.getByRole('button', { name: /Sign here/ }).click();
  await host.getByRole('button', { name: 'Done' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await drawSignature(page);
  await page.waitForTimeout(800);
  await host.getByRole('button', { name: 'Done' }).click();
  await host.getByRole('img', { name: 'Signature of Hana Youssef' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000);
  const change = host.getByRole('button', { name: 'Change', exact: true });
  console.log('Change button before scroll', JSON.stringify(await change.boundingBox()));
  await page.mouse.move(200, 380);
  await page.waitForTimeout(300);
  await page.mouse.move(206, 400);
  await page.waitForTimeout(300);
  // At DPR 3 a wheel delta moves Flutter's list by much less than its CSS
  // size, so scroll in steps and measure until the page sits where wanted.
  const wanted = Number(process.env.HANDOVER_SCROLL || 110);
  const startY = (await change.boundingBox()).y;
  let ratio = 9;
  for (let i = 0; i < 6; i++) {
    const y = (await change.boundingBox()).y;
    const remaining = wanted - (startY - y);
    if (Math.abs(remaining) < 1.5) break;
    await page.mouse.wheel(0, remaining * ratio);
    await page.waitForTimeout(900);
    const moved = y - (await change.boundingBox()).y;
    if (Math.abs(moved) > 5) ratio = Math.abs((remaining * ratio) / moved);
  }
  await page.waitForTimeout(2000);
  console.log('Change button after scroll', JSON.stringify(await change.boundingBox()));
  await shot(page, '05-hand-over');
  await host.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.waitForTimeout(1500);
  // A "discard?" prompt may appear; accept it if so.
  const discard = host.getByRole('button', { name: /Discard|Leave|Yes/ });
  if (await discard.count()) { await discard.first().click(); await page.waitForTimeout(1500); }
  const back = host.getByRole('button', { name: 'Back', exact: true });
  if (await back.count()) { await back.first().click(); await page.waitForTimeout(1500); }

  // Alerts.
  await host.getByRole('button', { name: /^Alerts/ }).last().click();
  await host.getByRole('button', { name: /Software licence renewal/ }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000);
  await shot(page, '06-alerts');

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
