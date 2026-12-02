// The calculations behind Analytics and the dashboard charts.
import { describe, expect, it } from 'vitest'

import { parseHistoryEntry } from '@/data/schema/activity'
import { parseItem } from '@/data/schema/item'
import {
  actorLabel,
  actorTallies,
  dailySeries,
  dayKey,
  filterByRange,
  monthKey,
  monthlySeries,
  rangeStart,
  summariseActivity,
  summariseInventory,
  top,
} from '@/features/analytics/compute'
import { formatQar, formatQarCompact } from '@/features/analytics/money'
import { statusColour } from '@/features/analytics/status-colour'
import { computeStats } from '@/features/reports/period'
import { pricedAmount, purchaseValueTotals } from '@/features/reports/value'

const lookups = {
  departments: [
    { id: 'dept-fleet', name: 'Fleet' },
    { id: 'dept-workshop', name: 'Workshop' },
  ],
  categories: [
    { id: 'cat-vehicles', name: 'Vehicles' },
    { id: 'cat-tools', name: 'Tools' },
  ],
  locations: [{ id: 'loc-main', name: 'Main yard' }],
  staff: [{ id: 'staff-ahmed', name: 'Ahmed Khan' }],
}

const item = (id: string, data: Record<string, unknown>) => parseItem(id, data)
const labels = (tallies: { label: string; value: number }[]) =>
  tallies.map((tally) => [tally.label, tally.value])

describe('summariseInventory', () => {
  const items = [
    item('1', {
      categoryId: 'cat-vehicles',
      departmentId: 'dept-fleet',
      status: 'active',
      assignedTo: 'staff-ahmed',
      locationId: 'loc-main',
      purchasePrice: 100_000,
    }),
    // The old Excel import: names where ids belong, a status that is not one,
    // the value under customFields.
    item('2', {
      categoryId: 'vehicles',
      departmentId: 'FLEET',
      status: 'In Use',
      assignedTo: 'Ahmed Khan',
      customFields: { currentValue: 85_000 },
    }),
    item('3', {
      categoryId: 'cat-tools',
      departmentId: 'dept-workshop',
      status: 'available',
      purchasePrice: 2_500,
    }),
    item('4', { status: ' Active ', assignedTo: 'A contractor', purchasePrice: 0 }),
  ]
  const summary = summariseInventory(items, lookups)

  it('counts every asset', () => {
    expect(summary.totalAssets).toBe(4)
  })

  it('groups ids and names for the same record together', () => {
    expect(labels(summary.byDepartment)).toEqual([
      ['Fleet', 2],
      ['Unassigned', 1],
      ['Workshop', 1],
    ])
    expect(labels(summary.byCategory)).toEqual([
      ['Vehicles', 2],
      ['Tools', 1],
      ['Uncategorized', 1],
    ])
  })

  it('normalises statuses and keeps unrecognised ones visible', () => {
    // "available" and " Active " are Active; "In Use" is not a real status.
    expect(
      summary.byStatus.map((status) => [status.key, status.label, status.value]),
    ).toEqual([
      ['active', 'Active', 3],
      ['raw:in use', 'In Use', 1],
    ])
  })

  it('counts an asset with no status as Unknown', () => {
    const only = summariseInventory([item('x', {})], lookups)
    expect(labels(only.byStatus)).toEqual([['Unknown', 1]])
  })

  it('ranks assignees, resolving staff ids and names to the same person', () => {
    expect(labels(summary.byAssignee)).toEqual([
      ['Ahmed Khan', 2],
      ['A contractor', 1],
    ])
  })

  it('counts locations only for assets that have one', () => {
    expect(labels(summary.byLocation)).toEqual([['Main yard', 1]])
  })

  it('sums purchase prices, by department and category', () => {
    expect(summary.totalValue).toBe(102_500)
    // Asset 4's stored price of 0 counts as a price, as in the quarterly PDF;
    // it adds nothing to the charts below.
    expect(summary.valuedAssets).toBe(3)
    expect(labels(summary.valueByDepartment)).toEqual([
      ['Fleet', 100_000],
      ['Workshop', 2_500],
    ])
    expect(labels(summary.valueByCategory)).toEqual([
      ['Vehicles', 100_000],
      ['Tools', 2_500],
    ])
  })

  it('averages over the assets that have a price stored, not over all of them', () => {
    expect(summary.averageValue).toBeCloseTo(102_500 / 3)
    expect(summariseInventory([item('x', {})], lookups).averageValue).toBe(0)
  })

  it('reports current value on its own, never inside total value', () => {
    expect(summary.totalCurrentValue).toBe(85_000)
    expect(summary.currentValuedAssets).toBe(1)
  })

  it('reads a current value stored as text', () => {
    const only = summariseInventory(
      [item('x', { customFields: { currentValue: '1,200' } })],
      lookups,
    )
    expect(only.totalCurrentValue).toBe(1200)
  })

  it('is empty for an empty inventory', () => {
    const empty = summariseInventory([], lookups)
    expect(empty.totalAssets).toBe(0)
    expect(empty.byStatus).toEqual([])
    expect(empty.totalValue).toBe(0)
  })
})

const entry = (id: string, data: Record<string, unknown>) => parseHistoryEntry(id, data)

describe('time ranges', () => {
  const now = new Date(2026, 11, 15, 12, 0, 0)

  it('starts each range the right number of days back', () => {
    expect(rangeStart('7d', now)).toEqual(new Date(2026, 11, 8, 12, 0, 0))
    expect(rangeStart('30d', now)).toEqual(new Date(2026, 10, 15, 12, 0, 0))
    expect(rangeStart('1y', now)).toEqual(new Date(2025, 11, 15, 12, 0, 0))
    expect(rangeStart('all', now)).toBeNull()
  })

  it('keeps entries strictly after the start, and drops undated ones', () => {
    const entries = [
      entry('inside', { timestamp: new Date(2026, 11, 10) }),
      entry('edge', { timestamp: new Date(2026, 11, 8, 12, 0, 0) }),
      entry('before', { timestamp: new Date(2026, 10, 1) }),
      entry('undated', {}),
    ]
    expect(filterByRange(entries, '7d', now).map((e) => e.id)).toEqual(['inside'])
    expect(filterByRange(entries, '90d', now).map((e) => e.id)).toEqual([
      'inside',
      'edge',
      'before',
    ])
    // "All time" keeps everything, undated entries included.
    expect(filterByRange(entries, 'all', now)).toHaveLength(4)
  })
})

describe('summariseActivity', () => {
  const entries = [
    entry('1', {
      action: 'check_out',
      actorId: 'u1',
      timestamp: new Date(2026, 11, 5, 9),
    }),
    entry('2', {
      action: 'check_in',
      actorId: 'u1',
      timestamp: new Date(2026, 11, 5, 17),
    }),
    entry('3', { action: 'update', actorId: 'u2', timestamp: new Date(2026, 11, 6, 8) }),
    entry('4', {
      action: 'check_out',
      actorId: 'u1',
      timestamp: new Date(2026, 10, 30, 8),
    }),
    entry('5', { action: 'update', actorId: 'u3' }),
  ]
  const activity = summariseActivity(entries)

  it('counts dated entries only', () => {
    expect(activity.total).toBe(4)
  })

  it('counts check-ins and check-outs', () => {
    expect(activity.checkOuts).toBe(2)
    expect(activity.checkIns).toBe(1)
  })

  it('buckets by local day and month', () => {
    expect(Object.fromEntries(activity.daily)).toEqual({
      '2026-12-05': 2,
      '2026-12-06': 1,
      '2026-11-30': 1,
    })
    expect(Object.fromEntries(activity.monthly)).toEqual({ '2026-12': 3, '2026-11': 1 })
  })

  it('ranks the people who made changes', () => {
    expect(activity.byActor).toEqual([
      { actorId: 'u1', count: 3 },
      { actorId: 'u2', count: 1 },
    ])
  })
})

describe('chart series', () => {
  it('formats day and month keys with leading zeros', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(monthKey(new Date(2026, 0, 5))).toBe('2026-01')
  })

  it('fills quiet days with zero', () => {
    const daily = new Map([
      ['2026-12-01', 4],
      ['2026-12-03', 1],
    ])
    expect(
      dailySeries(daily, new Date(2026, 10, 30, 15), new Date(2026, 11, 3, 9)),
    ).toEqual([
      { key: '2026-11-30', label: '30 Nov', count: 0 },
      { key: '2026-12-01', label: '1 Dec', count: 4 },
      { key: '2026-12-02', label: '2 Dec', count: 0 },
      { key: '2026-12-03', label: '3 Dec', count: 1 },
    ])
  })

  it('fills quiet months with zero, across a year boundary', () => {
    const monthly = new Map([
      ['2027-01', 2],
      ['2026-11', 5],
    ])
    expect(monthlySeries(monthly)).toEqual([
      { key: '2026-11', label: 'Nov 2026', count: 5 },
      { key: '2026-12', label: 'Dec 2026', count: 0 },
      { key: '2027-01', label: 'Jan 2027', count: 2 },
    ])
    expect(monthlySeries(new Map())).toEqual([])
  })

  it('takes the top of a ranking', () => {
    expect(top([1, 2, 3], 2)).toEqual([1, 2])
    expect(top([1], 5)).toEqual([1])
  })
})

describe('actorLabel', () => {
  const users = [{ id: 'u1', name: 'Aisha Admin' }]
  const staff = [
    { id: 'u1', name: 'Aisha (staff record)' },
    { id: 's2', name: 'Sara Ali' },
  ]

  it('prefers the login profile, then the staff record', () => {
    expect(actorLabel('u1', users, staff)).toBe('Aisha Admin')
    expect(actorLabel('s2', users, staff)).toBe('Sara Ali')
  })

  it('never shows a raw uid for someone it cannot name', () => {
    expect(actorLabel('gone-uid', users, staff)).toBe('Unknown user')
  })

  it('names system and missing actors', () => {
    expect(actorLabel('system', users, staff)).toBe('System')
    expect(actorLabel('  ', users, staff)).toBe('Unknown user')
  })
})

describe('actorTallies', () => {
  const users = [{ id: 'u1', name: 'Aisha Admin' }]
  const staff = [{ id: 's2', name: 'Sara Ali' }]

  it('names the actors and adds everyone unnamed into one row', () => {
    const tallies = actorTallies(
      [
        { actorId: 'gone-1', count: 5 },
        { actorId: 'u1', count: 4 },
        { actorId: 'gone-2', count: 3 },
        { actorId: '', count: 1 },
        { actorId: 's2', count: 1 },
      ],
      users,
      staff,
    )
    expect(tallies).toEqual([
      { key: 'unknown', label: 'Unknown user', value: 9 },
      { key: 'u1', label: 'Aisha Admin', value: 4 },
      { key: 's2', label: 'Sara Ali', value: 1 },
    ])
  })
})

describe('value totals (Analytics and the PDF reports agree)', () => {
  const priced = [
    parseItem('a', { assetId: 'A', purchasePrice: 1_000 }),
    parseItem('b', { assetId: 'B', purchasePrice: 500 }),
    // A stored zero is a price, as in the Flutter quarterly report.
    parseItem('c', { assetId: 'C', purchasePrice: 0 }),
    // Never entered: not a price.
    parseItem('e', { assetId: 'E' }),
  ]

  it('counts every stored price, as the Flutter quarterly report does', () => {
    expect(priced.map(pricedAmount)).toEqual([1_000, 500, 0, null])
    expect(purchaseValueTotals(priced)).toEqual({ total: 1_500, count: 3, average: 500 })
    expect(purchaseValueTotals([])).toEqual({ total: 0, count: 0, average: 0 })
  })

  it('gives the same total and average on Analytics and in the PDFs', () => {
    const analytics = summariseInventory(priced, lookups)
    const report = computeStats(priced, lookups)
    expect(analytics.totalValue).toBe(1_500)
    expect(analytics.valuedAssets).toBe(3)
    expect(analytics.averageValue).toBe(500)
    expect(report.totalValue).toBe(analytics.totalValue)
    expect(report.avgValue).toBe(analytics.averageValue)
  })
})

describe('money', () => {
  it('is always in QAR', () => {
    expect(formatQar(12500)).toBe('QAR 12,500')
    expect(formatQar(0)).toBe('QAR 0')
    expect(formatQar(1234.6)).toBe('QAR 1,235')
  })

  it('shortens large amounts the way the quarterly report does', () => {
    expect(formatQarCompact(950)).toBe('QAR 950')
    expect(formatQarCompact(12_500)).toBe('QAR 12.5K')
    expect(formatQarCompact(3_240_000)).toBe('QAR 3.2M')
  })
})

describe('statusColour', () => {
  it('uses the status chip colour for real statuses only', () => {
    expect(statusColour('maintenance')).toBe('var(--status-maintenance)')
    expect(statusColour('raw:in use')).toBe('var(--chart-4)')
    expect(statusColour('In Use')).toBe('var(--chart-4)')
  })
})
