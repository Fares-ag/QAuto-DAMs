/**
 * What an import will do, worked out before anything is written: which rows
 * become assets, which are skipped and why, and the exact document each new
 * asset gets. Pure functions, so the preview the admin confirms is the same
 * thing the write then carries out.
 */
import type { ParsedVehicle, VehicleParseResult } from './parse'

/** Where the imported assets go. Chosen by the admin, not hard-coded. */
export interface ImportMapping {
  /** A `departments` document id. */
  departmentId: string
  /** A `categories` document id. */
  categoryId: string
  /** One of the real item statuses. */
  status: string
}

export type SkipReason = 'in-inventory' | 'repeated-in-file' | 'failed'

/** A row that was not imported, with the reason in words. */
export interface SkippedRow {
  sheetRow: number
  assetId: string
  name: string
  reason: SkipReason
  message: string
}

export interface ImportPlan {
  /** Rows that will be written, in sheet order. */
  toImport: ParsedVehicle[]
  /** Rows left out: already in the inventory, or repeated within the file. */
  skipped: SkippedRow[]
  blankRowsSkipped: number
}

/**
 * Splits the parsed rows into those to import and those to skip.
 *
 * `existingAssetIds` are the asset IDs already in the inventory; matching is
 * case-insensitive, as in the Flutter import.
 */
export function planImport(
  parsed: VehicleParseResult,
  existingAssetIds: Iterable<string>,
): ImportPlan {
  const existing = new Set<string>()
  for (const assetId of existingAssetIds) existing.add(assetId.trim().toLowerCase())

  const toImport: ParsedVehicle[] = []
  const skipped: SkippedRow[] = []

  for (const row of parsed.rows) {
    if (existing.has(row.assetId.toLowerCase())) {
      skipped.push({
        sheetRow: row.sheetRow,
        assetId: row.assetId,
        name: row.name,
        reason: 'in-inventory',
        message: `Row ${row.sheetRow}: asset ID "${row.assetId}" is already in the inventory`,
      })
    } else {
      toImport.push(row)
    }
  }

  for (const duplicate of parsed.duplicateRows) {
    skipped.push({
      sheetRow: duplicate.sheetRow,
      assetId: duplicate.assetId,
      name: '',
      reason: 'repeated-in-file',
      message: duplicate.message,
    })
  }

  skipped.sort((a, b) => a.sheetRow - b.sheetRow)
  return { toImport, skipped, blankRowsSkipped: parsed.blankRowsSkipped }
}

/**
 * The `items` document for one imported row, minus `createdAt` (a server
 * timestamp the writer adds). Optional fields are left out when empty, as
 * InventoryItem.toJson does.
 */
export function buildItemData(
  row: ParsedVehicle,
  mapping: ImportMapping,
): Record<string, unknown> {
  return {
    assetId: row.assetId,
    name: row.name,
    categoryId: mapping.categoryId,
    departmentId: mapping.departmentId,
    status: mapping.status,
    ...(row.model === null ? {} : { description: row.model }),
    ...(row.assignedTo === null ? {} : { assignedTo: row.assignedTo }),
    // The sheet's "value" is what the vehicle is worth now, which is the
    // finance field customFields.currentValue, not the purchase price.
    ...(row.currentValue === null
      ? {}
      : { customFields: { currentValue: row.currentValue } }),
    ...(row.plate === null ? {} : { tags: [row.plate] }),
    isAvailable: true,
    isTagged: false,
    isWrittenOff: false,
  }
}

/** Tells Excel the file is UTF-8. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

/** Stops a spreadsheet treating a cell as a formula when the file is opened. */
function csvCell(value: string | number): string {
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * The rows that were not imported, as a CSV the admin can keep or fix and
 * re-import. UTF-8 with a byte-order mark and CRLF line ends, so Excel opens
 * it correctly.
 */
export function skippedRowsCsv(rows: readonly SkippedRow[]): string {
  const lines = [
    ['Sheet row', 'Asset ID', 'Name', 'Reason'].join(','),
    ...rows.map((row) =>
      [row.sheetRow, row.assetId, row.name, row.message].map(csvCell).join(','),
    ),
  ]
  return `${BYTE_ORDER_MARK}${lines.join('\r\n')}\r\n`
}
