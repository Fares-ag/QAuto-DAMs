// Shared building blocks for the browser tests: getting around the portal,
// a second browser, records a test owns and removes, and a real .xlsx file.
import { crc32 } from 'node:zlib'

import { expect, type Browser, type Page } from '@playwright/test'

import { ADMIN_PERMISSIONS } from '../../scripts/seed-data.mjs'
import { emulatorAuth, emulatorDb } from './helpers'

const db = emulatorDb()
const auth = emulatorAuth()

/** Goes to a section by its sidebar link (the page must be signed in). */
export async function open(page: Page, section: string) {
  await page.getByRole('link', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
}

export async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** A second browser, as another person at another desk. */
export async function secondBrowser(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL })
  return { context, page: await context.newPage() }
}

export async function historyOf(itemId: string, action?: string) {
  const snapshot = await db.collection('history').where('itemId', '==', itemId).get()
  return snapshot.docs
    .map((document) => document.data())
    .filter((row) => action === undefined || row.action === action)
}

/** An asset of this file's own, removed with its history afterwards. */
export async function withAsset(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const asset = db.collection('items').doc(id)
  await asset.set({
    name: `P0 ${id}`,
    categoryId: 'cat-equipment',
    departmentId: 'dept-workshop',
    status: 'active',
    isAvailable: true,
    ...data,
  })
  try {
    await run()
  } finally {
    await removeAsset(id)
  }
}

export async function removeAsset(id: string) {
  const history = await db.collection('history').where('itemId', '==', id).get()
  await Promise.all([
    ...history.docs.map((row) => row.ref.delete()),
    db.collection('items').doc(id).delete(),
  ])
}

/** Puts an account back to being an enabled administrator. */
export async function restoreAdmin(uid: string) {
  await auth.updateUser(uid, { disabled: false })
  await auth.setCustomUserClaims(uid, { admin: true })
  await db.doc(`users/${uid}`).set(
    {
      roleId: 'adminset',
      role: 'adminset',
      permissions: ADMIN_PERMISSIONS,
      isDisabled: false,
      isActive: true,
    },
    { merge: true },
  )
}

// ── a minimal .xlsx, so the import can be tested with a real workbook ──────

function zip(files: Record<string, string>): Buffer {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name)
    const data = Buffer.from(text)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE(crc32(data), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(nameBytes.length, 26)
    local.push(header, nameBytes, data)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt32LE(crc32(data), 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(nameBytes.length, 28)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, nameBytes)
    offset += header.length + nameBytes.length + data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}

export function workbook(rows: (string | number)[][]): Buffer {
  const column = (index: number) => String.fromCharCode(65 + index)
  const cell = (value: string | number, ref: string) =>
    typeof value === 'number'
      ? `<c r="${ref}"><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
  const sheet = rows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row.map((value, c) => cell(value, `${column(c)}${r + 1}`)).join('')}</row>`,
    )
    .join('')
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006'
  return zip({
    '[Content_Types].xml': `${xml}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${xml}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Vehicles" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${xml}<worksheet xmlns="${main}"><sheetData>${sheet}</sheetData></worksheet>`,
  })
}
