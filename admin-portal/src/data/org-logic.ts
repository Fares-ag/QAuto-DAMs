/**
 * Questions about the organisation data that the pages need answered before
 * they let something be renamed or deleted, and the data-quality checks for
 * Data Audit. Pure functions, unit-tested.
 */
import { isKnownStatus, normalizeStatus } from '@/lib/item-status'

import { isLooseRef, resolveRef, type Named } from './resolve'
import type { InventoryItem } from './schema/item'

/** A name is taken when another record has it, ignoring case and spacing. */
export function nameTaken(
  list: readonly Named[],
  name: string,
  exceptId: string | null,
): Named | null {
  const key = name.trim().toLowerCase()
  if (key === '') return null
  return (
    list.find(
      (entry) => entry.id !== exceptId && entry.name.trim().toLowerCase() === key,
    ) ?? null
  )
}

/**
 * How many records point at `target` through `refOf`, by id or by name.
 * `list` is the collection `target` belongs to.
 */
export function countReferences<T>(
  records: readonly T[],
  refOf: (record: T) => string | null | undefined,
  list: readonly Named[],
  target: Named,
): number {
  let count = 0
  for (const record of records) {
    if (resolveRef(list, refOf(record))?.id === target.id) count++
  }
  return count
}

/**
 * The ids of the records that point at `target` by its *name* instead of its
 * id. Renaming `target` would orphan them, so they are re-pointed at the id
 * first.
 */
export function looseReferenceIds<T extends { id: string }>(
  records: readonly T[],
  refOf: (record: T) => string | null | undefined,
  list: readonly Named[],
  target: Named,
): string[] {
  const ids: string[] = []
  for (const record of records) {
    const ref = refOf(record)
    if (isLooseRef(list, ref) && resolveRef(list, ref)?.id === target.id) {
      ids.push(record.id)
    }
  }
  return ids
}

/**
 * How many people point at `target`. A person with both a sign-in account and
 * a staff record (same id) counts once.
 */
export function countPeople<T extends { id: string }>(
  groups: readonly (readonly T[])[],
  refOf: (record: T) => string | null | undefined,
  list: readonly Named[],
  target: Named,
): number {
  const ids = new Set<string>()
  for (const records of groups) {
    for (const record of records) {
      if (resolveRef(list, refOf(record))?.id === target.id) ids.add(record.id)
    }
  }
  return ids.size
}

/** Whether everything a "still in use?" check reads has loaded. */
export function usageStatus(
  ...states: readonly { status: 'idle' | 'loading' | 'ready' | 'error' }[]
): 'loading' | 'error' | 'ready' {
  if (states.some((state) => state.status === 'error')) return 'error'
  if (states.some((state) => state.status !== 'ready')) return 'loading'
  return 'ready'
}

export interface QualityFinding {
  id: string
  title: string
  /** Why it matters and how to fix it. */
  detail: string
  count: number
  /** A few asset IDs to look at. */
  examples: string[]
}

const MAX_EXAMPLES = 5

/**
 * What is wrong with the asset data, in terms an admin can act on. Returns
 * only the checks that found something.
 */
export function assetQualityFindings(input: {
  items: readonly InventoryItem[]
  departments: readonly Named[]
  categories: readonly Named[]
  locations: readonly Named[]
}): QualityFinding[] {
  const { items, departments, categories, locations } = input

  const collect = (
    id: string,
    title: string,
    detail: string,
    matches: (item: InventoryItem) => boolean,
  ): QualityFinding => {
    const hits = items.filter(matches)
    return {
      id,
      title,
      detail,
      count: hits.length,
      examples: hits.slice(0, MAX_EXAMPLES).map((item) => item.assetId),
    }
  }

  const seen = new Map<string, number>()
  for (const item of items) {
    const key = item.assetId.trim().toLowerCase()
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }

  // Counted per ID, not per asset: one ID on two assets is one problem.
  const duplicated = new Map<string, string>()
  for (const item of items) {
    const key = item.assetId.trim().toLowerCase()
    if ((seen.get(key) ?? 0) > 1 && !duplicated.has(key))
      duplicated.set(key, item.assetId)
  }

  const findings = [
    {
      id: 'duplicate-asset-id',
      title: 'Asset IDs used more than once',
      detail:
        'Two assets share an ID, so a scanned label or a search can open the wrong one. Give one of them a new ID.',
      count: duplicated.size,
      examples: [...duplicated.values()].slice(0, MAX_EXAMPLES),
    },
    collect(
      'missing-name',
      'Assets with no name',
      'They show under their document ID. The Operator app’s list leaves them out entirely.',
      (item) => item.name === item.id,
    ),
    collect(
      'missing-asset-id',
      'Assets with no asset ID',
      'They show under their document ID and cannot be found by an asset number.',
      (item) => item.assetId === item.id,
    ),
    collect(
      'unrecognised-status',
      'Statuses that are not a real status',
      'Values such as “In Use” from the old Excel import. Filters and reports cannot group them. Edit the asset and pick a status.',
      (item) => {
        const raw = item.status?.trim() ?? ''
        return raw === '' || !isKnownStatus(normalizeStatus(raw))
      },
    ),
    collect(
      'missing-department',
      'Assets with no department',
      'They are left out of department reports.',
      (item) => item.departmentId.trim() === '',
    ),
    collect(
      'unknown-department',
      'Departments that do not exist',
      'The asset points at a department that was deleted or never created.',
      (item) =>
        item.departmentId.trim() !== '' &&
        resolveRef(departments, item.departmentId) === null,
    ),
    collect(
      'department-by-name',
      'Departments stored by name instead of by record',
      'They still display correctly, but renaming the department would orphan them. Re-save the asset with the department selected.',
      (item) =>
        isLooseRef(departments, item.departmentId) &&
        resolveRef(departments, item.departmentId) !== null,
    ),
    collect(
      'unknown-category',
      'Categories that do not exist',
      'The asset points at a category that was deleted or never created.',
      (item) =>
        item.categoryId.trim() !== '' && resolveRef(categories, item.categoryId) === null,
    ),
    collect(
      'category-by-name',
      'Categories stored by name instead of by record',
      'They still display correctly, but renaming the category would orphan them.',
      (item) =>
        isLooseRef(categories, item.categoryId) &&
        resolveRef(categories, item.categoryId) !== null,
    ),
    collect(
      'unknown-location',
      'Locations that do not exist',
      'The asset points at a location that was deleted or never created.',
      (item) =>
        (item.locationId?.trim() ?? '') !== '' &&
        resolveRef(locations, item.locationId) === null,
    ),
  ]

  return findings.filter((finding) => finding.count > 0)
}
