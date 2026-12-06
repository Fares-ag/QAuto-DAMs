// Imports the reviewed Bodyshop equipment list (review.xlsx, made by
// extract.py) into Q Auto DAM: one asset per unit or per grouped line, each
// with its photo and a "create" history entry, in the shapes the apps write.
//
//   node scripts/bodyshop/import.mjs [--dir <folder>] [--target emulators|live]
//                                    [--write] [--undo] [--confirm] [--actor <uid>]
//
// Run from admin-portal/. Without --write it is a dry run: it reads the
// target, works out asset IDs and what would be created, and writes
// plan-<target>.json, but changes nothing.
//
// --target emulators (default) writes to the local emulators (project
//   demo-qa) and refuses any host that is not local.
// --target live writes to project qauto-dam with the service-account key
//   (--key, GOOGLE_APPLICATION_CREDENTIALS, or secrets/qauto-dam-sa.json),
//   and needs --confirm for --write and --undo.
//
// --actor <uid> records the history entries under that account (an admin's
//   uid: the last part of the address of their page under Users in the
//   portal). Without it they show as "Unknown user", with the note
//   "Imported from the Bodyshop Master Equipment List".
//
// Safe to re-run: every asset carries customFields.importRef, and units
// already imported are skipped. --undo removes what undo-<target>.json lists
// (assets nobody has touched since, their history rows and photos, and the
// departments, categories and locations the import created if unused).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import readXlsxFile from 'read-excel-file/node'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import {
  prefixesMatch,
  suggestNextAssetId,
  tryParseAssetId,
} from '../../src/lib/asset-id.ts'
import { buildItem, expandUnits, matchByName, parseReview } from './mapping.mjs'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}

const here = dirname(fileURLToPath(import.meta.url))
const DIR = resolve(option('dir', join(homedir(), 'Downloads', 'Bodyshop import')))
const TARGET = option('target', 'emulators')
const WRITE = flag('write')
const UNDO = flag('undo')
const ACTOR = option('actor', 'bodyshop-import')
const SOURCE = 'Bodyshop Master Equipment List.xlsx'
const DEFAULT_ASSET_PREFIX = 'ASSET' // src/data/schema/system.ts
const BATCH = 200 // items per batch: each is two writes (item + history)
const UPLOADS_AT_ONCE = 8

const TARGETS = {
  emulators: { projectId: 'demo-qa', bucket: 'demo-qa.appspot.com' },
  live: { projectId: 'qauto-dam', bucket: 'qauto-dam.firebasestorage.app' },
}

function fail(message) {
  console.error(`\n${message}`)
  process.exit(1)
}

const target =
  TARGETS[TARGET] ?? fail(`--target must be "emulators" or "live", not "${TARGET}"`)
const LOCAL = /^(127\.0\.0\.1|localhost):\d+$/

if (TARGET === 'emulators') {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= '127.0.0.1:9199'
  for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST']) {
    if (!LOCAL.test(process.env[name]))
      fail(`${name}=${process.env[name]} is not a local emulator.`)
  }
  initializeApp({ projectId: target.projectId, storageBucket: target.bucket })
} else {
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    fail(
      'Emulator variables are set; unset FIRESTORE_EMULATOR_HOST and FIREBASE_STORAGE_EMULATOR_HOST for --target live.',
    )
  }
  if ((WRITE || UNDO) && !flag('confirm'))
    fail('--target live with --write or --undo also needs --confirm.')
  const keyPath = option(
    'key',
    process.env.GOOGLE_APPLICATION_CREDENTIALS ??
      join(here, '..', '..', '..', 'secrets', 'qauto-dam-sa.json'),
  )
  if (!existsSync(keyPath)) fail(`Service-account key not found: ${keyPath}`)
  initializeApp({
    credential: cert(JSON.parse(readFileSync(keyPath, 'utf8'))),
    projectId: target.projectId,
    storageBucket: target.bucket,
  })
}

const db = getFirestore()
const bucket = getStorage().bucket()
const out = (name) =>
  join(DIR, `${name}-${TARGET}${name.endsWith('log') ? '.csv' : '.json'}`)
const UNDO_FILE = out('undo')

function downloadUrl(path, token) {
  const host =
    TARGET === 'emulators'
      ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`
      : 'https://firebasestorage.googleapis.com'
  return `${host}/v0/b/${target.bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}`
}

function readUndo() {
  if (!existsSync(UNDO_FILE))
    return { created: { departments: [], categories: [], locations: [] }, items: [] }
  return JSON.parse(readFileSync(UNDO_FILE, 'utf8'))
}
const saveUndo = (state) => writeFileSync(UNDO_FILE, JSON.stringify(state, null, 2))

async function inGroups(list, size, fn) {
  for (let i = 0; i < list.length; i += size)
    await Promise.all(list.slice(i, i + size).map(fn))
}

// ── read the review sheet ────────────────────────────────────────────────────

async function readLines() {
  const file = join(DIR, 'review.xlsx')
  if (!existsSync(file)) fail(`Not found: ${file}. Run extract.py first.`)
  const sheets = await readXlsxFile(file)
  const assets = sheets.find((s) => s.sheet === 'Assets')
  if (!assets) fail('review.xlsx has no "Assets" sheet.')
  const { lines, errors } = parseReview(assets.data)
  for (const line of lines) {
    if (line.include && line.photoFile && !existsSync(join(DIR, line.photoFile))) {
      errors.push(`${line.ref}: photo file not found: ${line.photoFile}`)
    }
  }
  if (errors.length > 0) fail(`The review sheet has problems:\n  ${errors.join('\n  ')}`)
  return lines
}

// ── the target's current state ───────────────────────────────────────────────

async function readTarget() {
  const [items, departments, categories, locations, counter] = await Promise.all([
    db.collection('items').get(),
    db.collection('departments').get(),
    db.collection('categories').get(),
    db.collection('locations').get(),
    db.doc('assetCounter/default').get(),
  ])
  const named = (snap) => snap.docs.map((d) => ({ id: d.id, name: d.get('name') }))
  const assetIds = []
  const importedRefs = new Set()
  for (const d of items.docs) {
    assetIds.push(String(d.get('assetId') ?? d.get('qrCodeId') ?? d.id))
    const ref = d.get('customFields.importRef')
    if (typeof ref === 'string') importedRefs.add(ref)
  }
  const data = counter.data() ?? {}
  return {
    itemCount: items.size,
    assetIds,
    importedRefs,
    lookups: {
      departments: named(departments),
      categories: named(categories),
      locations: named(locations),
    },
    counter: {
      prefix:
        typeof data.prefix === 'string' && data.prefix !== ''
          ? data.prefix
          : DEFAULT_ASSET_PREFIX,
      currentValue: typeof data.currentValue === 'number' ? data.currentValue : 0,
    },
  }
}

// ── work out what to do ──────────────────────────────────────────────────────

function makePlan(lines, state) {
  const units = expandUnits(lines)
  const todo = units.filter((u) => !state.importedRefs.has(u.ref))
  const errors = []

  const lookups = {}
  for (const [collection, field] of [
    ['departments', 'department'],
    ['categories', 'category'],
    ['locations', 'location'],
  ]) {
    const names = [...new Set(todo.map((u) => u.line[field]))]
    lookups[collection] = names.map((name) => {
      const found = matchByName(state.lookups[collection], name)
      return { name, id: found?.id ?? null }
    })
  }

  const inUse = new Set(state.assetIds.map((id) => id.trim().toLowerCase()))
  const ids = [...state.assetIds]
  const autoIds = []
  for (const unit of todo) {
    if (unit.line.assetId) {
      if (inUse.has(unit.line.assetId.toLowerCase())) {
        errors.push(`${unit.line.ref}: asset ID ${unit.line.assetId} is already in use`)
      }
      unit.assetId = unit.line.assetId
    } else {
      let next
      do {
        next = suggestNextAssetId({
          assetIds: ids,
          counterPrefix: state.counter.prefix,
          counterCurrentValue: state.counter.currentValue,
        }).id
        if (inUse.has(next.toLowerCase())) ids.push(next)
      } while (inUse.has(next.toLowerCase()))
      unit.assetId = next
      autoIds.push(next)
    }
    ids.push(unit.assetId)
    inUse.add(unit.assetId.toLowerCase())
  }
  return { units, todo, lookups, autoIds, errors }
}

function printPlan(plan, state) {
  const { units, todo, lookups, autoIds } = plan
  console.log(
    `Target: ${TARGET} (project ${target.projectId}), ${state.itemCount} assets there now.`,
  )
  console.log(
    `Review sheet: ${units.length} assets; ${units.length - todo.length} already imported; ${todo.length} to create.`,
  )
  for (const [collection, list] of Object.entries(lookups)) {
    const fresh = list.filter((l) => l.id === null).map((l) => l.name)
    const reused = list.filter((l) => l.id !== null).map((l) => l.name)
    console.log(
      `  ${collection}: ${reused.length ? `uses ${reused.join(', ')}` : ''}${reused.length && fresh.length ? '; ' : ''}${fresh.length ? `creates ${fresh.join(', ')}` : ''}`,
    )
  }
  if (autoIds.length)
    console.log(
      `  new asset IDs: ${autoIds[0]} … ${autoIds.at(-1)} (${autoIds.length}), counter ${state.counter.prefix}`,
    )
  const kept = todo.filter((u) => u.line.assetId).length
  if (kept) console.log(`  ${kept} assets keep their own ID (the lifts' bay tags)`)
  console.log(
    `  with a photo: ${todo.filter((u) => u.line.photoFile).length}; grouped lines with a quantity: ${todo.filter((u) => u.count === 1 && u.line.qty > 1).length}`,
  )
  writeFileSync(
    out('plan'),
    JSON.stringify(
      todo.map((u) => ({
        ref: u.ref,
        assetId: u.assetId,
        name: u.line.name,
        department: u.line.department,
        category: u.line.category,
        location: u.line.location,
        photo: u.line.photoFile || null,
      })),
      null,
      2,
    ),
  )
  console.log(`  plan written to ${out('plan')}`)
}

// ── write ────────────────────────────────────────────────────────────────────

async function createLookups(plan, undo) {
  const ids = { departments: {}, categories: {}, locations: {} }
  for (const [collection, list] of Object.entries(plan.lookups)) {
    for (const entry of list) {
      if (entry.id === null) {
        const name = entry.name.trim()
        const data =
          collection === 'departments'
            ? {
                name,
                nameLower: name.toLowerCase(),
                isActive: true,
                createdAt: FieldValue.serverTimestamp(),
              }
            : collection === 'categories'
              ? { name, isActive: true }
              : { name, isPrimary: false }
        const ref = await db.collection(collection).add(data)
        entry.id = ref.id
        undo.created[collection].push(ref.id)
        saveUndo(undo)
        console.log(`  created ${collection.slice(0, -1).replace(/ie$/, 'y')} "${name}"`)
      }
      ids[collection][entry.name] = entry.id
    }
  }
  return ids
}

async function writeAssets(plan, ids, undo) {
  const photos = new Map()
  const photo = (file) => {
    if (!photos.has(file)) photos.set(file, readFileSync(join(DIR, file)))
    return photos.get(file)
  }
  const log = [
    ['Asset ID', 'Document ID', 'Name', 'Department', 'Category', 'Photo', 'Import ref'],
  ]
  let done = 0

  for (let start = 0; start < plan.todo.length; start += BATCH) {
    const chunk = plan.todo.slice(start, start + BATCH).map((unit) => ({
      unit,
      itemRef: db.collection('items').doc(),
      historyRef: db.collection('history').doc(),
      photoPath: null,
      thumbnailUrl: null,
    }))

    await inGroups(chunk, UPLOADS_AT_ONCE, async (entry) => {
      if (!entry.unit.line.photoFile) return
      const path = `items/${entry.itemRef.id}/${Date.now()}.jpg`
      const token = randomUUID()
      await bucket.file(path).save(photo(entry.unit.line.photoFile), {
        resumable: false,
        contentType: 'image/jpeg',
        metadata: {
          contentType: 'image/jpeg',
          metadata: { firebaseStorageDownloadTokens: token },
        },
      })
      entry.photoPath = path
      entry.thumbnailUrl = downloadUrl(path, token)
    })

    const batch = db.batch()
    for (const entry of chunk) {
      const { unit } = entry
      const item = buildItem(unit, {
        id: entry.itemRef.id,
        assetId: unit.assetId,
        departmentId: ids.departments[unit.line.department],
        categoryId: ids.categories[unit.line.category],
        locationId: ids.locations[unit.line.location],
        thumbnailUrl: entry.thumbnailUrl,
      })
      batch.set(entry.itemRef, { ...item, createdAt: FieldValue.serverTimestamp() })
      batch.set(entry.historyRef, {
        itemId: entry.itemRef.id,
        action: 'create',
        actorId: ACTOR,
        notes: 'Imported from the Bodyshop Master Equipment List',
        metadata: {
          assetId: unit.assetId,
          name: unit.line.name,
          source: SOURCE,
          ref: unit.ref,
        },
        timestamp: Timestamp.now(),
      })
    }
    try {
      await batch.commit()
    } catch (error) {
      await inGroups(
        chunk.filter((e) => e.photoPath),
        UPLOADS_AT_ONCE,
        (e) => bucket.file(e.photoPath).delete({ ignoreNotFound: true }),
      )
      fail(
        `A batch was refused after ${done} assets: ${error.message}\nRe-run to continue; the assets already written are skipped.`,
      )
    }
    for (const entry of chunk) {
      undo.items.push({
        itemId: entry.itemRef.id,
        historyId: entry.historyRef.id,
        photoPath: entry.photoPath,
        assetId: entry.unit.assetId,
        ref: entry.unit.ref,
      })
      log.push([
        entry.unit.assetId,
        entry.itemRef.id,
        entry.unit.line.name,
        entry.unit.line.department,
        entry.unit.line.category,
        entry.unit.line.photoFile,
        entry.unit.ref,
      ])
    }
    saveUndo(undo)
    done += chunk.length
    console.log(`  ${done} of ${plan.todo.length} assets written`)
  }

  const csv = (v) => {
    const t = String(v ?? '')
    return /[",\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t
  }
  // UTF-8 with a byte-order mark and CRLF line ends, so Excel opens it
  // correctly. A resumed run appends to the earlier log.
  const BOM = String.fromCharCode(0xfeff)
  const logFile = out('import-log')
  const previous = existsSync(logFile)
    ? readFileSync(logFile, 'utf8')
        .replace(BOM, '')
        .split('\r\n')
        .slice(1)
        .filter(Boolean)
    : []
  const rows = [
    log[0].map(csv).join(','),
    ...previous,
    ...log.slice(1).map((r) => r.map(csv).join(',')),
  ]
  writeFileSync(logFile, BOM + rows.join('\r\n') + '\r\n')
  console.log(`  log: ${logFile}`)
}

/**
 * Raises assetCounter/default to the highest number used (advanceAssetCounter
 * in src/data/assets.ts), and notes the value before and after in the undo
 * file so --undo can put it back.
 */
async function advanceCounter(assetIds, undo) {
  if (assetIds.length === 0) return
  const ref = db.doc('assetCounter/default')
  const change = await db.runTransaction(async (t) => {
    const snap = await t.get(ref)
    const data = snap.data() ?? {}
    const prefix =
      typeof data.prefix === 'string' && data.prefix !== ''
        ? data.prefix
        : DEFAULT_ASSET_PREFIX
    const current = typeof data.currentValue === 'number' ? data.currentValue : 0
    let highest = current
    for (const id of assetIds) {
      const parsed = tryParseAssetId(id)
      if (parsed && prefixesMatch(parsed.prefix, prefix))
        highest = Math.max(highest, parsed.numericValue)
    }
    if (!snap.exists || highest > current)
      t.set(ref, { prefix, currentValue: highest }, { merge: true })
    return { prefix, before: current, after: highest }
  })
  undo.counter = {
    prefix: change.prefix,
    before: undo.counter?.before ?? change.before,
    after: change.after,
  }
  saveUndo(undo)
}

/** Puts the counter back to its value before the import, unless something else moved it since. */
async function restoreCounter(counter) {
  const ref = db.doc('assetCounter/default')
  return db.runTransaction(async (t) => {
    const data = (await t.get(ref)).data() ?? {}
    if (data.currentValue !== counter.after || data.prefix !== counter.prefix)
      return false
    t.set(ref, { currentValue: counter.before }, { merge: true })
    return true
  })
}

// ── undo ─────────────────────────────────────────────────────────────────────

async function runUndo() {
  const undo = readUndo()
  if (
    undo.items.length === 0 &&
    Object.values(undo.created).every((l) => l.length === 0)
  ) {
    console.log(`Nothing to undo (${UNDO_FILE} is empty or missing).`)
    return
  }
  const keep = []
  let removed = 0
  for (const entry of undo.items) {
    const history = await db
      .collection('history')
      .where('itemId', '==', entry.itemId)
      .get()
    const others = history.docs.filter((d) => d.id !== entry.historyId)
    if (others.length > 0) {
      console.log(
        `  kept ${entry.assetId}: it has ${others.length} later history entr${others.length === 1 ? 'y' : 'ies'}`,
      )
      keep.push(entry)
      continue
    }
    const batch = db.batch()
    batch.delete(db.doc(`items/${entry.itemId}`))
    batch.delete(db.doc(`history/${entry.historyId}`))
    await batch.commit()
    if (entry.photoPath)
      await bucket.file(entry.photoPath).delete({ ignoreNotFound: true })
    removed++
  }
  const field = {
    departments: 'departmentId',
    categories: 'categoryId',
    locations: 'locationId',
  }
  const created = { departments: [], categories: [], locations: [] }
  for (const [collection, list] of Object.entries(undo.created)) {
    for (const id of list) {
      const used = await db
        .collection('items')
        .where(field[collection], '==', id)
        .limit(1)
        .get()
      if (used.empty) await db.doc(`${collection}/${id}`).delete()
      else created[collection].push(id)
    }
  }
  let counter = undo.counter
  if (counter && keep.length === 0) {
    if (await restoreCounter(counter))
      console.log(`  asset-ID counter back to ${counter.prefix} ${counter.before}`)
    else console.log('  asset-ID counter left as it is: it has moved on since the import')
    counter = undefined
  }
  saveUndo({ created, items: keep, ...(counter ? { counter } : {}) })
  console.log(
    `Removed ${removed} assets${keep.length ? `; kept ${keep.length} that were used since` : ''}.`,
  )
}

// ── main ─────────────────────────────────────────────────────────────────────

const lines = await readLines()
if (UNDO) {
  await runUndo()
  process.exit(0)
}
const state = await readTarget()
const plan = makePlan(lines, state)
printPlan(plan, state)
if (plan.errors.length > 0) fail(`Cannot import:\n  ${plan.errors.join('\n  ')}`)
if (!WRITE) {
  console.log('\nDry run: nothing was written. Add --write to import.')
  process.exit(0)
}
if (plan.todo.length === 0) {
  console.log('\nNothing to import.')
  process.exit(0)
}
const undo = readUndo()
const ids = await createLookups(plan, undo)
await writeAssets(plan, ids, undo)
await advanceCounter(plan.autoIds, undo)
console.log(`\nImported ${plan.todo.length} assets into ${TARGET}.`)
process.exit(0)
