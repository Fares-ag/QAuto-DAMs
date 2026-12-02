/**
 * Asset CSV exports. Port of lib/services/csv_export_service.dart: the same
 * 13 columns, a UTF-8 byte-order mark (without it Excel reads the file as
 * ANSI and garbles Arabic), CRLF rows, and the formula-injection guard.
 */
import { resolveRef, type Named } from '@/data/resolve'
import type { InventoryItem } from '@/data/schema/item'
import { normalizeStatus } from '@/lib/item-status'

const UTF8_BOM = '﻿'

export const CSV_HEADERS = [
  'Asset ID',
  'Name',
  'Category',
  'Department',
  'Status',
  'Quantity',
  'Description',
  'Location',
  'Assigned To',
  'Purchase Date',
  'Warranty Expiry',
  'Last Serviced',
  'Tags',
] as const

const FORMULA_TRIGGERS = new Set(['=', '+', '-', '@', '\t', '\r'])

/** What Dart's `num.tryParse` accepts: such text is data, not a formula. */
const PLAIN_NUMBER =
  /^\s*[+-]?(?:(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|0[xX][0-9a-fA-F]+|Infinity|NaN)\s*$/

/**
 * Makes `field` safe as one CSV cell.
 *
 * Text starting with `=`, `+`, `-`, `@`, tab or carriage return would be run
 * as a formula by Excel/Sheets (CSV injection), so it gets a leading
 * apostrophe (plain numbers such as "-5" are exempt). Fields containing a
 * comma, quote or line break are quoted.
 */
export function escapeCsvField(field: string): string {
  let value = field
  const first = value.charAt(0)
  if (value !== '' && FORMULA_TRIGGERS.has(first) && !PLAIN_NUMBER.test(value)) {
    value = `'${value}`
  }
  if (/[,"\n\r]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`
  }
  return value
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0')

/**
 * Local time as ISO-8601 without an offset ("2024-03-05T12:30:00.000"), the
 * form Dart's `DateTime.toIso8601String()` gives for a local date.
 */
export function localIso(date: Date | null): string {
  if (date === null) return ''
  return (
    `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `.${pad(date.getMilliseconds(), 3)}`
  )
}

export interface CsvLookups {
  categories?: readonly Named[]
  departments?: readonly Named[]
  locations?: readonly Named[]
  /** Staff as {id, name}, for the "Assigned To" column. */
  staff?: readonly Named[]
}

/** The name a stored reference points at (by id or by name), else the raw value. */
function nameOf(list: readonly Named[] | undefined, ref: string): string {
  return resolveRef(list ?? [], ref)?.name ?? ref
}

/** Builds the CSV text (BOM + CRLF-separated rows) for `items`. */
export function buildCsv(
  items: readonly InventoryItem[],
  lookups: CsvLookups = {},
): string {
  const rows = [CSV_HEADERS.map(escapeCsvField).join(',')]

  for (const item of items) {
    const row = [
      item.assetId,
      item.name,
      nameOf(lookups.categories, item.categoryId),
      nameOf(lookups.departments, item.departmentId),
      item.status ?? '',
      item.quantity === null ? '' : String(item.quantity),
      item.description ?? '',
      // Names, as the PDF reports print them; an id or typed name that
      // matches nothing is exported as stored.
      nameOf(lookups.locations, item.locationId ?? ''),
      nameOf(lookups.staff, item.assignedTo ?? ''),
      localIso(item.purchaseDate),
      localIso(item.warrantyExpiry),
      localIso(item.lastServicedAt),
      item.tags.join(';'),
    ]
    rows.push(row.map(escapeCsvField).join(','))
  }

  return `${UTF8_BOM}${rows.join('\r\n')}\r\n`
}

export interface CustomCsvFilter {
  /** A `departments` document id, or null for every department. */
  departmentId: string | null
  /** A status value (see item-status.ts), or null for any status. */
  status: string | null
}

/**
 * The items a custom export covers. The department matches whether the item
 * stores its id or its name (the Flutter screen only matched ids, so legacy
 * and imported rows were dropped), and "available" counts as active.
 */
export function filterItems(
  items: readonly InventoryItem[],
  filter: CustomCsvFilter,
  departments: readonly Named[],
): InventoryItem[] {
  return items.filter((item) => {
    if (
      filter.departmentId !== null &&
      resolveRef(departments, item.departmentId)?.id !== filter.departmentId
    ) {
      return false
    }
    if (filter.status !== null && normalizeStatus(item.status) !== filter.status) {
      return false
    }
    return true
  })
}
