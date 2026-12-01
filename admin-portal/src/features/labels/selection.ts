/**
 * Which assets a label job covers. Pure, so the rules are testable.
 */
import { resolveRef, type Named } from '@/data/resolve'
import type { InventoryItem } from '@/data/schema/item'

/** The `ids` URL parameter: comma-separated document ids, no blanks or repeats. */
export function parseIdList(text: string | undefined): string[] {
  if (text === undefined) return []
  const ids: string[] = []
  for (const part of text.split(',')) {
    const id = part.trim()
    if (id !== '' && !ids.includes(id)) ids.push(id)
  }
  return ids
}

export interface LabelFilter {
  /** When not empty, exactly these assets, in this order. Other filters are ignored. */
  ids: readonly string[]
  /** A department id, or null for every department. */
  departmentId: string | null
  /** Free text matched against asset ID and name. */
  query: string
}

/**
 * The assets to offer for printing.
 *
 * With a list of ids (the asset list's "Print labels" action) it is those
 * assets, in the order given; ids that no longer exist are dropped.
 * Otherwise it is every asset in the chosen department (matched by id or by
 * name, since older rows store the department's name) that matches the
 * search, ordered by name then asset ID, the order the Flutter app prints in.
 */
export function labelCandidates(
  items: readonly InventoryItem[],
  departments: readonly Named[],
  filter: LabelFilter,
): InventoryItem[] {
  if (filter.ids.length > 0) {
    const byId = new Map(items.map((item) => [item.id, item]))
    return filter.ids.flatMap((id) => byId.get(id) ?? [])
  }

  const needle = filter.query.trim().toLowerCase()
  return items
    .filter((item) => {
      if (
        filter.departmentId !== null &&
        resolveRef(departments, item.departmentId)?.id !== filter.departmentId
      ) {
        return false
      }
      if (needle === '') return true
      return (
        item.assetId.toLowerCase().includes(needle) ||
        item.name.toLowerCase().includes(needle)
      )
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.assetId.localeCompare(b.assetId, undefined, { numeric: true }),
    )
}
