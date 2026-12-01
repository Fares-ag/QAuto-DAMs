// The figures behind the PDF reports. The quarter cut-off cases are a port
// of test/services/report_period_and_import_test.dart.
import { describe, expect, it } from 'vitest'

import { parseItem, type InventoryItem } from '@/data/schema/item'
import {
  capitalize,
  computeStats,
  formatQar,
  itemsAsOfQuarterEnd,
  mergeSmallCategories,
  MISC_LABEL,
  OTHER_TYPE,
  paginate,
  quarterDateRange,
  quarterOf,
  registerRows,
  sortedEntries,
  summaryReport,
  truncate,
  type Quarter,
} from '@/features/reports/period'

function dated(assetId: string, dates: { purchased?: Date; created?: Date } = {}) {
  return parseItem(assetId, {
    assetId,
    name: `Item ${assetId}`,
    categoryId: 'cat',
    departmentId: 'dep',
    purchaseDate: dates.purchased,
    createdAt: dates.created,
  })
}

describe('itemsAsOfQuarterEnd', () => {
  const items = [
    dated('Q1-LAST-DAY', { purchased: new Date(2026, 2, 31, 23, 59) }),
    dated('Q2-FIRST-DAY', { purchased: new Date(2026, 3, 1) }),
    dated('EARLIER-YEAR', { purchased: new Date(2024, 6, 15) }),
    dated('CREATED-ONLY-Q4', { created: new Date(2026, 10, 2) }),
    dated('NO-DATES'),
    // purchaseDate wins over createdAt
    dated('BOUGHT-Q1-ENTERED-Q3', {
      purchased: new Date(2026, 1, 1),
      created: new Date(2026, 7, 1),
    }),
  ]
  const ids = (quarter: Quarter, year: number) =>
    itemsAsOfQuarterEnd(items, quarter, year).map((item) => item.assetId)

  it('Q1 includes the last day of March and excludes April', () => {
    expect(ids(1, 2026)).toEqual([
      'Q1-LAST-DAY',
      'EARLIER-YEAR',
      'NO-DATES',
      'BOUGHT-Q1-ENTERED-Q3',
    ])
  })

  it('Q4 rolls over the year boundary correctly', () => {
    expect(ids(4, 2026)).toHaveLength(items.length)
    expect(ids(4, 2025)).toEqual(['EARLIER-YEAR', 'NO-DATES'])
  })

  it('falls back to createdAt when there is no purchase date', () => {
    expect(ids(3, 2026)).not.toContain('CREATED-ONLY-Q4')
    expect(ids(4, 2026)).toContain('CREATED-ONLY-Q4')
  })
})

describe('quarters', () => {
  it('names the period', () => {
    expect(quarterDateRange(1, 2026)).toBe('January - March 2026')
    expect(quarterDateRange(4, 2025)).toBe('October - December 2025')
  })

  it('finds the quarter a date falls in', () => {
    expect(quarterOf(new Date(2026, 0, 1))).toBe(1)
    expect(quarterOf(new Date(2026, 2, 31))).toBe(1)
    expect(quarterOf(new Date(2026, 3, 1))).toBe(2)
    expect(quarterOf(new Date(2026, 11, 31))).toBe(4)
  })
})

describe('formatQar', () => {
  it('prints whole riyals below a thousand', () => {
    expect(formatQar(0)).toBe('QAR 0')
    expect(formatQar(950)).toBe('QAR 950')
    expect(formatQar(999.4)).toBe('QAR 999')
  })

  it('prints thousands and millions with one decimal', () => {
    expect(formatQar(1000)).toBe('QAR 1.0K')
    expect(formatQar(12500.5)).toBe('QAR 12.5K')
    expect(formatQar(999_999)).toBe('QAR 1000.0K')
    expect(formatQar(1_000_000)).toBe('QAR 1.0M')
    expect(formatQar(3_250_000)).toBe('QAR 3.3M')
  })
})

describe('text helpers', () => {
  it('capitalises the first letter and lowers the rest', () => {
    expect(capitalize('ACTIVE')).toBe('Active')
    expect(capitalize('in Use')).toBe('In use')
    expect(capitalize('')).toBe('')
  })

  it('truncates with an ellipsis inside the limit', () => {
    expect(truncate('Short', 24)).toBe('Short')
    expect(truncate('A'.repeat(24), 24)).toBe('A'.repeat(24))
    expect(truncate('A'.repeat(25), 24)).toBe(`${'A'.repeat(21)}...`)
  })
})

describe('mergeSmallCategories', () => {
  it('folds shares under 1% into "Other (misc)"', () => {
    const breakdown = new Map([
      ['Vehicles', 150],
      ['Laptops', 48],
      ['Rare A', 1],
      ['Rare B', 1],
    ])
    expect([...mergeSmallCategories(breakdown, 200)]).toEqual([
      ['Vehicles', 150],
      ['Laptops', 48],
      [MISC_LABEL, 2],
    ])
  })

  it('keeps an entry at exactly the threshold', () => {
    const breakdown = new Map([
      ['Big', 99],
      ['Edge', 1],
    ])
    expect([...mergeSmallCategories(breakdown, 100)]).toEqual([
      ['Big', 99],
      ['Edge', 1],
    ])
  })

  it('leaves an empty breakdown alone', () => {
    const empty = new Map<string, number>()
    expect(mergeSmallCategories(empty, 0)).toBe(empty)
  })
})

const lookups = {
  departments: [
    { id: 'dept-fleet', name: 'Fleet' },
    { id: 'dept-workshop', name: 'Workshop' },
  ],
  categories: [
    { id: 'cat-vehicles', name: 'Vehicles' },
    { id: 'cat-tools', name: 'Tools' },
  ],
  staff: [{ id: 'staff-ahmed', name: 'Ahmed Khan' }],
}

const inventory: InventoryItem[] = [
  parseItem('1', {
    assetId: 'B-2',
    name: 'Pickup',
    departmentId: 'dept-fleet',
    categoryId: 'cat-vehicles',
    status: 'active',
    assignedTo: 'staff-ahmed',
    purchasePrice: 80_000,
    assetType: 'Vehicle',
    assetNumber: ' 100200 ',
  }),
  parseItem('2', {
    assetId: 'B-1',
    name: 'Imported pickup with a very long descriptive name',
    departmentId: 'fleet',
    categoryId: 'vehicles',
    status: 'Available',
    assignedTo: 'Ahmed',
    itemType: 'Vehicle',
  }),
  parseItem('3', {
    assetId: 'A-9',
    name: 'Torque wrench',
    departmentId: 'dept-workshop',
    categoryId: 'cat-tools',
    status: 'retired',
    isWrittenOff: true,
    purchasePrice: 400,
    assetType: 'N/A - tool',
  }),
  parseItem('4', { assetId: 'Z-1', name: 'Mystery box' }),
]

describe('computeStats', () => {
  const stats = computeStats(inventory, lookups)

  it('counts the headline figures', () => {
    expect(stats.total).toBe(4)
    // "active" and legacy "available"
    expect(stats.active).toBe(2)
    expect(stats.assigned).toBe(2)
    expect(stats.writtenOff).toBe(1)
  })

  it('sums value and averages over the items that have one', () => {
    expect(stats.totalValue).toBe(80_400)
    expect(stats.avgValue).toBe(40_200)
  })

  it('reports no average when nothing has a value', () => {
    expect(computeStats([inventory[3]!], lookups).avgValue).toBe(0)
  })

  it('groups departments and categories by name, whether stored as id or name', () => {
    expect([...stats.departmentBreakdown]).toEqual([
      ['Fleet', 2],
      ['Workshop', 1],
      ['-', 1],
    ])
    expect([...stats.categoryBreakdown]).toEqual([
      ['Vehicles', 2],
      ['Tools', 1],
      ['-', 1],
    ])
    expect(stats.departmentCount).toBe(3)
    expect(stats.categoryCount).toBe(3)
  })

  it('lists statuses as stored, capitalised', () => {
    expect([...stats.statusBreakdown]).toEqual([
      ['Active', 1],
      ['Available', 1],
      ['Retired', 1],
      ['Unknown', 1],
    ])
  })

  it('uses assetType, then itemType, and pools the generic ones', () => {
    expect([...stats.assetTypeBreakdown]).toEqual([
      ['Vehicle', 2],
      [OTHER_TYPE, 2],
    ])
  })

  it('sorts a breakdown largest first', () => {
    const breakdown = new Map([
      ['small', 1],
      ['large', 9],
      ['medium', 5],
    ])
    expect(sortedEntries(breakdown).map(([label]) => label)).toEqual([
      'large',
      'medium',
      'small',
    ])
  })
})

describe('registerRows', () => {
  const rows = registerRows(inventory, lookups)

  it('sorts by the stored department value, then asset ID', () => {
    // "" < "dept-fleet" < "dept-workshop" < "fleet"
    expect(rows.map((row) => row.assetId)).toEqual(['Z-1', 'B-2', 'A-9', 'B-1'])
  })

  it('fills the seven columns', () => {
    expect(rows[1]).toEqual({
      assetId: 'B-2',
      sapId: '100200',
      name: 'Pickup',
      department: 'Fleet',
      status: 'ACTIVE',
      assignedTo: 'Ahmed Khan',
      value: 'QAR 80.0K',
    })
  })

  it('uses dashes for what is missing', () => {
    expect(rows[0]).toMatchObject({
      sapId: '-',
      department: '-',
      status: '-',
      assignedTo: '-',
      value: '-',
    })
  })

  it('truncates long names to 24 characters', () => {
    expect(rows[3]?.name).toBe('Imported pickup with ...')
    expect(rows[3]?.name).toHaveLength(24)
    expect(rows[3]?.assignedTo).toBe('Ahmed')
  })
})

describe('paginate', () => {
  const rows = Array.from({ length: 70 }, (_, index) => index)

  it('puts fewer rows on the first page', () => {
    const pages = paginate(rows, 20, 25)
    expect(pages.map((page) => page.length)).toEqual([20, 25, 25])
    expect(pages[1]?.[0]).toBe(20)
  })

  it('returns no pages for no rows', () => {
    expect(paginate([], 20, 25)).toEqual([])
  })
})

describe('summaryReport', () => {
  const report = summaryReport(inventory, lookups)

  it('totals active and assigned assets', () => {
    expect(report.total).toBe(4)
    expect(report.active).toBe(2)
    expect(report.assigned).toBe(2)
  })

  it('lists every item in the order given, with names for references', () => {
    expect(report.rows.map((row) => row.assetId)).toEqual(['B-2', 'B-1', 'A-9', 'Z-1'])
    expect(report.rows[0]).toEqual({
      assetId: 'B-2',
      name: 'Pickup',
      department: 'Fleet',
      assignedTo: 'Ahmed Khan',
      status: 'active',
    })
    expect(report.rows[3]).toMatchObject({
      department: '-',
      assignedTo: '-',
      status: '-',
    })
  })
})
