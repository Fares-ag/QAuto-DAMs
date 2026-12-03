// The asset page: details, photo, QR code, check-out and check-in, delete,
// history, comments and issues. Cases ASSET-xx of the QA catalogue
// (docs/qa/cases.json). Every test works on an asset of its own (ids
// "qa-b-page-…") and removes it with everything recorded about it.
import { readFile } from 'node:fs/promises'

import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin, statValue } from './helpers'
import { choose, historyOf, open, removeAsset, secondBrowser } from './support'

const db = emulatorDb()

// The dev server builds the portal on the first request of a run, which on a
// busy machine can take longer than one test is allowed. Ask for it once
// before the tests, so the first of them is not the one that pays.
test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL })
  await page.goto('/login', { timeout: 25_000 }).catch(() => undefined)
  await page.close()
})

type AssetData = Record<string, unknown>

function asset(assetId: string, data: AssetData = {}): AssetData {
  return {
    assetId,
    name: `QA-B ${assetId}`,
    categoryId: 'cat-equipment',
    departmentId: 'dept-workshop',
    status: 'active',
    isAvailable: true,
    ...data,
  }
}

const stored = async (id: string) => (await db.doc(`items/${id}`).get()).data() ?? {}

/** Deletes a file the test uploaded to the Storage emulator. Best effort. */
async function removeUpload(url: unknown) {
  if (typeof url !== 'string' || !url.startsWith('http://127.0.0.1')) return
  await fetch(url.split('?')[0] ?? url, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer owner' },
  }).catch(() => undefined)
}

/** An asset of this file's own; removed with its history, comments, issues and uploads. */
async function withAsset(id: string, data: AssetData, run: () => Promise<void>) {
  await db.doc(`items/${id}`).set(data)
  try {
    await run()
  } finally {
    const [item, history, comments, issues] = await Promise.all([
      stored(id),
      historyOf(id),
      db.collection('comments').where('entityId', '==', id).get(),
      db.collection('issues').where('itemId', '==', id).get(),
    ])
    await Promise.all([
      removeUpload(item.thumbnailUrl),
      removeUpload(item.qrCodeUrl),
      ...history.map((row) => removeUpload(row.signatureUrl)),
      ...comments.docs.map((row) => row.ref.delete()),
      ...issues.docs.map((row) => row.ref.delete()),
      removeAsset(id),
    ])
  }
}

/** Opens an asset by its address; signing in leads straight to it. */
async function openAsset(page: Page, id: string, email = accounts.admin.email) {
  await page.goto(`/assets/${id}`)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await signIn(page, email)
  await expect(page).toHaveURL(new RegExp(`/assets/${id}$`))
}

/** The label and value of every field in one section of the page. */
async function details(page: Page, section: string) {
  const region = page.getByRole('region', { name: section, exact: true })
  const [labels, values] = await Promise.all([
    region.getByRole('term').allInnerTexts(),
    region.getByRole('definition').allInnerTexts(),
  ])
  return Object.fromEntries(labels.map((label, index) => [label, values[index] ?? '']))
}

/** A real, small picture of the given type, drawn in the browser. */
async function picture(page: Page, type: 'image/jpeg' | 'image/png', colour: string) {
  const dataUrl = await page.evaluate(
    ([mime, fill]) => {
      const canvas = document.createElement('canvas')
      canvas.width = 24
      canvas.height = 24
      const context = canvas.getContext('2d')
      if (context) {
        context.fillStyle = fill ?? '#000'
        context.fillRect(0, 0, 24, 24)
      }
      return canvas.toDataURL(mime)
    },
    [type, colour],
  )
  return Buffer.from(dataUrl.split(',')[1] ?? '', 'base64')
}

/** Holds back the requests that match until `release()`, like a slow network. */
async function holdRequests(page: Page, url: RegExp) {
  let release: () => void = () => undefined
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(url, async (route) => {
    await released
    await route.continue()
  })
  return { release }
}

/**
 * Holds back the page's request for the list of assets until `release()`;
 * `asked()` tells whether the page has made it yet.
 */
async function holdAssetListRequest(page: Page) {
  let asked = false
  let release: () => void = () => undefined
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/Listen\/channel/, async (route) => {
    const sent = decodeURIComponent(route.request().postData() ?? '')
    if (sent.includes('"collectionId":"items"')) {
      asked = true
      await released
    }
    await route.continue()
  })
  return { asked: () => asked, release }
}

const STORAGE_REQUESTS = /\/v0\/b\//
const photoInput = (page: Page) => page.getByLabel('Choose a photo')
const historyList = (page: Page) => page.getByRole('list', { name: 'History' })
const dialogButton = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true })

/** Draws a stroke in a signature box. */
async function sign(page: Page, label: string) {
  const canvas = page.getByLabel(`${label}: draw here`)
  // Waits until the box really takes the pointer (a select that has just
  // closed blocks it for a moment), then draws.
  await canvas.hover({ position: { x: 30, y: 40 } })
  const box = await canvas.boundingBox()
  if (!box) throw new Error('no signature box')
  await page.mouse.down()
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 6 })
  await page.mouse.move(box.x + 200, box.y + 50, { steps: 6 })
  await page.mouse.up()
}

const DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric',
})
/** "Dec 03, 2026, 10:15 AM", the way history rows show a time. */
const A_TIME = /[A-Z][a-z]{2} \d{2}, \d{4},? \d{2}:\d{2}\s[AP]M/

/** What an asset checked out to Sara Ali holds. */
const withSara = {
  checkedOutBy: accounts.admin.uid,
  checkedOutAt: new Date(),
  checkedOutToId: 'staff-sara',
  checkedOutToName: 'Sara Ali',
  isAvailable: false,
}

test.describe('what the page shows', () => {
  test('name, ID, status and details, read-only (ASSET-01)', async ({ page }) => {
    const id = 'qa-b-page-view'
    const data = asset('QA-B-VIEW-1', {
      name: 'QA-B view compressor',
      quantity: 2,
      locationId: 'loc-main',
      purchasePrice: 12500,
      serialNumber: 'SN-QAB-1',
      licPlate: 'QAB 123',
      isWrittenOff: false,
    })
    await withAsset(id, data, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'All assets')
      await page.getByLabel('Search assets').fill('QA-B-VIEW-1')
      await page
        .getByRole('table', { name: 'Assets' })
        .getByRole('cell', { name: 'QA-B-VIEW-1', exact: true })
        .click()

      await expect(page).toHaveURL(new RegExp(`/assets/${id}$`))
      await expect(
        page.getByRole('heading', { level: 1, name: 'QA-B view compressor' }),
      ).toBeVisible()
      // The ID and the status chip sit together under the name.
      const idLine = page.getByRole('paragraph').filter({ hasText: 'QA-B-VIEW-1' })
      await expect(idLine).toContainText('Active')

      for (const section of [
        'Basics',
        'Assignment and location',
        'Purchase and finance',
        'Warranty and condition',
        'Technical',
        'Vehicle',
        'Maintenance',
      ]) {
        const region = page.getByRole('region', { name: section, exact: true })
        await expect(region.getByRole('heading', { name: section })).toBeVisible()
        // Read-only: nothing to type in or choose from.
        await expect(region.getByRole('textbox')).toHaveCount(0)
        await expect(region.getByRole('combobox')).toHaveCount(0)
        await expect(region.getByRole('switch')).toHaveCount(0)
      }

      expect(await details(page, 'Basics')).toMatchObject({
        Category: 'Equipment',
        Department: 'Workshop',
        Status: 'Active',
        Description: '—',
        Quantity: '2',
      })
      expect(await details(page, 'Assignment and location')).toMatchObject({
        'Assigned to': 'Unassigned',
        Location: 'Main yard',
        'Sub-department': '—',
      })
      expect(await details(page, 'Purchase and finance')).toMatchObject({
        'Purchase date': '—',
        'Purchase price (QAR)': '12,500',
      })
      expect(await details(page, 'Warranty and condition')).toMatchObject({
        'Written off': 'No',
      })
      expect(await details(page, 'Technical')).toMatchObject({
        'Serial number': 'SN-QAB-1',
      })
      expect(await details(page, 'Vehicle')).toMatchObject({ 'Licence plate': 'QAB 123' })
      expect(await details(page, 'Maintenance')).toMatchObject({ 'Last serviced': '—' })

      // The other answer of a yes/no field, as soon as it is stored.
      await db.doc(`items/${id}`).update({ isWrittenOff: true })
      await expect
        .poll(async () => (await details(page, 'Warranty and condition'))['Written off'])
        .toBe('Yes')

      await page.getByRole('main').getByRole('link', { name: 'All assets' }).click()
      await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    })
  })

  test('a wrong asset address says the asset was not found (ASSET-02)', async ({
    page,
  }) => {
    await openAsset(page, 'does-not-exist')
    await expect(page.getByText('Asset not found')).toBeVisible()
    await expect(
      page.getByText('It may have been deleted, or the link is wrong.'),
    ).toBeVisible()
    await page.getByRole('link', { name: 'Back to all assets' }).click()
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    await expect(page).toHaveURL(/\/assets$/)
  })

  test('the page reacts when someone else deletes the asset (ASSET-03)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const id = 'qa-b-page-gone'
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await withAsset(id, asset('QA-B-GONE-1', { name: 'QA-B soon gone' }), async () => {
        await openAsset(page, id)
        await expect(page.getByRole('heading', { name: 'QA-B soon gone' })).toBeVisible()

        await openAsset(theirs.page, id, accounts.secondAdmin.email)
        await theirs.page.getByRole('button', { name: 'Delete asset' }).click()
        await theirs.page
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Delete asset' })
          .click()
        await expect(
          theirs.page.getByRole('heading', { name: 'All assets' }),
        ).toBeVisible()

        // No reload in the first browser.
        await expect(page.getByText('Asset not found')).toBeVisible()
        await expect(page.getByRole('heading', { name: 'QA-B soon gone' })).toHaveCount(0)
        expect((await db.doc(`items/${id}`).get()).exists).toBe(false)
      })
    } finally {
      await theirs.context.close()
    }
  })

  test('a load failure is reported as a failure, not as a missing asset (ASSET-04)', async ({
    page,
  }) => {
    // The rules refuse every read to an account whose staff record is
    // inactive. The record is made inactive just as the page asks for the
    // assets, so the sign-in itself goes through and only the load fails.
    const me = accounts.secondAdmin
    const lock = db.doc(`staff/${me.uid}`)
    const id = 'qa-b-page-loadfail'
    await withAsset(
      id,
      asset('QA-B-LOADFAIL-1', { name: 'QA-B hard to load' }),
      async () => {
        const request = await holdAssetListRequest(page)
        try {
          // The asset's address, opened directly: sign-in leads straight to it.
          await page.goto(`/assets/${id}`)
          await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
          await signIn(page, me.email)
          await expect(page).toHaveURL(new RegExp(`/assets/${id}$`))

          await expect.poll(request.asked).toBe(true)
          await lock.set({
            displayName: me.displayName,
            email: me.email,
            isActive: false,
          })
          request.release()

          const failure = page.getByRole('alert').filter({ hasText: 'Could not load' })
          await expect(failure).toContainText('Could not load this asset.')
          await expect(page.getByText('Asset not found')).toHaveCount(0)

          await lock.delete()
          await failure.getByRole('button', { name: 'Try again' }).click()
          await expect(
            page.getByRole('heading', { name: 'QA-B hard to load' }),
          ).toBeVisible()
          await expect(page.getByText('Asset not found')).toHaveCount(0)
        } finally {
          request.release()
          await lock.delete()
        }
      },
    )
  })
})

test.describe('photo', () => {
  test('add a photo, then replace it (ASSET-07, ASSET-08)', async ({ page }) => {
    const id = 'qa-b-page-photo'
    await withAsset(id, asset('QA-B-PHOTO-1', { name: 'QA-B photo lift' }), async () => {
      await openAsset(page, id)
      const section = page.getByRole('region', { name: 'Photo' })
      await expect(section.getByText('No photo yet.')).toBeVisible()
      await expect(section.getByRole('button', { name: 'Add photo' })).toBeVisible()
      const jpeg = await picture(page, 'image/jpeg', '#1d6fb8')
      const png = await picture(page, 'image/png', '#b8451d')

      // Slow the upload down far enough to see the button while it runs.
      const upload = await holdRequests(page, STORAGE_REQUESTS)
      await photoInput(page).setInputFiles({
        name: 'lift.jpg',
        mimeType: 'image/jpeg',
        buffer: jpeg,
      })
      await expect(section.getByRole('button', { name: /^Uploading/ })).toBeDisabled()
      upload.release()
      await expect(page.getByText('Photo updated.')).toBeVisible()

      const photo = section.getByRole('img', { name: 'Photo of QA-B photo lift' })
      await expect(photo).toBeVisible()
      await expect
        .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBe(24)
      await expect(section.getByRole('button', { name: 'Replace photo' })).toBeVisible()
      await expect(section.getByText('No photo yet.')).toHaveCount(0)

      // Stored under the asset's own folder, and recorded.
      await expect.poll(async () => typeof (await stored(id)).thumbnailUrl).toBe('string')
      const first = String((await stored(id)).thumbnailUrl)
      expect(first).toMatch(new RegExp(`/o/items%2F${id}%2F\\d+\\.jpg\\?`))
      const kept = await fetch(first)
      expect(kept.status).toBe(200)
      expect(kept.headers.get('content-type')).toBe('image/jpeg')
      expect(Buffer.from(await kept.arrayBuffer()).equals(jpeg)).toBe(true)
      expect(await historyOf(id)).toMatchObject([
        {
          action: 'update',
          actorId: accounts.admin.uid,
          metadata: { fields: ['thumbnailUrl'] },
        },
      ])
      await expect(historyList(page)).toContainText('Item updated')
      await expect(historyList(page)).toContainText('Updated: thumbnailUrl')

      // Replace it with a PNG.
      await photoInput(page).setInputFiles({
        name: 'lift.png',
        mimeType: 'image/png',
        buffer: png,
      })
      await expect
        .poll(async () => String((await stored(id)).thumbnailUrl))
        .toMatch(new RegExp(`/o/items%2F${id}%2F\\d+\\.png\\?`))
      const second = String((await stored(id)).thumbnailUrl)
      await expect(photo).toHaveAttribute('src', second)
      await expect(page.getByText('Photo updated.').first()).toBeVisible()
      await expect(section.getByRole('button', { name: 'Replace photo' })).toBeVisible()
      expect(await historyOf(id, 'update')).toHaveLength(2)
      await removeUpload(first)
    })
  })

  test('a file that is not an image, or is 10 MB or more, is refused (ASSET-09, ASSET-10)', async ({
    page,
  }) => {
    const id = 'qa-b-page-badphoto'
    const data = asset('QA-B-BADPHOTO-1')
    await withAsset(id, data, async () => {
      await openAsset(page, id)
      const section = page.getByRole('region', { name: 'Photo' })
      await expect(section.getByText('No photo yet.')).toBeVisible()
      const uploads: string[] = []
      page.on('request', (request) => {
        if (STORAGE_REQUESTS.test(request.url())) uploads.push(request.url())
      })

      await photoInput(page).setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not a picture'),
      })
      await expect(page.getByText('Choose a PNG, JPEG or WebP image.')).toBeVisible()

      await photoInput(page).setInputFiles({
        name: 'huge.png',
        mimeType: 'image/png',
        buffer: Buffer.alloc(10 * 1024 * 1024),
      })
      await expect(page.getByText('The image must be smaller than 10 MB.')).toBeVisible()

      // Nothing was sent, and nothing changed.
      await expect(section.getByRole('button', { name: 'Add photo' })).toBeEnabled()
      await expect(section.getByText('No photo yet.')).toBeVisible()
      expect(uploads).toEqual([])
      expect(await stored(id)).toEqual(data)
      expect(await historyOf(id)).toHaveLength(0)
    })
  })

  test('a refused upload says it is a permission problem (ASSET-11)', async ({
    page,
  }) => {
    const id = 'qa-b-page-refused'
    const data = asset('QA-B-REFUSED-1')
    await withAsset(id, data, async () => {
      // An old profile: admitted to the portal, but the rules refuse its writes.
      await openAsset(page, id, accounts.legacyAdmin.email)
      const section = page.getByRole('region', { name: 'Photo' })
      await expect(section.getByText('No photo yet.')).toBeVisible()
      await photoInput(page).setInputFiles({
        name: 'small.jpg',
        mimeType: 'image/jpeg',
        buffer: await picture(page, 'image/jpeg', '#1d6fb8'),
      })
      await expect(page.getByText('You do not have permission to do that.')).toBeVisible()
      await expect(page.getByText(/Could not upload the photo/)).toHaveCount(0)
      await expect(section.getByRole('button', { name: 'Add photo' })).toBeEnabled()
      expect(await stored(id)).toEqual(data)
    })
  })
})

test.describe('QR code', () => {
  // A valid one-pixel picture, so the page has a saved code to show.
  const SAVED_CODE =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

  test('regenerate a QR code (ASSET-13)', async ({ page }) => {
    const id = 'qa-b-page-qr'
    await withAsset(id, asset('QA-B-QR-1', { qrCodeUrl: SAVED_CODE }), async () => {
      await signInAsAdmin(page, accounts.admin.email)
      const tagged = await statValue(page, 'Tagged with QR').innerText()

      await page.goto(`/assets/${id}`)
      const section = page.getByRole('region', { name: 'QR code' })
      const saving = await holdRequests(page, STORAGE_REQUESTS)
      await section.getByRole('button', { name: 'Regenerate' }).click()
      await expect(section.getByRole('button', { name: /^Saving/ })).toBeDisabled()
      saving.release()
      await expect(
        page.getByText('QR code saved. The asset now counts as tagged.'),
      ).toBeVisible()
      await expect(section.getByRole('button', { name: 'Regenerate' })).toBeEnabled()

      await expect
        .poll(async () => String((await stored(id)).qrCodeUrl))
        .toMatch(new RegExp(`/o/items%2Fqr_codes%2F${id}%2F\\d+\\.png\\?`))
      const code = await fetch(String((await stored(id)).qrCodeUrl))
      expect(code.status).toBe(200)
      expect(code.headers.get('content-type')).toBe('image/png')
      expect(await historyOf(id)).toMatchObject([
        {
          action: 'update',
          actorId: accounts.admin.uid,
          metadata: { fields: ['qrCodeUrl'] },
        },
      ])
      await expect(historyList(page)).toContainText('Updated: qrCodeUrl')

      // It was tagged before and is tagged now: the figure does not move.
      await open(page, 'Dashboard')
      await expect(statValue(page, 'Tagged with QR')).toHaveText(tagged)
    })
  })

  test('download the code as a picture, and print its label (ASSET-14, ASSET-15)', async ({
    page,
  }) => {
    const id = 'qa-b-page-qrfile'
    const data = asset('QA-B-QRFILE-1')
    await withAsset(id, data, async () => {
      await openAsset(page, id)
      const section = page.getByRole('region', { name: 'QR code' })
      const downloading = page.waitForEvent('download')
      await section.getByRole('button', { name: 'Download PNG' }).click()
      const download = await downloading
      expect(download.suggestedFilename()).toBe('qr_QA-B-QRFILE-1.png')
      const file = await readFile(await download.path())
      expect(file.subarray(1, 4).toString('latin1')).toBe('PNG')

      // A download saves nothing to the asset.
      await expect(
        section.getByText('No QR code saved yet, so this asset counts as untagged.'),
      ).toBeVisible()
      expect(await stored(id)).toEqual(data)
      expect(await historyOf(id)).toHaveLength(0)

      await section.getByRole('link', { name: 'Print label' }).click()
      await expect(page.getByRole('heading', { name: 'QR labels' })).toBeVisible()
      await expect(page).toHaveURL(new RegExp(`/labels\\?ids=${id}$`))
      await expect(page.getByText('Showing the 1 asset you chose.')).toBeVisible()
      const labels = page.getByRole('table', { name: 'Assets to label' })
      await expect(labels.getByRole('row')).toHaveCount(2)
      await expect(
        labels.getByRole('cell', { name: 'QA-B-QRFILE-1', exact: true }),
      ).toBeVisible()
      await expect(
        labels.getByRole('checkbox', { name: 'Print a label for QA-B-QRFILE-1' }),
      ).toBeChecked()
    })
  })
})

test.describe('check-out and check-in', () => {
  test('check out to someone not on the staff list (ASSET-17)', async ({ page }) => {
    const id = 'qa-b-page-visitor'
    await withAsset(id, asset('QA-B-VISITOR-1'), async () => {
      await openAsset(page, id)
      await page.getByRole('button', { name: 'Check out' }).click()
      await page.getByRole('combobox', { name: 'Handed to', exact: true }).click()
      await page.getByRole('option', { name: /^Someone not on the staff list/ }).click()
      await page.getByLabel('Their name').fill('Visiting Contractor')
      await dialogButton(page, 'Check out').click()

      await expect(page.getByText('Checked out to Visiting Contractor.')).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(
        page.getByRole('paragraph').filter({ hasText: 'QA-B-VISITOR-1' }),
      ).toContainText('Checked out to Visiting Contractor')
      await expect(historyList(page)).toContainText('Checked out to Visiting Contractor')
      await expect(page.getByRole('button', { name: 'Check in' })).toBeVisible()

      await expect
        .poll(async () => (await stored(id)).checkedOutToName as unknown)
        .toBe('Visiting Contractor')
      const saved = await stored(id)
      expect(saved).toMatchObject({
        checkedOutBy: accounts.admin.uid,
        isAvailable: false,
      })
      // A typed name is not a staff record.
      expect('checkedOutToId' in saved).toBe(false)
      const rows = await historyOf(id, 'check_out')
      expect(rows).toHaveLength(1)
      expect(rows[0]?.metadata).toEqual({ staffName: 'Visiting Contractor' })
    })
  })

  test('check-out needs a person, and offers only active staff (ASSET-18, ASSET-19)', async ({
    page,
  }) => {
    const id = 'qa-b-page-nobody'
    const data = asset('QA-B-NOBODY-1')
    await withAsset(id, data, async () => {
      await openAsset(page, id)
      await page.getByRole('button', { name: 'Check out' }).click()
      await dialogButton(page, 'Check out').click()
      await expect(page.getByRole('alert')).toContainText('Say who is taking the asset.')
      await expect(page.getByRole('dialog')).toBeVisible()
      expect(await stored(id)).toEqual(data)
      expect(await historyOf(id)).toHaveLength(0)

      // Yusuf Noor is inactive.
      await page.getByRole('combobox', { name: 'Handed to', exact: true }).click()
      await expect(
        page.getByRole('option', { name: 'Ahmed Khan', exact: true }),
      ).toBeVisible()
      await expect(
        page.getByRole('option', { name: 'Sara Ali', exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('option', { name: 'Yusuf Noor' })).toHaveCount(0)
      await page.getByRole('option', { name: 'Sara Ali', exact: true }).click()
      await dialogButton(page, 'Cancel').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(await stored(id)).toEqual(data)
    })
  })

  test('checking out an asset that was just deleted explains why it failed (ASSET-21)', async ({
    page,
    context,
  }) => {
    const id = 'qa-b-page-vanished'
    await withAsset(id, asset('QA-B-VANISHED-1'), async () => {
      await openAsset(page, id)
      await page.getByRole('button', { name: 'Check out' }).click()
      await choose(page, 'Handed to', 'Ahmed Khan')

      // This browser stops hearing about changes, as on a poor connection:
      // its live connection is cut and cannot be made again, while ordinary
      // requests still go through. So it has not yet seen the delete.
      await context.setOffline(true)
      await page.route(/\/Listen\/channel/, (route) => route.abort())
      await context.setOffline(false)
      await db.doc(`items/${id}`).delete()

      await dialogButton(page, 'Check out').click()
      await expect(page.getByRole('alert')).toContainText(
        'This asset no longer exists. It may have been deleted.',
      )
      expect(await historyOf(id, 'check_out')).toHaveLength(0)
      expect((await db.doc(`items/${id}`).get()).exists).toBe(false)
    })
  })

  test('a signature can be added to a check-out (ASSET-22)', async ({ page }) => {
    const id = 'qa-b-page-signed'
    await withAsset(id, asset('QA-B-SIGNED-1'), async () => {
      await openAsset(page, id)
      await page.getByRole('button', { name: 'Check out' }).click()
      await choose(page, 'Handed to', 'Ahmed Khan')
      await sign(page, 'Signature (optional)')
      await expect(dialogButton(page, 'Clear')).toBeEnabled()
      await dialogButton(page, 'Check out').click()
      await expect(page.getByText('Checked out to Ahmed Khan.')).toBeVisible()

      await expect.poll(async () => (await historyOf(id, 'check_out')).length).toBe(1)
      const row = (await historyOf(id, 'check_out'))[0] ?? {}
      const url = String(row.signatureUrl)
      expect(url).toMatch(new RegExp(`/o/signatures%2F${id}%2Fsignature_\\d+\\.png\\?`))
      expect(row.metadata).toMatchObject({ staffId: 'staff-ahmed' })

      // "View signature" opens the drawing in a new tab.
      const link = historyList(page).getByRole('link', { name: 'View signature' })
      await expect(link).toHaveAttribute('href', url)
      const opening = page.waitForEvent('popup')
      await link.click()
      const tab = await opening
      await expect(tab).toHaveURL(url)
      await tab.close()

      const drawing = await fetch(url)
      expect(drawing.status).toBe(200)
      expect(drawing.headers.get('content-type')).toBe('image/png')
      const bytes = Buffer.from(await drawing.arrayBuffer())
      expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
    })
  })

  test('"Clear" empties the signature box (ASSET-23)', async ({ page }) => {
    const id = 'qa-b-page-unsigned'
    await withAsset(id, asset('QA-B-UNSIGNED-1'), async () => {
      await openAsset(page, id)
      await page.getByRole('button', { name: 'Check out' }).click()
      // Nothing to clear until something is drawn.
      await expect(dialogButton(page, 'Clear')).toBeDisabled()
      await sign(page, 'Signature (optional)')
      await dialogButton(page, 'Clear').click()
      await expect(dialogButton(page, 'Clear')).toBeDisabled()

      await choose(page, 'Handed to', 'Sara Ali')
      await dialogButton(page, 'Check out').click()
      await expect(page.getByText('Checked out to Sara Ali.')).toBeVisible()

      await expect(historyList(page)).toContainText('Checked out to Sara Ali')
      await expect(historyList(page).getByRole('link')).toHaveCount(0)
      await expect.poll(async () => (await historyOf(id, 'check_out')).length).toBe(1)
      expect('signatureUrl' in ((await historyOf(id, 'check_out'))[0] ?? {})).toBe(false)
    })
  })

  test('an overdue check-out is flagged (ASSET-25)', async ({ page }) => {
    const id = 'qa-b-page-overdue'
    await withAsset(id, asset('QA-B-OVERDUE-1'), async () => {
      const now = new Date()
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
      const pad = (value: number) => String(value).padStart(2, '0')
      const typed = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`

      await openAsset(page, id)
      await page.getByRole('button', { name: 'Check out' }).click()
      await choose(page, 'Handed to', 'Ahmed Khan')
      await page.getByLabel(/^Due back/).fill(typed)
      await dialogButton(page, 'Check out').click()

      await expect(
        page.getByText(
          `Checked out to Ahmed Khan · overdue since ${DAY.format(yesterday)}`,
          { exact: true },
        ),
      ).toBeVisible()
      // Due at the end of that day, which has passed.
      await expect
        .poll(async () => (await stored(id)).checkedOutToName as unknown)
        .toBe('Ahmed Khan')
      const due = ((await stored(id)).dueBackAt as { toDate: () => Date }).toDate()
      expect(due.getDate()).toBe(yesterday.getDate())
      expect(due.getTime()).toBeLessThan(now.getTime())
    })
  })

  test('check-in can record who returned it and a note (ASSET-26)', async ({ page }) => {
    const id = 'qa-b-page-return'
    const data = asset('QA-B-RETURN-1', { name: 'QA-B returned drill', ...withSara })
    await withAsset(id, data, async () => {
      await openAsset(page, id)
      await expect(
        page.getByRole('paragraph').filter({ hasText: 'QA-B-RETURN-1' }),
      ).toContainText('Checked out to Sara Ali')
      await page.getByRole('button', { name: 'Check in' }).click()
      await expect(page.getByRole('dialog')).toContainText('Currently with Sara Ali.')

      const returnedBy = page.getByLabel(/^Returned by/)
      await expect(returnedBy).toHaveValue('Sara Ali')
      await returnedBy.fill('Driver Hamad')
      await page.getByLabel(/^Notes/).fill('Chuck is loose')
      await dialogButton(page, 'Check in').click()

      await expect(page.getByText('QA-B returned drill is checked in.')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Check out' })).toBeVisible()
      const entry = historyList(page).getByRole('listitem').first()
      await expect(entry).toContainText('Returned by Driver Hamad')
      await expect(entry).toContainText('Chuck is loose')

      await expect.poll(async () => (await stored(id)).isAvailable as unknown).toBe(true)
      const back = await stored(id)
      for (const field of ['checkedOutBy', 'checkedOutToId', 'checkedOutToName']) {
        expect(field in back).toBe(false)
      }
      const rows = await historyOf(id, 'check_in')
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        actorId: accounts.admin.uid,
        notes: 'Chuck is loose',
        metadata: {
          staffId: 'staff-sara',
          staffName: 'Sara Ali',
          returnedByName: 'Driver Hamad',
        },
      })
    })
  })

  test('checking in twice records it once (ASSET-27)', async ({ page }) => {
    const id = 'qa-b-page-twice'
    await withAsset(id, asset('QA-B-TWICE-1', withSara), async () => {
      await openAsset(page, id)
      // A second window, opened before either checks the asset in.
      const second = await page.context().newPage()
      await second.goto(`/assets/${id}`)
      for (const tab of [page, second]) {
        await tab.getByRole('button', { name: 'Check in' }).click()
        await expect(tab.getByRole('dialog')).toContainText('Currently with Sara Ali.')
      }

      await dialogButton(page, 'Check in').click()
      await expect(page.getByText(/is checked in\.$/)).toBeVisible()

      await dialogButton(second, 'Check in').click()
      await expect(second.getByRole('alert')).toContainText(
        'This asset is not checked out. It may already be back.',
      )
      expect(await historyOf(id, 'check_in')).toHaveLength(1)
      await expect(historyList(page).getByRole('listitem')).toHaveCount(1)
    })
  })
})

test.describe('delete', () => {
  test('cancelling a delete keeps the asset (ASSET-29)', async ({ page }) => {
    const id = 'qa-b-page-kept'
    const data = asset('QA-B-KEPT-1', { name: 'QA-B kept jack' })
    await withAsset(id, data, async () => {
      await openAsset(page, id)
      await page.getByRole('button', { name: 'Delete asset' }).click()
      const question = page.getByRole('alertdialog', { name: 'Delete QA-B kept jack?' })
      await expect(question).toContainText('QA-B-KEPT-1')
      await expect(question).toContainText(
        'To take it out of service and keep the record, change its status to Retired instead.',
      )
      await question.getByRole('button', { name: 'Cancel' }).click()

      await expect(question).toHaveCount(0)
      await expect(page.getByRole('heading', { name: 'QA-B kept jack' })).toBeVisible()
      expect(await stored(id)).toEqual(data)
      expect(await historyOf(id)).toHaveLength(0)
    })
  })
})

test.describe('history, comments and issues', () => {
  test('history lists what happened, newest first, with names (ASSET-30)', async ({
    page,
  }) => {
    const id = 'qa-b-page-history'
    await withAsset(id, asset('QA-B-HISTORY-1'), async () => {
      await openAsset(page, id)

      await page.getByRole('button', { name: 'Change status' }).click()
      await page.getByRole('menuitem', { name: 'Maintenance', exact: true }).click()
      await expect(page.getByText('Status changed to Maintenance.')).toBeVisible()

      await photoInput(page).setInputFiles({
        name: 'history.png',
        mimeType: 'image/png',
        buffer: await picture(page, 'image/png', '#2f8f4e'),
      })
      await expect(page.getByText('Photo updated.')).toBeVisible()

      await page.getByRole('button', { name: 'Check out' }).click()
      await choose(page, 'Handed to', 'Ahmed Khan')
      await dialogButton(page, 'Check out').click()
      await expect(page.getByText('Checked out to Ahmed Khan.')).toBeVisible()

      const entries = historyList(page).getByRole('listitem')
      await expect(entries).toHaveCount(3)
      // Newest first: a title, what changed, who and when.
      const expected = [
        ['Checked out to Ahmed Khan', ''],
        ['Item updated', 'Updated: thumbnailUrl'],
        ['Status changed', 'Status: maintenance'],
      ] as const
      for (const [index, [title, detail]] of expected.entries()) {
        const entry = entries.nth(index)
        await expect(entry).toContainText(title)
        await expect(entry).toContainText(detail)
        await expect(entry).toContainText('Aisha Admin')
        await expect(entry).toContainText(A_TIME)
      }
      const actions = (await historyOf(id)).map((row) => String(row.action)).sort()
      expect(actions).toEqual(['check_out', 'status_update', 'update'])
    })
  })

  test('nothing recorded and no comments say so; a blank comment cannot be added (ASSET-31, ASSET-33)', async ({
    page,
  }) => {
    const id = 'qa-b-page-quiet'
    await withAsset(id, asset('QA-B-QUIET-1'), async () => {
      await openAsset(page, id)
      await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      await expect(page.getByText('Nothing has been recorded yet.')).toBeVisible()

      await page.getByRole('tab', { name: 'Comments' }).click()
      await expect(page.getByText('No comments yet.')).toBeVisible()
      const add = page.getByRole('button', { name: 'Add comment' })
      await expect(add).toBeDisabled()
      await page.getByLabel('New comment').fill('    ')
      await expect(add).toBeDisabled()
      // Enter in the box does not send it either.
      await page.getByLabel('New comment').press('Control+Enter')
      await expect(page.getByText('No comments yet.')).toBeVisible()
      expect(
        (await db.collection('comments').where('entityId', '==', id).get()).size,
      ).toBe(0)
    })
  })

  test('delete a comment (ASSET-34)', async ({ page }) => {
    const id = 'qa-b-page-comment'
    await withAsset(id, asset('QA-B-COMMENT-1'), async () => {
      const saved = () => db.collection('comments').where('entityId', '==', id).get()
      await openAsset(page, id)
      await page.getByRole('tab', { name: 'Comments' }).click()
      await page.getByLabel('New comment').fill('QA-B needs a new hose')
      await page.getByRole('button', { name: 'Add comment' }).click()
      const comments = page.getByRole('list', { name: 'Comments' })
      await expect(comments).toContainText('QA-B needs a new hose')
      await expect(comments).toContainText('Aisha Admin')
      await expect.poll(async () => (await saved()).size).toBe(1)

      await comments.getByRole('button', { name: 'Delete comment' }).click()
      await expect(page.getByText('QA-B needs a new hose')).toHaveCount(0)
      await expect(page.getByText('No comments yet.')).toBeVisible()
      await expect.poll(async () => (await saved()).size).toBe(0)

      await page.reload()
      await page.getByRole('tab', { name: 'Comments' }).click()
      await expect(page.getByText('No comments yet.')).toBeVisible()
      await expect(page.getByText('QA-B needs a new hose')).toHaveCount(0)
    })
  })

  test('an issue keeps its priority and details (ASSET-36)', async ({ page }) => {
    const id = 'qa-b-page-issue'
    await withAsset(id, asset('QA-B-ISSUE-1'), async () => {
      await openAsset(page, id)
      await page.getByRole('tab', { name: 'Issues' }).click()
      await expect(page.getByText('No issues reported.')).toBeVisible()
      await page.getByLabel('Issue title').fill('QA-B oil leak')
      await choose(page, 'Issue priority', 'High')
      await page.getByLabel('Issue details').fill('Drips from the rear seal overnight.')
      await page.getByRole('button', { name: 'Report issue' }).click()

      const issue = page.getByRole('list', { name: 'Issues' }).getByRole('listitem')
      await expect(issue).toContainText('QA-B oil leak')
      await expect
        .poll(
          async () =>
            (await db.collection('issues').where('itemId', '==', id).get()).size,
        )
        .toBe(1)

      await page.reload()
      await page.getByRole('tab', { name: 'Issues' }).click()
      await expect(issue).toHaveCount(1)
      await expect(issue).toContainText('QA-B oil leak')
      // Shown as "High priority" (capitalised by the style sheet).
      await expect(issue).toContainText(/high priority/i)
      await expect(issue).toContainText('Drips from the rear seal overnight.')
      await expect(issue).toContainText('Open')
      await expect(issue).toContainText('Aisha Admin')

      const saved = await db.collection('issues').where('itemId', '==', id).get()
      expect(saved.docs[0]?.data()).toMatchObject({
        title: 'QA-B oil leak',
        priority: 'high',
        description: 'Drips from the rear seal overnight.',
        status: 'open',
        reportedBy: accounts.admin.uid,
      })
    })
  })

  test('reopen a resolved issue (ASSET-37)', async ({ page }) => {
    const id = 'qa-b-page-reopen'
    await withAsset(id, asset('QA-B-REOPEN-1'), async () => {
      // An issue that has been resolved, as "Resolve" stores it.
      const record = db.doc('issues/qa-b-page-reopen-issue')
      await record.set({
        itemId: id,
        title: 'QA-B cracked mirror',
        status: 'closed',
        priority: 'medium',
        reportedBy: accounts.admin.uid,
        createdAt: new Date(),
        closedAt: new Date(),
        resolvedAt: new Date(),
        resolvedBy: accounts.admin.uid,
      })
      const issue = page.getByRole('list', { name: 'Issues' }).getByRole('listitem')

      // The dashboard's figure while the issue is resolved…
      await signInAsAdmin(page, accounts.admin.email)
      const resolved = Number(await statValue(page, 'Open issues').innerText())

      await open(page, 'All assets')
      await page.getByLabel('Search assets').fill('QA-B-REOPEN-1')
      await page
        .getByRole('table', { name: 'Assets' })
        .getByRole('cell', { name: 'QA-B-REOPEN-1', exact: true })
        .click()
      await page.getByRole('tab', { name: 'Issues' }).click()
      await expect(issue).toContainText('QA-B cracked mirror')
      await expect(issue).toContainText('Resolved')
      await issue.getByRole('button', { name: 'Reopen' }).click()
      await expect(issue).toContainText('Open')
      await expect(issue).not.toContainText('Resolved')
      await expect(issue.getByRole('button', { name: 'Resolve' })).toBeVisible()
      await expect
        .poll(async () => (await record.get()).data()?.status as unknown)
        .toBe('open')
      // Nothing is left saying it was resolved.
      const reopened = (await record.get()).data() ?? {}
      for (const field of ['closedAt', 'resolvedAt', 'resolvedBy']) {
        expect(field in reopened).toBe(false)
      }

      // …and once it is reopened: counted again.
      await page.goto('/')
      await expect(statValue(page, 'Open issues')).toHaveText(String(resolved + 1))
    })
  })
})
