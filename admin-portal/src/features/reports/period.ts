/**
 * The figures behind the PDF reports. Pure functions, ported from
 * lib/services/quarterly_report_service.dart (`itemsAsOfQuarterEnd`,
 * `_computeStats` and its helpers) so the React and Flutter reports agree
 * figure for figure.
 */
import { resolveRef, type Named } from '@/data/resolve'
import { isAssigned, type InventoryItem } from '@/data/schema/item'
import { isActiveStatus } from '@/lib/item-status'

import { purchaseValueTotals } from './value'

export type Quarter = 1 | 2 | 3 | 4

const QUARTER_MONTHS: Record<Quarter, [string, string, string]> = {
  1: ['January', 'February', 'March'],
  2: ['April', 'May', 'June'],
  3: ['July', 'August', 'September'],
  4: ['October', 'November', 'December'],
}

export function quarterMonths(quarter: Quarter): [string, string, string] {
  return QUARTER_MONTHS[quarter]
}

/** "January - March 2026" */
export function quarterDateRange(quarter: Quarter, year: number): string {
  const months = QUARTER_MONTHS[quarter]
  return `${months[0]} - ${months[2]} ${year}`
}

/** The calendar quarter `date` falls in (device-local time). */
export function quarterOf(date: Date): Quarter {
  return (Math.floor(date.getMonth() / 3) + 1) as Quarter
}

/**
 * Items acquired on or before the last day of `quarter` in `year` (calendar
 * quarters, device-local time).
 *
 * Uses the purchase date, falling back to the record's creation date. Items
 * with neither date are kept, since they cannot be placed in time.
 */
export function itemsAsOfQuarterEnd(
  items: readonly InventoryItem[],
  quarter: Quarter,
  year: number,
): InventoryItem[] {
  // Month index 12 rolls over to January of the following year.
  const nextQuarterStart = new Date(year, quarter * 3, 1)
  return items.filter((item) => {
    const acquired = item.purchaseDate ?? item.createdAt
    return acquired === null || acquired.getTime() < nextQuarterStart.getTime()
  })
}

/** `QAR 950`, `QAR 12.5K`, `QAR 3.2M` */
export function formatQar(value: number): string {
  if (value >= 1_000_000) return `QAR ${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `QAR ${(value / 1_000).toFixed(1)}K`
  return `QAR ${value.toFixed(0)}`
}

/** First letter upper-case, the rest lower-case. */
export function capitalize(text: string): string {
  if (text === '') return text
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
}

/** Cuts to `maxLength` characters, ending in "..." when shortened. */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength - 3)}...`
}

function isGenericType(type: string): boolean {
  const lower = type.toLowerCase()
  return (
    lower === 'other' ||
    lower === 'unspecified' ||
    lower === 'na' ||
    lower.startsWith('n/a')
  )
}

export const OTHER_TYPE = 'Other / Unspecified'
export const MISC_LABEL = 'Other (misc)'

/** A label and how many items carry it. */
export type Breakdown = Map<string, number>

function bump(breakdown: Breakdown, key: string): void {
  breakdown.set(key, (breakdown.get(key) ?? 0) + 1)
}

/** Entries with the largest count first (ties keep first-seen order). */
export function sortedEntries(breakdown: Breakdown): [string, number][] {
  return [...breakdown].sort((a, b) => b[1] - a[1])
}

/**
 * Merges entries whose share of `total` is below `pctThreshold` percent into
 * one "Other (misc)" entry, so a chart is not a long tail of slivers.
 */
export function mergeSmallCategories(
  breakdown: Breakdown,
  total: number,
  pctThreshold = 1,
): Breakdown {
  if (total <= 0 || breakdown.size === 0) return breakdown
  const result: Breakdown = new Map()
  let misc = 0
  for (const [label, count] of breakdown) {
    if ((count / total) * 100 >= pctThreshold) result.set(label, count)
    else misc += count
  }
  if (misc > 0) result.set(MISC_LABEL, misc)
  return result
}

export interface ReportLookups {
  departments: readonly Named[]
  categories: readonly Named[]
  /** Staff as {id, name}, to show a name where an item stores a staff id. */
  staff?: readonly Named[]
}

/** The display name for a stored reference: by id, else by name, else as stored. */
function labelFor(list: readonly Named[], ref: string | null): string {
  const raw = ref ?? ''
  const label = (resolveRef(list, raw)?.name ?? raw).trim()
  return label === '' ? '-' : label
}

export interface ReportStats {
  total: number
  /** Status "active" (or legacy "available"). */
  active: number
  assigned: number
  writtenOff: number
  /** Sum of purchase prices. */
  totalValue: number
  /** Average over the items that have a purchase price. */
  avgValue: number
  departmentCount: number
  categoryCount: number
  statusBreakdown: Breakdown
  departmentBreakdown: Breakdown
  categoryBreakdown: Breakdown
  assetTypeBreakdown: Breakdown
}

export function computeStats(
  items: readonly InventoryItem[],
  lookups: ReportLookups,
): ReportStats {
  const statusBreakdown: Breakdown = new Map()
  const departmentBreakdown: Breakdown = new Map()
  const categoryBreakdown: Breakdown = new Map()
  const assetTypeBreakdown: Breakdown = new Map()
  let active = 0
  let assigned = 0
  let writtenOff = 0

  for (const item of items) {
    bump(statusBreakdown, capitalize((item.status ?? 'Unknown').trim()) || '-')
    bump(departmentBreakdown, labelFor(lookups.departments, item.departmentId))
    bump(categoryBreakdown, labelFor(lookups.categories, item.categoryId))

    const type = (item.assetType ?? item.itemType ?? '').trim()
    bump(assetTypeBreakdown, type === '' || isGenericType(type) ? OTHER_TYPE : type)

    if (isActiveStatus(item.status)) active++
    if (isAssigned(item)) assigned++
    if (item.isWrittenOff === true) writtenOff++
  }

  // The same rule the Analytics page uses for which prices count.
  const value = purchaseValueTotals(items)

  return {
    total: items.length,
    active,
    assigned,
    writtenOff,
    totalValue: value.total,
    avgValue: value.average,
    departmentCount: departmentBreakdown.size,
    categoryCount: categoryBreakdown.size,
    statusBreakdown,
    departmentBreakdown,
    categoryBreakdown,
    assetTypeBreakdown,
  }
}

export interface RegisterRow {
  assetId: string
  /** The SAP asset number finance entered; never a derived value. */
  sapId: string
  name: string
  department: string
  /** Upper-cased, or "-". */
  status: string
  assignedTo: string
  value: string
}

// Dart's String.compareTo orders by UTF-16 code unit, as `<` does here.
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The detailed asset register: one row per item, sorted by department (the
 * stored value, as the Flutter report sorts) and then asset ID.
 */
export function registerRows(
  items: readonly InventoryItem[],
  lookups: ReportLookups,
): RegisterRow[] {
  const sorted = [...items].sort(
    (a, b) =>
      byCodeUnit(a.departmentId, b.departmentId) || byCodeUnit(a.assetId, b.assetId),
  )

  return sorted.map((item) => {
    const sapNumber = (item.assetNumber ?? '').trim()
    const assignee =
      item.assignedTo === null
        ? '-'
        : (resolveRef(lookups.staff ?? [], item.assignedTo)?.name ?? item.assignedTo)
    return {
      assetId: item.assetId,
      sapId: sapNumber === '' ? '-' : sapNumber,
      name: truncate(item.name, 24),
      department: truncate(labelFor(lookups.departments, item.departmentId), 20),
      status: (item.status ?? '-').toUpperCase(),
      assignedTo: truncate(assignee, 16),
      value: item.purchasePrice === null ? '-' : formatQar(item.purchasePrice),
    }
  })
}

/** Splits rows into pages: `first` rows on the first page, `rest` on the others. */
export function paginate<T>(rows: readonly T[], first: number, rest: number): T[][] {
  const pages: T[][] = []
  let offset = 0
  while (offset < rows.length) {
    const size = pages.length === 0 ? first : rest
    pages.push(rows.slice(offset, offset + size))
    offset += size
  }
  return pages
}

export interface SummaryRow {
  assetId: string
  name: string
  department: string
  assignedTo: string
  status: string
}

export interface SummaryReport {
  total: number
  active: number
  assigned: number
  rows: SummaryRow[]
}

/**
 * The "Inventory Summary" report (lib/services/asset_report_service.dart):
 * three totals and a five-column table, in the order given.
 */
export function summaryReport(
  items: readonly InventoryItem[],
  lookups: ReportLookups,
): SummaryReport {
  return {
    total: items.length,
    active: items.filter((item) => isActiveStatus(item.status)).length,
    assigned: items.filter(isAssigned).length,
    rows: items.map((item) => ({
      assetId: item.assetId,
      name: item.name,
      department: labelFor(lookups.departments, item.departmentId),
      assignedTo:
        item.assignedTo === null
          ? '-'
          : (resolveRef(lookups.staff ?? [], item.assignedTo)?.name ?? item.assignedTo),
      status: item.status ?? '-',
    })),
  }
}
