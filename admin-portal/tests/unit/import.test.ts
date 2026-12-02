// Excel import: reading the sheet, planning what gets written, and the
// document each row becomes. The first two cases are ports of the
// ExcelVehicleImportService cases in
// test/services/report_period_and_import_test.dart.
import { describe, expect, it } from 'vitest'

import {
  cellText,
  ImportFormatError,
  parseVehicleRows,
  type ParsedVehicle,
} from '@/features/import/parse'
import {
  buildItemData,
  hasNoDataRows,
  numberPlaceholderIds,
  planImport,
  skippedRowsCsv,
} from '@/features/import/plan'

describe('parseVehicleRows (ported from the Dart tests)', () => {
  it('reads recognised columns, skips blank and duplicate rows', () => {
    const result = parseVehicleRows([
      ['Plate', 'Name', 'Model', 'Assigned To', 'Value'],
      ['123456', 'Land Cruiser', 'GXR', 'Ahmed', '250,000'],
      ['', '', '', '', ''],
      ['123456', 'Duplicate plate', 'GXR', '', ''],
      ['777', '', 'Patrol', '', ''],
    ])

    expect(result.rows.map((row) => row.assetId)).toEqual(['123456', '777'])
    expect(result.rows[0]?.name).toBe('Land Cruiser')
    expect(result.rows[0]?.assignedTo).toBe('Ahmed')
    expect(result.rows[0]?.currentValue).toBe(250000)
    expect(result.rows.at(-1)?.name).toBe('Patrol')
    expect(result.blankRowsSkipped).toBe(1)
    expect(result.duplicateRows).toHaveLength(1)
    expect(result.duplicateRows[0]?.message).toContain('Row 4')
  })

  it('rejects a sheet without a recognised header row', () => {
    expect(() =>
      parseVehicleRows([
        ['Asset ID', 'Category', 'Quantity'],
        ['QA-1', 'Laptops', '3'],
      ]),
    ).toThrow(ImportFormatError)
  })
})

describe('parseVehicleRows: header row', () => {
  it('matches headers whatever their case or padding', () => {
    const result = parseVehicleRows([
      ['  LICENSE PLATE ', 'Description', 'MODEL', 'assigned', 'Current Value'],
      ['A-1', 'Pickup', 'Hilux', 'Sara', '1000'],
    ])
    expect(result.rows[0]).toEqual({
      sheetRow: 2,
      assetId: 'A-1',
      name: 'Pickup',
      plate: 'A-1',
      model: 'Hilux',
      assignedTo: 'Sara',
      currentValue: 1000,
    })
  })

  it('takes the first alias when a sheet has both', () => {
    // "plate" wins over "license plate", "name" over "description".
    const result = parseVehicleRows([
      ['License Plate', 'Plate', 'Description', 'Name'],
      ['IGNORED', 'P-1', 'ignored text', 'Real name'],
    ])
    expect(result.rows[0]?.assetId).toBe('P-1')
    expect(result.rows[0]?.name).toBe('Real name')
  })

  it('says which headers it found when none identify a vehicle', () => {
    expect(() => parseVehicleRows([['Asset ID', '', 'Quantity']])).toThrow(
      'Unrecognised header row. The first row must contain at least one of these ' +
        'column headers: Plate, Name, Model. Found: asset id, quantity.',
    )
    expect(() => parseVehicleRows([[null, '']])).toThrow('Found: (empty row).')
  })

  it('refuses a workbook with no rows at all', () => {
    expect(() => parseVehicleRows([])).toThrow('The workbook has no sheet with data.')
  })

  it('accepts a sheet with only one identifying column', () => {
    const result = parseVehicleRows([['Model'], ['Patrol']])
    expect(result.rows[0]).toMatchObject({
      name: 'Patrol',
      assetId: 'VEH-0001',
      model: 'Patrol',
      plate: null,
    })
  })
})

describe('parseVehicleRows: rows', () => {
  const header = ['Plate', 'Name', 'Model', 'Assigned To', 'Value']

  it('names a row after its name, then model, then plate', () => {
    const result = parseVehicleRows([
      header,
      ['1', 'Named', 'M', '', ''],
      ['2', '', 'Model only', '', ''],
      ['3', '', '', '', ''],
    ])
    expect(result.rows.map((row) => row.name)).toEqual(['Named', 'Model only', '3'])
  })

  it('invents an asset ID and a name from the row index when there is no plate', () => {
    // r is the 0-based index from the header row: the third data row is r = 3.
    const result = parseVehicleRows([
      header,
      ['A', '', '', '', ''],
      ['B', '', '', '', ''],
      ['', '', '', 'Omar', ''],
    ])
    expect(result.rows[2]).toMatchObject({
      sheetRow: 4,
      assetId: 'VEH-0003',
      name: 'Vehicle 3',
      plate: null,
      assignedTo: 'Omar',
    })
  })

  it('treats asset IDs that differ only in case as the same', () => {
    const result = parseVehicleRows([
      header,
      ['abc-1', 'First', '', '', ''],
      ['ABC-1', 'Second', '', '', ''],
    ])
    expect(result.rows).toHaveLength(1)
    expect(result.duplicateRows[0]).toEqual({
      sheetRow: 3,
      assetId: 'ABC-1',
      message: 'Row 3: asset ID "ABC-1" repeats an earlier row',
    })
  })

  it('reads numbers stored as numbers, and drops values that are not numbers', () => {
    const result = parseVehicleRows([
      header,
      [123456, 'Numeric plate', '', '', 85000],
      ['B', 'Decimal', '', '', '1,250.50'],
      ['C', 'Words', '', '', 'about 5k'],
      ['D', 'Empty', '', '', null],
    ])
    expect(result.rows.map((row) => row.assetId)).toEqual(['123456', 'B', 'C', 'D'])
    expect(result.rows.map((row) => row.currentValue)).toEqual([
      85000,
      1250.5,
      null,
      null,
    ])
  })

  it('keeps a row whose only content is a value', () => {
    const result = parseVehicleRows([header, ['', '', '', '', '500']])
    expect(result.rows).toHaveLength(1)
    expect(result.blankRowsSkipped).toBe(0)
  })

  it('counts short and missing rows as blank', () => {
    const result = parseVehicleRows([header, [], ['  ', null], ['P-9', 'Kept']])
    expect(result.blankRowsSkipped).toBe(2)
    expect(result.rows.map((row) => row.sheetRow)).toEqual([4])
  })

  it('trims every cell', () => {
    const result = parseVehicleRows([header, ['  P-1 ', ' Truck ', ' ', ' Ali ', ' 9 ']])
    expect(result.rows[0]).toMatchObject({
      assetId: 'P-1',
      name: 'Truck',
      model: null,
      assignedTo: 'Ali',
      currentValue: 9,
    })
  })
})

describe('cellText', () => {
  it('reads the cell types a spreadsheet can hold', () => {
    expect(cellText(null)).toBe('')
    expect(cellText(undefined)).toBe('')
    expect(cellText('  text ')).toBe('text')
    expect(cellText(42)).toBe('42')
    expect(cellText(true)).toBe('true')
    expect(cellText(new Date(Date.UTC(2024, 2, 5)))).toBe('2024-03-05')
    expect(cellText({})).toBe('')
  })
})

const vehicle = (overrides: Partial<ParsedVehicle> = {}): ParsedVehicle => ({
  sheetRow: 2,
  assetId: 'P-1',
  name: 'Truck',
  plate: 'P-1',
  model: null,
  assignedTo: null,
  currentValue: null,
  ...overrides,
})

describe('planImport', () => {
  const parsed = {
    rows: [
      vehicle({ sheetRow: 2, assetId: 'NEW-1' }),
      vehicle({ sheetRow: 3, assetId: 'qa-0007', name: 'Already there' }),
      vehicle({ sheetRow: 5, assetId: 'NEW-2' }),
    ],
    blankRowsSkipped: 2,
    duplicateRows: [
      {
        sheetRow: 4,
        assetId: 'NEW-1',
        message: 'Row 4: asset ID "NEW-1" repeats an earlier row',
      },
    ],
  }

  it('skips rows already in the inventory, whatever the case', () => {
    const plan = planImport(parsed, ['QA-0007', ' other '])
    expect(plan.toImport.map((row) => row.assetId)).toEqual(['NEW-1', 'NEW-2'])
    expect(plan.skipped.find((row) => row.reason === 'in-inventory')).toEqual({
      sheetRow: 3,
      assetId: 'qa-0007',
      name: 'Already there',
      reason: 'in-inventory',
      message: 'Row 3: asset ID "qa-0007" is already in the inventory',
    })
  })

  it('lists every skipped row in sheet order', () => {
    const plan = planImport(parsed, ['QA-0007'])
    expect(plan.skipped.map((row) => [row.sheetRow, row.reason])).toEqual([
      [3, 'in-inventory'],
      [4, 'repeated-in-file'],
    ])
    expect(plan.blankRowsSkipped).toBe(2)
  })

  it('imports everything into an empty inventory', () => {
    expect(planImport(parsed, []).toImport).toHaveLength(3)
  })

  it('numbers rows without a plate after the placeholders already in the inventory', () => {
    const second = parseVehicleRows([
      ['Plate', 'Name'],
      ['', 'Forklift'],
      ['P-77', 'Truck'],
      ['', 'Trailer'],
    ])
    // The parser numbers them by sheet row, as the first workbook's were.
    expect(second.rows.map((row) => row.assetId)).toEqual([
      'VEH-0001',
      'P-77',
      'VEH-0003',
    ])

    const plan = planImport(second, ['VEH-0001', 'veh-0003', 'QA-2025-0009'])
    expect(plan.skipped).toEqual([])
    expect(plan.toImport.map((row) => row.assetId)).toEqual([
      'VEH-0004',
      'P-77',
      'VEH-0005',
    ])
  })
})

describe('numberPlaceholderIds', () => {
  it('starts at 1 in an inventory with no placeholder IDs, in sheet order', () => {
    const rows = [
      vehicle({ sheetRow: 4, plate: null, assetId: 'VEH-0003' }),
      vehicle({ sheetRow: 9, plate: null, assetId: 'VEH-0008' }),
    ]
    expect(numberPlaceholderIds(rows, ['QA-1']).map((row) => row.assetId)).toEqual([
      'VEH-0001',
      'VEH-0002',
    ])
  })

  it('leaves plated rows alone, even a plate that looks like a placeholder', () => {
    const rows = [
      vehicle({ sheetRow: 2, plate: 'VEH-0002', assetId: 'VEH-0002' }),
      vehicle({ sheetRow: 3, plate: null, assetId: 'VEH-0002' }),
      vehicle({ sheetRow: 4, plate: null, assetId: 'VEH-0003' }),
    ]
    // 2 is taken by the plated row, so the placeholders get 1 and 3.
    expect(numberPlaceholderIds(rows, []).map((row) => row.assetId)).toEqual([
      'VEH-0002',
      'VEH-0001',
      'VEH-0003',
    ])
  })

  it('reads existing placeholder numbers whatever their case or padding', () => {
    const rows = [vehicle({ sheetRow: 2, plate: null, assetId: 'VEH-0001' })]
    expect(numberPlaceholderIds(rows, [' veh-12 ', 'VEH-0007'])[0]?.assetId).toBe(
      'VEH-0013',
    )
  })

  it('keeps going past four digits', () => {
    const rows = [vehicle({ sheetRow: 2, plate: null, assetId: 'VEH-0001' })]
    expect(numberPlaceholderIds(rows, ['VEH-9999'])[0]?.assetId).toBe('VEH-10000')
  })
})

describe('hasNoDataRows', () => {
  it('is true for a header row alone, or with only blank rows under it', () => {
    expect(hasNoDataRows(parseVehicleRows([['Plate', 'Name']]))).toBe(true)
    expect(hasNoDataRows(parseVehicleRows([['Plate', 'Name'], ['', ' '], []]))).toBe(true)
  })

  it('is false once any row describes a vehicle', () => {
    expect(hasNoDataRows(parseVehicleRows([['Plate'], ['P-1']]))).toBe(false)
    expect(hasNoDataRows(parseVehicleRows([['Plate'], ['P-1'], ['P-1']]))).toBe(false)
  })
})

describe('buildItemData', () => {
  const mapping = {
    departmentId: 'dept-fleet',
    categoryId: 'cat-vehicles',
    status: 'active',
  }

  it('writes the chosen department, category and status, not the old hard-coded ones', () => {
    const data = buildItemData(vehicle(), mapping)
    expect(data).toEqual({
      assetId: 'P-1',
      name: 'Truck',
      categoryId: 'cat-vehicles',
      departmentId: 'dept-fleet',
      status: 'active',
      tags: ['P-1'],
      isAvailable: true,
      isTagged: false,
      isWrittenOff: false,
    })
  })

  it('adds the optional fields only when the row has them', () => {
    const data = buildItemData(
      vehicle({ model: 'Hilux 2.7', assignedTo: 'Ahmed', currentValue: 85000 }),
      mapping,
    )
    expect(data).toMatchObject({
      description: 'Hilux 2.7',
      assignedTo: 'Ahmed',
      customFields: { currentValue: 85000 },
    })
  })

  it('leaves out customFields and tags when there is no value or plate', () => {
    const data = buildItemData(vehicle({ plate: null, assetId: 'VEH-0001' }), mapping)
    expect(data).not.toHaveProperty('customFields')
    expect(data).not.toHaveProperty('tags')
    expect(data).not.toHaveProperty('description')
    expect(data).not.toHaveProperty('assignedTo')
  })

  it('keeps a value of zero', () => {
    expect(buildItemData(vehicle({ currentValue: 0 }), mapping).customFields).toEqual({
      currentValue: 0,
    })
  })
})

describe('skippedRowsCsv', () => {
  it('writes a header, one line per row, a byte-order mark and CRLF line ends', () => {
    const csv = skippedRowsCsv([
      {
        sheetRow: 3,
        assetId: 'QA-1',
        name: 'Truck, red',
        reason: 'in-inventory',
        message: 'Row 3: asset ID "QA-1" is already in the inventory',
      },
    ])
    expect(csv).toBe(
      String.fromCharCode(0xfeff) +
        'Sheet row,Asset ID,Name,Reason\r\n' +
        '3,QA-1,"Truck, red","Row 3: asset ID ""QA-1"" is already in the inventory"\r\n',
    )
  })

  it('stops cells being read as formulas', () => {
    const csv = skippedRowsCsv([
      { sheetRow: 2, assetId: '=1+1', name: '@cmd', reason: 'failed', message: '-oops' },
    ])
    expect(csv).toContain("2,'=1+1,'@cmd,'-oops\r\n")
  })
})
