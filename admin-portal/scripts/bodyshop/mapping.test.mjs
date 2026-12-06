// node --test scripts/bodyshop/mapping.test.mjs   (from admin-portal/)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  EACH,
  ONE,
  buildItem,
  expandUnits,
  matchByName,
  parseReview,
} from './mapping.mjs'

const HEADER = [
  'Photo',
  'Include',
  'Ref',
  'Source',
  'Name',
  'Name in workbook',
  'Qty',
  'Track as',
  'Assets',
  'Asset ID',
  'Department',
  'Category',
  'Location',
  'Supplier / brand',
  'Model',
  'Model year',
  'Serial no.',
  'Tool no.',
  'Unit price (QAR)',
  'Description',
  'Photo file',
  'Flags',
]

function row(values) {
  return HEADER.map((h) => (h in values ? values[h] : null))
}

const base = {
  Include: 'Y',
  Department: 'Body Shop',
  Category: 'Paint & preparation',
  Location: 'Body Shop',
}

const lift = row({
  ...base,
  Ref: 'LFT-03',
  Name: 'Lift 4 – Electro-hydraulic 2-post lift',
  Qty: 1,
  'Track as': EACH,
  'Asset ID': 'WS-BAY-AU04.LF04',
  Department: 'Audi Workshop',
  Category: 'Lifts',
  Location: 'Audi Workshop',
  'Supplier / brand': 'Sirio',
  Model: 'SRH370.55.LIK',
  'Model year': '2020',
  'Serial no.': '10453334',
  Description: '5,500 kg · Bay AU04 · Lift no 4',
  'Photo file': 'photos/site/photo-66.jpg',
})
const benches = row({
  ...base,
  Ref: 'BSE-01',
  Name: 'Work Bench',
  Qty: 14,
  'Track as': EACH,
  'Unit price (QAR)': 1200,
  Category: 'Workshop furniture',
})
const reducers = row({
  ...base,
  Ref: 'BSE-18',
  Name: 'SATA Filter Pressure Reducer',
  Qty: 8,
  'Track as': ONE,
  'Unit price (QAR)': 2900,
  Description: 'To verify (no site photo)',
})
const tool = row({
  ...base,
  Ref: 'TLS-10',
  Name: 'Suction Lifter',
  Qty: 1,
  'Track as': EACH,
  'Tool no.': 'VAS/1344',
  Category: 'VAS special tools',
})
const leftOut = row({
  ...base,
  Include: 'N',
  Ref: 'TLS-01',
  Name: 'Paint Room',
  Qty: 1,
  'Track as': EACH,
})

test('reads the sheet by header names', () => {
  const { lines, errors } = parseReview([
    HEADER,
    lift,
    benches,
    reducers,
    tool,
    leftOut,
    row({}),
  ])
  assert.deepEqual(errors, [])
  assert.equal(lines.length, 5) // the blank row is ignored
  assert.equal(lines[0].assetId, 'WS-BAY-AU04.LF04')
  assert.equal(lines[4].include, false)
})

test('one asset per unit, one for a grouped line, none for a line left out', () => {
  const { lines } = parseReview([HEADER, lift, benches, reducers, tool, leftOut])
  const units = expandUnits(lines)
  assert.equal(units.length, 1 + 14 + 1 + 1)
  const refs = units.map((u) => u.ref)
  assert.equal(new Set(refs).size, refs.length)
  assert.ok(refs.includes('bodyshop-2026-12:BSE-01:14'))
  assert.ok(!refs.some((r) => r.includes('TLS-01')))
})

test('a lift keeps its fields under the names the apps read', () => {
  const [unit] = expandUnits(parseReview([HEADER, lift]).lines)
  const item = buildItem(unit, {
    id: 'doc1',
    assetId: 'WS-BAY-AU04.LF04',
    departmentId: 'd',
    categoryId: 'c',
    locationId: 'l',
    thumbnailUrl: 'https://x/photo',
  })
  assert.equal(item.id, 'doc1')
  assert.equal(item.status, 'active')
  assert.equal(item.supplier, 'Sirio')
  assert.equal(item.vendor, 'Sirio')
  assert.equal(item.modelDesc, 'SRH370.55.LIK')
  assert.equal(item.modelYear, '2020')
  assert.equal(item.serialNumber, '10453334')
  assert.equal(item.thumbnailUrl, 'https://x/photo')
  assert.equal(item.quantity, undefined)
  assert.equal(item.customFields.importRef, 'bodyshop-2026-12:LFT-03:1')
  assert.equal(item.isAvailable, true)
})

test('a grouped line carries its quantity and total price', () => {
  const [unit] = expandUnits(parseReview([HEADER, reducers]).lines)
  const item = buildItem(unit, {
    id: 'x',
    assetId: 'A-1',
    departmentId: 'd',
    categoryId: 'c',
    locationId: 'l',
  })
  assert.equal(item.quantity, 8)
  assert.equal(item.purchasePrice, 23200)
  assert.equal(item.description, 'To verify (no site photo) · 8 × QAR 2,900')
  assert.deepEqual(item.tags, ['To verify'])
  assert.equal(item.thumbnailUrl, undefined)
})

test('each unit of a multi-unit line gets the unit price', () => {
  const units = expandUnits(parseReview([HEADER, benches]).lines)
  const item = buildItem(units[3], {
    id: 'x',
    assetId: 'A-4',
    departmentId: 'd',
    categoryId: 'c',
    locationId: 'l',
  })
  assert.equal(item.purchasePrice, 1200)
  assert.equal(item.quantity, undefined)
})

test('a special tool keeps its tool number', () => {
  const [unit] = expandUnits(parseReview([HEADER, tool]).lines)
  const item = buildItem(unit, {
    id: 'x',
    assetId: 'A-5',
    departmentId: 'd',
    categoryId: 'c',
    locationId: 'l',
  })
  assert.equal(item.modelCode, 'VAS/1344')
  assert.deepEqual(item.tags, ['VAS/1344'])
})

test('problems are reported, not guessed', () => {
  const { errors } = parseReview([
    HEADER,
    row({ ...base, Include: 'maybe', Ref: 'X-1', Name: 'A', Qty: 1 }),
    row({ ...base, Ref: 'X-2', Name: 'B', Qty: 2.5 }),
    row({
      ...base,
      Ref: 'X-3',
      Name: 'C',
      Qty: 3,
      'Track as': EACH,
      'Asset ID': 'ONE-ID',
    }),
    row({ ...base, Ref: 'X-3', Name: 'D', Qty: 1, Department: '' }),
  ])
  assert.equal(errors.length, 5)
  assert.match(errors.join('\n'), /Include must be Y or N/)
  assert.match(errors.join('\n'), /whole number/)
  assert.match(errors.join('\n'), /only be given to a line that makes one asset/)
  assert.match(errors.join('\n'), /appears twice/)
  assert.match(errors.join('\n'), /Department is empty/)
})

test('a missing column stops the import', () => {
  const { errors } = parseReview([HEADER.filter((h) => h !== 'Category')])
  assert.deepEqual(errors, ['Column "Category" is missing from the Assets sheet'])
})

test('existing lookups match by name, ignoring case', () => {
  const docs = [
    { id: 'd1', name: 'Body shop ' },
    { id: 'd2', name: 'Fleet' },
  ]
  assert.equal(matchByName(docs, 'BODY SHOP')?.id, 'd1')
  assert.equal(matchByName(docs, 'Audi Workshop'), null)
})
