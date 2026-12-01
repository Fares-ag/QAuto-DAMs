/**
 * Reads a vehicle list out of a spreadsheet's first sheet.
 *
 * Port of ExcelVehicleImportService._decodeVehicles
 * (lib/services/excel_vehicle_import_service.dart): the same header names,
 * the same row rules, the same messages. What differs is what happens next:
 * the Flutter import hard-codes the department, category and status, while
 * the portal asks for them (see plan.ts).
 */

/** The workbook cannot be read as a vehicle list (no data, no known header). */
export class ImportFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportFormatError'
  }
}

/** Header names the importer recognises (lower-case), by column role. The first match wins. */
export const PLATE_HEADERS = ['plate', 'license plate'] as const
export const NAME_HEADERS = ['name', 'description'] as const
export const MODEL_HEADERS = ['model'] as const
export const ASSIGNED_HEADERS = ['assigned to', 'assigned'] as const
export const VALUE_HEADERS = ['value', 'current value'] as const

/** One spreadsheet row that describes a vehicle. */
export interface ParsedVehicle {
  /** Row number as the user sees it in the sheet (the header is row 1). */
  sheetRow: number
  assetId: string
  name: string
  plate: string | null
  model: string | null
  assignedTo: string | null
  currentValue: number | null
}

export interface DuplicateRow {
  sheetRow: number
  assetId: string
  message: string
}

export interface VehicleParseResult {
  /** Rows ready to import, in sheet order. */
  rows: ParsedVehicle[]
  /** Rows skipped because every recognised column was empty. */
  blankRowsSkipped: number
  /** Rows skipped because their asset ID repeats an earlier row. */
  duplicateRows: DuplicateRow[]
}

/** A cell's text, as Dart's `cell.value.toString().trim()` would give it. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value)
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  }
  return ''
}

function firstAvailable(headers: readonly string[], keys: readonly string[]): number {
  for (const key of keys) {
    const index = headers.indexOf(key)
    if (index !== -1) return index
  }
  return -1
}

const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/** Dart's double.tryParse for the values a spreadsheet holds; null when not a number. */
function parseNumber(text: string): number | null {
  if (!DECIMAL.test(text)) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Turns the first sheet's rows (row 0 is the header) into vehicles.
 *
 * Throws ImportFormatError when the sheet is empty or its header row has none
 * of the identifying columns (plate, name or model).
 */
export function parseVehicleRows(
  sheet: readonly (readonly unknown[])[],
): VehicleParseResult {
  const headerRow = sheet[0]
  if (headerRow === undefined) {
    throw new ImportFormatError('The workbook has no sheet with data.')
  }

  const headers = headerRow.map((cell) => cellText(cell).toLowerCase().trim())

  const plateIndex = firstAvailable(headers, PLATE_HEADERS)
  const nameIndex = firstAvailable(headers, NAME_HEADERS)
  const modelIndex = firstAvailable(headers, MODEL_HEADERS)
  const assignedIndex = firstAvailable(headers, ASSIGNED_HEADERS)
  const valueIndex = firstAvailable(headers, VALUE_HEADERS)

  // Without a plate, name or model column nothing identifies a vehicle, and
  // every row would be imported as a placeholder "Vehicle N".
  if (plateIndex === -1 && nameIndex === -1 && modelIndex === -1) {
    const found = headers.filter((header) => header !== '').join(', ')
    throw new ImportFormatError(
      'Unrecognised header row. The first row must contain at least one of ' +
        'these column headers: Plate, Name, Model. ' +
        `Found: ${found === '' ? '(empty row)' : found}.`,
    )
  }

  const rows: ParsedVehicle[] = []
  const duplicateRows: DuplicateRow[] = []
  const seenAssetIds = new Set<string>()
  let blankRowsSkipped = 0

  for (let r = 1; r < sheet.length; r++) {
    const row = sheet[r] ?? []
    const cell = (index: number) =>
      index >= 0 && index < row.length ? cellText(row[index]) : ''

    const plate = cell(plateIndex)
    const name = cell(nameIndex)
    const model = cell(modelIndex)
    const assignedTo = cell(assignedIndex)
    const rawValue = cell(valueIndex).replaceAll(',', '')
    const currentValue = parseNumber(rawValue)

    // Trailing and blank rows must not become placeholder "Vehicle N" items.
    if (
      plate === '' &&
      name === '' &&
      model === '' &&
      assignedTo === '' &&
      rawValue === ''
    ) {
      blankRowsSkipped++
      continue
    }

    const displayName =
      name !== '' ? name : model !== '' ? model : plate !== '' ? plate : `Vehicle ${r}`
    const assetId = plate !== '' ? plate : `VEH-${String(r).padStart(4, '0')}`

    // Sheet row number as the user sees it (1-based, header is row 1).
    const sheetRow = r + 1
    const key = assetId.toLowerCase()
    if (seenAssetIds.has(key)) {
      duplicateRows.push({
        sheetRow,
        assetId,
        message: `Row ${sheetRow}: asset ID "${assetId}" repeats an earlier row`,
      })
      continue
    }
    seenAssetIds.add(key)

    rows.push({
      sheetRow,
      assetId,
      name: displayName,
      plate: plate === '' ? null : plate,
      model: model === '' ? null : model,
      assignedTo: assignedTo === '' ? null : assignedTo,
      currentValue,
    })
  }

  return { rows, blankRowsSkipped, duplicateRows }
}
