/**
 * Turning the ids stored on a document into the thing they point at.
 *
 * Items reference departments, categories and locations by document id, but
 * older and imported rows hold the *name* instead (the Excel import writes
 * `departmentId: "fleet"`). Every lookup therefore matches the id first and
 * falls back to a case-insensitive name match, as the Flutter list screens do.
 */

export interface Named {
  id: string
  name: string
}

interface Index<T> {
  byId: Map<string, T>
  byName: Map<string, T>
}

// One index per list instance; live collections hand out a new array only
// when their data changes, so this is rebuilt only then.
const indexes = new WeakMap<readonly Named[], Index<Named>>()

function indexFor<T extends Named>(list: readonly T[]): Index<T> {
  let index = indexes.get(list) as Index<T> | undefined
  if (index === undefined) {
    index = { byId: new Map(), byName: new Map() }
    for (const entry of list) {
      index.byId.set(entry.id, entry)
      const key = entry.name.trim().toLowerCase()
      // First one wins when two entries share a name.
      if (key !== '' && !index.byName.has(key)) index.byName.set(key, entry)
    }
    indexes.set(list, index)
  }
  return index
}

/** The entry a stored reference points at: by id, else by name. */
export function resolveRef<T extends Named>(
  list: readonly T[],
  ref: string | null | undefined,
): T | null {
  if (ref == null) return null
  const value = ref.trim()
  if (value === '') return null
  const index = indexFor(list)
  return index.byId.get(value) ?? index.byName.get(value.toLowerCase()) ?? null
}

/**
 * The name to show for a stored reference. Falls back to the raw value, so a
 * reference to something deleted is still visible rather than blank.
 */
export function refLabel(
  list: readonly Named[],
  ref: string | null | undefined,
  empty = '—',
): string {
  const value = ref?.trim() ?? ''
  if (value === '') return empty
  return resolveRef(list, value)?.name ?? value
}

/** True when the reference is a name (or something unknown), not a document id. */
export function isLooseRef(
  list: readonly Named[],
  ref: string | null | undefined,
): boolean {
  const value = ref?.trim() ?? ''
  if (value === '') return false
  return !indexFor(list).byId.has(value)
}

/** True when `ref` points at `target`, by id or by name. */
export function refMatches(
  list: readonly Named[],
  ref: string | null | undefined,
  target: Named,
): boolean {
  return resolveRef(list, ref)?.id === target.id
}
