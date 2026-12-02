/**
 * One-off reads for the dashboard and Analytics: history by date range and
 * the open-issue count. `history` and `issues` are too large and too
 * append-only to keep live for the session like the item list, so these are
 * fetched on demand through TanStack Query.
 */
import { queryOptions } from '@tanstack/react-query'
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type QueryConstraint,
} from 'firebase/firestore'

import { parseHistoryEntry, type HistoryEntry } from '@/data/schema/activity'
import { db } from '@/lib/firebase'

import { rangeStart, type TimeRange } from './compute'

/**
 * The most history rows one page will read. A range that holds more than
 * this is cut to the newest rows and the page says so, rather than quietly
 * downloading without bound.
 */
export const HISTORY_FETCH_LIMIT = 20_000

export interface HistoryFetch {
  /** Newest first. */
  entries: HistoryEntry[]
  /** True when the range holds more rows than HISTORY_FETCH_LIMIT. */
  truncated: boolean
  /** The start of the range that was read; null for all time. */
  since: Date | null
}

/** Every history entry since `since` (all of them when null), newest first. */
export async function fetchHistorySince(since: Date | null): Promise<HistoryFetch> {
  const constraints: QueryConstraint[] = []
  if (since !== null) constraints.push(where('timestamp', '>', Timestamp.fromDate(since)))
  constraints.push(orderBy('timestamp', 'desc'), limit(HISTORY_FETCH_LIMIT + 1))

  const snapshot = await getDocs(query(collection(db, 'history'), ...constraints))
  const entries = snapshot.docs.map((doc) => parseHistoryEntry(doc.id, doc.data()))
  const truncated = entries.length > HISTORY_FETCH_LIMIT
  return {
    entries: truncated ? entries.slice(0, HISTORY_FETCH_LIMIT) : entries,
    truncated,
    since,
  }
}

/** History for one of the Analytics time ranges, ending now. */
export function historyRangeQuery(range: TimeRange) {
  return queryOptions({
    queryKey: ['history', 'range', range],
    queryFn: () => fetchHistorySince(rangeStart(range, new Date())),
    staleTime: 60_000,
  })
}

/** The newest history entries, for "recent activity". */
export function recentHistoryQuery(count: number) {
  return queryOptions({
    queryKey: ['history', 'recent', count],
    queryFn: async () => {
      const snapshot = await getDocs(
        query(collection(db, 'history'), orderBy('timestamp', 'desc'), limit(count)),
      )
      return snapshot.docs.map((doc) => parseHistoryEntry(doc.id, doc.data()))
    },
    staleTime: 30_000,
  })
}

/**
 * How many issues are not closed, counted by the server. (The Flutter
 * dashboard loads at most 30 issues and shows that as the count.)
 *
 * Counted as "all, minus the closed ones": a `status != 'closed'` query
 * leaves out every issue that has no `status` field at all, and those are
 * open.
 */
export const openIssuesCountQuery = queryOptions({
  queryKey: ['issues', 'open-count'],
  queryFn: async () => {
    const issues = collection(db, 'issues')
    const [all, closed] = await Promise.all([
      getCountFromServer(issues),
      getCountFromServer(query(issues, where('status', '==', 'closed'))),
    ])
    return Math.max(0, all.data().count - closed.data().count)
  },
  staleTime: 60_000,
})
