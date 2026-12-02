/**
 * The numbers behind the Analytics page and the dashboard charts.
 *
 * Ported from _loadAnalyticsData in lib/screens/admin/analytics_screen.dart,
 * with the fixes the portal plan calls for: references are grouped by the
 * record they point at (id or name) instead of by raw stored text, statuses
 * are normalised, and the average value is taken over the assets that have a
 * value rather than over all of them. Pure functions, unit-tested.
 */
import { resolveRef, type Named } from '@/data/resolve'
import type { HistoryEntry } from '@/data/schema/activity'
import { isAssigned, type InventoryItem } from '@/data/schema/item'
import { numberFromUnknown } from '@/data/schema/lenient'
import { pricedAmount, purchaseValueTotals } from '@/features/reports/value'
import { isKnownStatus, normalizeStatus, statusLabel } from '@/lib/item-status'

export const TIME_RANGES = ['7d', '30d', '90d', '1y', 'all'] as const
export type TimeRange = (typeof TIME_RANGES)[number]

export const TIME_RANGE_LABELS: Record<TimeRange, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
  '1y': '1 year',
  all: 'All time',
}

const RANGE_DAYS: Record<Exclude<TimeRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '1y': 365,
}

const DAY_MS = 24 * 60 * 60 * 1000

/** The earliest moment the range covers, or null for "all time". */
export function rangeStart(range: TimeRange, now: Date): Date | null {
  return range === 'all' ? null : new Date(now.getTime() - RANGE_DAYS[range] * DAY_MS)
}

/** History entries inside the range. Entries without a timestamp never are. */
export function filterByRange(
  entries: readonly HistoryEntry[],
  range: TimeRange,
  now: Date,
): HistoryEntry[] {
  const start = rangeStart(range, now)
  if (start === null) return [...entries]
  return entries.filter((entry) => entry.timestamp !== null && entry.timestamp > start)
}

const pad = (value: number) => String(value).padStart(2, '0')

/** "2026-12-05" in local time. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** "2026-12" in local time. */
export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

/** A labelled number: one bar, one slice, one row of a ranking. */
export interface Tally {
  /** Stable identity for the group (not shown). */
  key: string
  label: string
  value: number
}

function byValueThenLabel(a: Tally, b: Tally): number {
  return b.value - a.value || a.label.localeCompare(b.label)
}

class TallyMap {
  private readonly entries = new Map<string, Tally>()

  add(key: string, label: string, amount = 1): void {
    const entry = this.entries.get(key)
    if (entry) entry.value += amount
    else this.entries.set(key, { key, label, value: amount })
  }

  sorted(): Tally[] {
    return [...this.entries.values()].sort(byValueThenLabel)
  }
}

/** Groups a stored reference by the record it resolves to, else by its text. */
function referenceGroup(
  list: readonly Named[],
  ref: string | null,
  emptyLabel: string,
): { key: string; label: string } {
  const value = ref?.trim() ?? ''
  if (value === '') return { key: 'none', label: emptyLabel }
  const record = resolveRef(list, value)
  return record
    ? { key: `id:${record.id}`, label: record.name }
    : { key: `raw:${value.toLowerCase()}`, label: value }
}

function statusGroup(status: string | null): { key: string; label: string } {
  const normalized = normalizeStatus(status)
  if (normalized === '') return { key: 'unknown', label: 'Unknown' }
  return isKnownStatus(normalized)
    ? { key: normalized, label: statusLabel(normalized) }
    : { key: `raw:${normalized}`, label: status?.trim() ?? normalized }
}

export interface InventoryLookups {
  departments: readonly Named[]
  categories: readonly Named[]
  locations: readonly Named[]
  /** Staff as id + display name; `assignedTo` is a staff id or free text. */
  staff: readonly Named[]
}

export interface InventorySummary {
  totalAssets: number
  byCategory: Tally[]
  byDepartment: Tally[]
  /** `key` is the normalised status for real statuses. */
  byStatus: Tally[]
  /** Assigned assets only. */
  byAssignee: Tally[]
  /** Assets with a location only. */
  byLocation: Tally[]
  /** Sum of purchase prices, per department / category. */
  valueByDepartment: Tally[]
  valueByCategory: Tally[]
  /** Sum of every stored purchase price. */
  totalValue: number
  /** How many assets have a purchase price stored. */
  valuedAssets: number
  /** totalValue ÷ valuedAssets (0 when nothing has a price). */
  averageValue: number
  /**
   * Sum of `customFields.currentValue` (what finance and the Excel import
   * record as today's worth). Reported on its own, never added to totalValue.
   */
  totalCurrentValue: number
  currentValuedAssets: number
}

/** Counts and values over the whole inventory. */
export function summariseInventory(
  items: readonly InventoryItem[],
  lookups: InventoryLookups,
): InventorySummary {
  const byCategory = new TallyMap()
  const byDepartment = new TallyMap()
  const byStatus = new TallyMap()
  const byAssignee = new TallyMap()
  const byLocation = new TallyMap()
  const valueByDepartment = new TallyMap()
  const valueByCategory = new TallyMap()

  let totalCurrentValue = 0
  let currentValuedAssets = 0

  for (const item of items) {
    const category = referenceGroup(lookups.categories, item.categoryId, 'Uncategorized')
    const department = referenceGroup(
      lookups.departments,
      item.departmentId,
      'Unassigned',
    )
    const status = statusGroup(item.status)

    byCategory.add(category.key, category.label)
    byDepartment.add(department.key, department.label)
    byStatus.add(status.key, status.label)

    if (isAssigned(item)) {
      const assignee = referenceGroup(lookups.staff, item.assignedTo, '')
      byAssignee.add(assignee.key, assignee.label)
    }
    if (item.locationId !== null && item.locationId.trim() !== '') {
      const location = referenceGroup(lookups.locations, item.locationId, '')
      byLocation.add(location.key, location.label)
    }

    // The same rule the PDF reports use for which prices count.
    const price = pricedAmount(item)
    // A price of zero counts towards the average but adds no bar to a chart.
    if (price !== null && price !== 0) {
      valueByDepartment.add(department.key, department.label, price)
      valueByCategory.add(category.key, category.label, price)
    }

    const currentValue = numberFromUnknown(item.customFields?.currentValue) ?? 0
    if (currentValue > 0) {
      totalCurrentValue += currentValue
      currentValuedAssets++
    }
  }

  const value = purchaseValueTotals(items)

  return {
    totalAssets: items.length,
    byCategory: byCategory.sorted(),
    byDepartment: byDepartment.sorted(),
    byStatus: byStatus.sorted(),
    byAssignee: byAssignee.sorted(),
    byLocation: byLocation.sorted(),
    valueByDepartment: valueByDepartment.sorted(),
    valueByCategory: valueByCategory.sorted(),
    totalValue: value.total,
    valuedAssets: value.count,
    averageValue: value.average,
    totalCurrentValue,
    currentValuedAssets,
  }
}

export interface ActivitySummary {
  /** Entries counted (those with a timestamp). */
  total: number
  checkIns: number
  checkOuts: number
  /** Entries per local day, keyed "yyyy-MM-dd". */
  daily: Map<string, number>
  /** Entries per local month, keyed "yyyy-MM". */
  monthly: Map<string, number>
  /** Entries per actor uid, busiest first. */
  byActor: { actorId: string; count: number }[]
}

/** Activity over a set of history entries (already limited to the range). */
export function summariseActivity(entries: readonly HistoryEntry[]): ActivitySummary {
  const daily = new Map<string, number>()
  const monthly = new Map<string, number>()
  const actors = new Map<string, number>()
  let total = 0
  let checkIns = 0
  let checkOuts = 0

  for (const entry of entries) {
    if (entry.timestamp === null) continue
    total++
    const day = dayKey(entry.timestamp)
    const month = monthKey(entry.timestamp)
    daily.set(day, (daily.get(day) ?? 0) + 1)
    monthly.set(month, (monthly.get(month) ?? 0) + 1)
    if (entry.action === 'check_in') checkIns++
    else if (entry.action === 'check_out') checkOuts++
    actors.set(entry.actorId, (actors.get(entry.actorId) ?? 0) + 1)
  }

  const byActor = [...actors]
    .map(([actorId, count]) => ({ actorId, count }))
    .sort((a, b) => b.count - a.count || a.actorId.localeCompare(b.actorId))

  return { total, checkIns, checkOuts, daily, monthly, byActor }
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export interface SeriesPoint {
  key: string
  /** Axis label, e.g. "5 Dec" or "Dec 2026". */
  label: string
  count: number
}

/**
 * One point per calendar day from `from` to `to` inclusive, zero-filled, so a
 * quiet day shows as a dip instead of being missing from the chart.
 */
export function dailySeries(
  daily: ReadonlyMap<string, number>,
  from: Date,
  to: Date,
): SeriesPoint[] {
  const points: SeriesPoint[] = []
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const last = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  while (cursor <= last) {
    const key = dayKey(cursor)
    points.push({
      key,
      label: `${cursor.getDate()} ${MONTHS[cursor.getMonth()]}`,
      count: daily.get(key) ?? 0,
    })
    cursor.setDate(cursor.getDate() + 1)
  }
  return points
}

/** One point per month from the first month with activity to the last, zero-filled. */
export function monthlySeries(monthly: ReadonlyMap<string, number>): SeriesPoint[] {
  const keys = [...monthly.keys()].sort()
  const first = keys[0]
  const last = keys.at(-1)
  if (first === undefined || last === undefined) return []

  const points: SeriesPoint[] = []
  let year = Number(first.slice(0, 4))
  let month = Number(first.slice(5, 7))
  for (;;) {
    const key = `${year}-${pad(month)}`
    points.push({
      key,
      label: `${MONTHS[month - 1]} ${year}`,
      count: monthly.get(key) ?? 0,
    })
    if (key === last) break
    month++
    if (month > 12) {
      month = 1
      year++
    }
  }
  return points
}

/** The first `count` entries of a ranking. */
export function top<T>(ranked: readonly T[], count: number): T[] {
  return ranked.slice(0, count)
}

/** What an actor nobody can name is called, here and in an asset's History. */
export const UNKNOWN_ACTOR = 'Unknown user'

/**
 * The name to show for a history actor: their login profile, else their staff
 * record. An account that no longer has either, and an entry logged without
 * an actor, read "Unknown user" (never the raw uid, which tells an admin
 * nothing).
 */
export function actorLabel(
  actorId: string,
  users: readonly Named[],
  staff: readonly Named[],
): string {
  const id = actorId.trim()
  if (id === '') return UNKNOWN_ACTOR
  if (id === 'system') return 'System'
  const byId = (list: readonly Named[]) => list.find((entry) => entry.id === id)?.name
  return byId(users) ?? byId(staff) ?? UNKNOWN_ACTOR
}

/**
 * The busiest actors as a ranking with names. Everyone who cannot be named is
 * added up into one "Unknown user" row instead of one row per stray uid.
 */
export function actorTallies(
  byActor: readonly { actorId: string; count: number }[],
  users: readonly Named[],
  staff: readonly Named[],
): Tally[] {
  const tallies = new TallyMap()
  for (const actor of byActor) {
    const label = actorLabel(actor.actorId, users, staff)
    const key = label === UNKNOWN_ACTOR ? 'unknown' : actor.actorId.trim()
    tallies.add(key, label, actor.count)
  }
  return tallies.sorted()
}
