// Pure parts of the Bodyshop import: reading the review sheet's rows and
// building the documents. No Firebase here, so node:test can check them
// (mapping.test.mjs). import.mjs does the reading and writing.

export const EACH = 'Each unit'
export const ONE = 'One asset'
export const IMPORT_TAG = 'bodyshop-2026-12'
export const TO_VERIFY = 'To verify (no site photo)'

const HEADERS = {
  include: 'Include',
  ref: 'Ref',
  source: 'Source',
  name: 'Name',
  qty: 'Qty',
  track: 'Track as',
  assetId: 'Asset ID',
  department: 'Department',
  category: 'Category',
  location: 'Location',
  supplier: 'Supplier / brand',
  model: 'Model',
  modelYear: 'Model year',
  serial: 'Serial no.',
  toolNo: 'Tool no.',
  unitPrice: 'Unit price (QAR)',
  description: 'Description',
  photoFile: 'Photo file',
}

const text = (value) =>
  value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim()

/** A number cell; null when empty. NaN when it holds something else. */
const num = (value) => {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') return value
  const cleaned = String(value).replace(/[,\s]/g, '').replace(/^QAR/i, '')
  return cleaned === '' ? null : Number(cleaned)
}

/**
 * The review sheet's rows (first row = headers) as lines, plus the problems
 * that stop an import. Columns are found by their header, so the reviewer
 * may reorder or add columns.
 */
export function parseReview(sheet) {
  const [header = [], ...body] = sheet
  const index = {}
  const errors = []
  for (const [field, title] of Object.entries(HEADERS)) {
    const i = header.findIndex((h) => text(h).toLowerCase() === title.toLowerCase())
    if (i === -1) errors.push(`Column "${title}" is missing from the Assets sheet`)
    index[field] = i
  }
  if (errors.length > 0) return { lines: [], errors }

  const lines = []
  const refs = new Set()
  body.forEach((row, i) => {
    const at = (field) => row[index[field]]
    const sheetRow = i + 2
    const ref = text(at('ref'))
    const name = text(at('name'))
    if (ref === '' && name === '') return // blank row
    const where = `Row ${sheetRow}${ref ? ` (${ref})` : ''}`

    const include = text(at('include')).toUpperCase()
    if (include !== 'Y' && include !== 'N')
      errors.push(`${where}: Include must be Y or N`)
    if (ref === '') errors.push(`${where}: Ref is empty`)
    else if (refs.has(ref)) errors.push(`${where}: Ref ${ref} appears twice`)
    refs.add(ref)

    const qty = num(at('qty')) ?? 1
    if (!Number.isInteger(qty) || qty < 1)
      errors.push(`${where}: Qty must be a whole number of at least 1`)
    const track = text(at('track')) || EACH
    if (track !== EACH && track !== ONE)
      errors.push(`${where}: Track as must be "${EACH}" or "${ONE}"`)
    const unitPrice = num(at('unitPrice'))
    if (Number.isNaN(unitPrice) || (unitPrice !== null && unitPrice < 0))
      errors.push(`${where}: Unit price is not a number`)

    const line = {
      sheetRow,
      include: include === 'Y',
      ref,
      source: text(at('source')),
      name,
      qty,
      track,
      assetId: text(at('assetId')),
      department: text(at('department')),
      category: text(at('category')),
      location: text(at('location')),
      supplier: text(at('supplier')),
      model: text(at('model')),
      modelYear: text(at('modelYear')),
      serial: text(at('serial')),
      toolNo: text(at('toolNo')),
      unitPrice: Number.isNaN(unitPrice) ? null : unitPrice,
      description: text(at('description')),
      photoFile: text(at('photoFile')),
    }
    if (line.include) {
      if (name === '') errors.push(`${where}: Name is empty`)
      for (const field of ['department', 'category', 'location']) {
        if (line[field] === '') errors.push(`${where}: ${HEADERS[field]} is empty`)
      }
      if (line.assetId !== '' && unitsOf(line) > 1)
        errors.push(
          `${where}: an Asset ID can only be given to a line that makes one asset`,
        )
    }
    lines.push(line)
  })
  return { lines, errors }
}

/** How many assets a line makes. */
export function unitsOf(line) {
  if (!line.include) return 0
  return line.track === EACH ? line.qty : 1
}

/** The key that marks an imported asset, so a re-run never imports it twice. */
export function importRef(line, unit) {
  return `${IMPORT_TAG}:${line.ref}:${unit}`
}

/** One entry per asset to create, in sheet order. */
export function expandUnits(lines) {
  const units = []
  for (const line of lines) {
    const count = unitsOf(line)
    for (let unit = 1; unit <= count; unit++) {
      units.push({ line, unit, count, ref: importRef(line, unit) })
    }
  }
  return units
}

/** The asset's description: the reviewed text, plus the price breakdown of a grouped line. */
export function descriptionOf(line) {
  const parts = line.description ? [line.description] : []
  if (line.track === ONE && line.qty > 1 && line.unitPrice !== null) {
    parts.push(`${line.qty} × QAR ${line.unitPrice.toLocaleString('en-US')}`)
  }
  return parts.join(' · ')
}

/**
 * The `items` document for one unit, without `createdAt` (a server time the
 * writer adds). Optional fields are left out when empty, as the apps do.
 * Field names are the ones the Flutter apps and the portal read.
 */
export function buildItem(
  { line, ref },
  { id, assetId, departmentId, categoryId, locationId, thumbnailUrl },
) {
  const description = descriptionOf(line)
  const grouped = line.track === ONE && line.qty > 1
  const price =
    line.unitPrice === null ? null : grouped ? line.unitPrice * line.qty : line.unitPrice
  const tags = [line.toolNo, description.startsWith(TO_VERIFY) ? 'To verify' : ''].filter(
    (t) => t !== '',
  )
  return {
    id,
    assetId,
    name: line.name,
    departmentId,
    categoryId,
    locationId,
    status: 'active',
    ...(description ? { description } : {}),
    ...(grouped ? { quantity: line.qty } : {}),
    ...(price === null ? {} : { purchasePrice: price }),
    ...(line.supplier ? { supplier: line.supplier, vendor: line.supplier } : {}),
    ...(line.model ? { modelDesc: line.model } : {}),
    ...(line.modelYear ? { modelYear: line.modelYear } : {}),
    ...(line.serial ? { serialNumber: line.serial } : {}),
    ...(line.toolNo ? { modelCode: line.toolNo } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    customFields: { importRef: ref },
    isAvailable: true,
    isTagged: false,
    isWrittenOff: false,
  }
}

/** Case-insensitive name match against existing lookup documents ({id, name}). */
export function matchByName(docs, name) {
  const wanted = name.trim().toLowerCase()
  return (
    docs.find(
      (d) =>
        String(d.name ?? '')
          .trim()
          .toLowerCase() === wanted,
    ) ?? null
  )
}
