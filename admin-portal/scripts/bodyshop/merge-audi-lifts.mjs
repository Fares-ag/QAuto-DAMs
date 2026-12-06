// Merges the 21 Audi workshop lifts that the live inventory holds twice.
//
//   node scripts/bodyshop/merge-audi-lifts.mjs [--target emulators|live] [--write | --undo] [--confirm]
//
// Run from admin-portal/. The two registers:
//   - tagged: the 2025 tagging round (2025_00400 …). Physical QR tags, photos,
//     SAP data. No serial number or model. These are KEPT.
//   - duplicate: imported in Aug 2026 from "AUDI EQUIPMENT LIST - 2026.xlsx"
//     (AU01 …). Serial number and model, no tags, photos or activity. These
//     are REMOVED.
// Each pair is the same bay. This week's site-checked review sheet
// (review.xlsx, made by extract.py) confirms the bay, serial number and the
// duplicate's code ("Seq. no.") for every pair, and gives clean values.
//
// For each pair, in one batch:
//   - fills serialNumber, modelDesc, modelYear and description on the tagged
//     record (only fields that are empty; nothing is overwritten), with an
//     "update" history row;
//   - deletes the duplicate, with a "delete" history row, as the portal does.
// No finance field is touched.
//
// Without --write or --undo it is a dry run: it checks every pair and prints
// what would change. --write saves a full backup of all 42 records first
// (lift-merge-backup-<target>.json in ~/Downloads/Bodyshop import/), and
// --undo restores from it: the duplicates come back exactly, the tagged
// records get their old values back, and the history rows are removed.
// --target live needs --confirm for --write and --undo.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import readXlsxFile from 'read-excel-file/node'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { parseReview } from './mapping.mjs'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}
const TARGET = option('target', 'emulators')
const WRITE = flag('write')
const UNDO = flag('undo')
const DIR = join(homedir(), 'Downloads', 'Bodyshop import')
const BACKUP = join(DIR, `lift-merge-backup-${TARGET}.json`)
const ACTOR = 'lift-merge'
const SOURCE = 'AUDI EQUIPMENT LIST - 2026.xlsx'

// [tagged record, duplicate record, bay]
const PAIRS = [
  ['2025_00400', 'AU01', 1],
  ['2025_00402', 'AU03', 3],
  ['2025_00447', 'AU22', 4],
  ['2025_00445', 'AU18', 6],
  ['2025_00404', 'AU05', 7],
  ['2025_00443', 'AU17', 8],
  ['2025_00407', 'AU06', 9],
  ['2025_00449', 'AU10', 10],
  ['2025_00409', 'AU07', 11],
  ['2025_00441', 'AU16', 12],
  ['2025_00411', 'AU08', 13],
  ['2025_00439', 'AU15', 14],
  ['2025_00413', 'AU09', 15],
  ['2025_00437', 'AU14', 16],
  ['2025_00415', 'AU19', 17],
  ['2025_00435', 'AU13', 18],
  ['2025_00417', 'AU24', 19],
  ['2025_00433', 'AU12', 20],
  ['2025_00419', 'AU23', 21],
  ['2025_00431', 'AU11', 22],
  ['2025_00421', 'AU25', 23],
]
const FIELDS = ['serialNumber', 'modelDesc', 'modelYear', 'description']

function fail(message) {
  console.error(`\n${message}`)
  process.exit(1)
}

if (TARGET === 'emulators') {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST))
    fail(`FIRESTORE_EMULATOR_HOST=${process.env.FIRESTORE_EMULATOR_HOST} is not local.`)
  initializeApp({ projectId: 'demo-qa' })
} else if (TARGET === 'live') {
  if (process.env.FIRESTORE_EMULATOR_HOST) fail('Unset FIRESTORE_EMULATOR_HOST for --target live.')
  if ((WRITE || UNDO) && !flag('confirm'))
    fail('--target live with --write or --undo also needs --confirm.')
  const here = dirname(fileURLToPath(import.meta.url))
  const keyPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ??
    join(here, '..', '..', '..', 'secrets', 'qauto-dam-sa.json')
  if (!existsSync(keyPath)) fail(`Service-account key not found: ${keyPath}`)
  initializeApp({
    credential: cert(JSON.parse(readFileSync(keyPath, 'utf8'))),
    projectId: 'qauto-dam',
  })
} else fail(`--target must be "emulators" or "live", not "${TARGET}"`)

const db = getFirestore()

// ── backup encoding: Timestamps survive the round trip through JSON ──────────

const encode = (value) =>
  value instanceof Timestamp
    ? { __timestamp: [value.seconds, value.nanoseconds] }
    : Array.isArray(value)
      ? value.map(encode)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]))
        : value
const decode = (value) =>
  value && typeof value === 'object' && Array.isArray(value.__timestamp)
    ? new Timestamp(value.__timestamp[0], value.__timestamp[1])
    : Array.isArray(value)
      ? value.map(decode)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]))
        : value

const empty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
const norm = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// ── undo ─────────────────────────────────────────────────────────────────────

async function runUndo() {
  if (!existsSync(BACKUP)) fail(`No backup at ${BACKUP}: nothing to undo.`)
  const backup = JSON.parse(readFileSync(BACKUP, 'utf8'))
  let restored = 0
  for (const pair of backup.pairs) {
    if (!pair.done) continue
    const batch = db.batch()
    batch.set(db.doc(`items/${pair.duplicate.id}`), decode(pair.duplicate.data))
    const before = decode(pair.tagged.data)
    batch.update(
      db.doc(`items/${pair.tagged.id}`),
      Object.fromEntries(
        [...FIELDS, 'updatedAt'].map((f) => [f, f in before ? before[f] : FieldValue.delete()]),
      ),
    )
    for (const id of pair.historyIds) batch.delete(db.doc(`history/${id}`))
    await batch.commit()
    pair.done = false
    pair.historyIds = []
    writeFileSync(BACKUP, JSON.stringify(backup, null, 2))
    restored++
  }
  console.log(`Restored ${restored} pairs. The backup file is kept: ${BACKUP}`)
}

// ── check, then merge ────────────────────────────────────────────────────────

async function main() {
  if (UNDO) return runUndo()

  const sheets = await readXlsxFile(join(DIR, 'review.xlsx'))
  const { lines, errors } = parseReview(sheets.find((s) => s.sheet === 'Assets').data)
  if (errors.length) fail(`review.xlsx has problems:\n  ${errors.join('\n  ')}`)
  const siteLine = (bay) =>
    lines.find(
      (l) =>
        l.ref.startsWith('LFT-') &&
        l.description.split(' · ').includes(`Bay AU${String(bay).padStart(2, '0')}`),
    )

  const previous = existsSync(BACKUP) ? JSON.parse(readFileSync(BACKUP, 'utf8')) : null
  const problems = []
  const plan = []
  for (const [taggedId, duplicateId, bay] of PAIRS) {
    const [tagged, duplicate] = await Promise.all([
      db.doc(`items/${taggedId}`).get(),
      db.doc(`items/${duplicateId}`).get(),
    ])
    const done = previous?.pairs.find((p) => p.tagged.id === taggedId)?.done
    if (done) {
      if (duplicate.exists) problems.push(`${duplicateId} is back although its merge is recorded as done`)
      continue
    }
    if (!tagged.exists) { problems.push(`${taggedId} not found`); continue }
    if (!duplicate.exists) { problems.push(`${duplicateId} not found`); continue }
    const t = tagged.data()
    const d = duplicate.data()
    const line = siteLine(bay)
    if (!line) { problems.push(`bay ${bay}: no line in review.xlsx`); continue }

    // the same bay in all three sources, and the same lift
    const bayA = String(d.location).match(/^A\s*-\s*(\d+)$/)
    if (!bayA || Number(bayA[1]) !== bay) problems.push(`${duplicateId} is at "${d.location}", not bay ${bay}`)
    const bayT = String(t.location).match(/(?:BAY|BOY)\s*(?:AU|A)?\s*0?(\d+)/)
    if (!bayT || Number(bayT[1]) !== bay) problems.push(`${taggedId} is at "${t.location}", not bay ${bay}`)
    if (!/Seq\. no\. (\w+)/.test(line.description) || line.description.match(/Seq\. no\. (\w+)/)[1] !== duplicateId)
      problems.push(`bay ${bay}: the site list's Seq. no. is not ${duplicateId}`)
    if (line.serial && norm(line.serial) !== norm(d.serialNumber))
      problems.push(`bay ${bay}: site serial ${line.serial} ≠ ${duplicateId} serial ${d.serialNumber}`)
    // Older history rows name the asset in targetId, newer ones in itemId.
    for (const field of ['itemId', 'targetId']) {
      const history = await db.collection('history').where(field, '==', duplicateId).limit(1).get()
      if (!history.empty) problems.push(`${duplicateId} has history (${field}); not removing it`)
    }
    if (d.qrCodeUrl || d.thumbnailUrl || d.imageUrl) problems.push(`${duplicateId} has a QR image or photo`)

    const details = line.description
      .split(' · ')
      .filter((p) => !p.startsWith('To verify') && !p.startsWith('Seq. no.'))
    const values = {
      serialNumber: line.serial,
      modelDesc: line.model,
      modelYear: line.modelYear,
      description: [`Seq. no. ${duplicateId}`, line.supplier, ...details].filter(Boolean).join(' · '),
    }
    const updates = {}
    const skipped = []
    for (const f of FIELDS) {
      if (empty(values[f])) continue
      if (empty(t[f])) updates[f] = values[f]
      else if (String(t[f]) !== values[f]) skipped.push(`${f} (has "${t[f]}")`)
    }
    plan.push({ taggedId, duplicateId, bay, tagged: t, duplicate: d, updates, skipped })
  }

  console.log(`Target: ${TARGET}. ${plan.length} pairs to merge.`)
  for (const p of plan) {
    console.log(
      `  bay ${String(p.bay).padStart(2)}  keep ${p.taggedId} "${p.tagged.name}"  ←  remove ${p.duplicateId}` +
        `\n           ${Object.entries(p.updates).map(([k, v]) => `${k}="${v}"`).join('  ')}` +
        (p.skipped.length ? `\n           kept as is: ${p.skipped.join(', ')}` : ''),
    )
  }
  if (problems.length) fail(`Stopped, nothing written:\n  ${problems.join('\n  ')}`)
  if (!WRITE) return console.log('\nDry run: nothing was written. Add --write to merge.')
  if (plan.length === 0) return console.log('\nNothing to merge.')

  const backup = previous ?? { target: TARGET, savedAt: new Date().toISOString(), pairs: [] }
  for (const p of plan) {
    if (backup.pairs.some((b) => b.tagged.id === p.taggedId)) continue
    backup.pairs.push({
      bay: p.bay,
      tagged: { id: p.taggedId, data: encode(p.tagged) },
      duplicate: { id: p.duplicateId, data: encode(p.duplicate) },
      done: false,
      historyIds: [],
    })
  }
  writeFileSync(BACKUP, JSON.stringify(backup, null, 2))
  console.log(`\nBackup: ${BACKUP}`)

  for (const p of plan) {
    const entry = backup.pairs.find((b) => b.tagged.id === p.taggedId)
    const batch = db.batch()
    const update = db.collection('history').doc()
    const remove = db.collection('history').doc()
    if (Object.keys(p.updates).length) {
      batch.update(db.doc(`items/${p.taggedId}`), {
        ...p.updates,
        updatedAt: FieldValue.serverTimestamp(),
      })
    }
    batch.set(update, {
      itemId: p.taggedId,
      action: 'update',
      actorId: ACTOR,
      notes: `Updated: ${Object.keys(p.updates).join(', ') || 'nothing'}. From the duplicate record ${p.duplicateId} (${SOURCE}), which was removed; values checked against the Bodyshop site list of Dec 2026.`,
      metadata: { fields: Object.keys(p.updates), mergedFrom: p.duplicateId },
      timestamp: Timestamp.now(),
    })
    batch.delete(db.doc(`items/${p.duplicateId}`))
    batch.set(remove, {
      itemId: p.duplicateId,
      action: 'delete',
      actorId: ACTOR,
      notes: `Duplicate of ${p.taggedId} (same lift, bay ${p.bay}); merged into it.`,
      metadata: { assetId: p.duplicateId, name: p.duplicate.name, mergedInto: p.taggedId },
      timestamp: Timestamp.now(),
    })
    await batch.commit()
    entry.done = true
    entry.historyIds = [update.id, remove.id]
    writeFileSync(BACKUP, JSON.stringify(backup, null, 2))
  }
  console.log(`Merged ${plan.length} pairs.`)
}

await main()
process.exit(0)
