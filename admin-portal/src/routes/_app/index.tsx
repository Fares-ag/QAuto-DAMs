import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  BoxesIcon,
  Building2Icon,
  CircleAlertIcon,
  ClipboardCheckIcon,
  IdCardIcon,
  QrCodeIcon,
  UserCheckIcon,
  UserXIcon,
} from 'lucide-react'
import { lazy, Suspense, useMemo, type ReactNode } from 'react'

import { useAdmin } from '@/auth/use-auth'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { StatTile } from '@/components/stat-tile'
import { StatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { itemsCollection, useDepartments, useItems, useStaff } from '@/data/collections'
import { historySubtitle, historyTitle, type HistoryEntry } from '@/data/schema/activity'
import { isAssigned, isTagged, type InventoryItem } from '@/data/schema/item'
import { BarList } from '@/features/analytics/bar-list'
import {
  actorLabel,
  dailySeries,
  summariseActivity,
  summariseInventory,
  top,
  type Tally,
} from '@/features/analytics/compute'
import {
  historyRangeQuery,
  openIssuesCountQuery,
  recentHistoryQuery,
} from '@/features/analytics/history'
import { useInventoryLookups } from '@/features/analytics/use-lookups'
import { formatCount, formatDateTime } from '@/lib/format'
import {
  ALL_STATUSES,
  isKnownStatus,
  ItemStatus,
  normalizeStatus,
} from '@/lib/item-status'

// The charting library is large; the figures above do not wait for it.
const StatusDonut = lazy(() =>
  import('@/features/analytics/charts').then((charts) => ({
    default: charts.StatusDonut,
  })),
)
const ActivityLineChart = lazy(() =>
  import('@/features/analytics/charts').then((charts) => ({
    default: charts.ActivityLineChart,
  })),
)

export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
})

const RECENT_COUNT = 10

interface AssetSummary {
  total: number
  assigned: number
  unassigned: number
  tagged: number
  pending: number
  /** Count per status, in display order, then any unrecognised values. */
  byStatus: { status: string; count: number }[]
}

function summarise(items: readonly InventoryItem[]): AssetSummary {
  let assigned = 0
  let tagged = 0
  const counts = new Map<string, number>()

  for (const item of items) {
    if (isAssigned(item)) assigned++
    if (isTagged(item)) tagged++
    // Unrecognised values keep their stored spelling so they can be spotted.
    const normalized = normalizeStatus(item.status)
    const key = isKnownStatus(normalized) ? normalized : (item.status?.trim() ?? '')
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const known = ALL_STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }))
  const other = [...counts]
    .filter(([status]) => !isKnownStatus(status))
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count)

  return {
    total: items.length,
    assigned,
    unassigned: items.length - assigned,
    tagged,
    pending: counts.get(ItemStatus.pending) ?? 0,
    byStatus: [...known, ...other].filter((entry) => entry.count > 0),
  }
}

function share(part: number, whole: number): string {
  if (whole === 0) return 'No assets yet'
  return `${Math.round((part / whole) * 100)}% of all assets`
}

function Card({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: ReactNode
}) {
  const id = `card-${title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`
  return (
    <section
      aria-labelledby={id}
      className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
    >
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {note ? <p className="text-muted-foreground mt-0.5 text-xs">{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Rows({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: count }, (_, row) => (
        <Skeleton key={row} className="h-6 w-full" />
      ))}
    </div>
  )
}

function DashboardPage() {
  const admin = useAdmin()
  const items = useItems()
  const departments = useDepartments()
  const staff = useStaff()
  const { lookups, users } = useInventoryLookups()

  const openIssues = useQuery(openIssuesCountQuery)
  const week = useQuery(historyRangeQuery('7d'))
  const recent = useQuery(recentHistoryQuery(RECENT_COUNT))

  const summary = useMemo(() => summarise(items.data), [items.data])
  const inventory = useMemo(
    () => summariseInventory(items.data, lookups),
    [items.data, lookups],
  )
  const statusSlices = useMemo<Tally[]>(
    () =>
      summary.byStatus.map(({ status, count }) => ({
        key: status,
        label: status,
        value: count,
      })),
    [summary.byStatus],
  )
  const weekSeries = useMemo(() => {
    if (!week.data?.since) return null
    return dailySeries(
      summariseActivity(week.data.entries).daily,
      week.data.since,
      new Date(),
    )
  }, [week.data])
  const itemNames = useMemo(
    () => new Map(items.data.map((item) => [item.id, item.name])),
    [items.data],
  )

  const itemsReady = items.status === 'ready'
  const firstName = admin.displayName.split(/\s+/)[0] ?? admin.displayName

  const describeRecent = (entry: HistoryEntry) => {
    const metadataName = entry.metadata?.name
    const subject =
      itemNames.get(entry.itemId) ??
      (typeof metadataName === 'string' && metadataName !== '' ? metadataName : null)
    const actor = actorLabel(entry.actorId, users, lookups.staff)
    const detail = historySubtitle(entry)
    return { subject, actor, detail }
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Welcome back, ${firstName}. Here is the inventory right now.`}
      />

      {items.status === 'error' ? (
        <LoadError
          what="the assets"
          message={items.error?.message}
          onRetry={() => itemsCollection.retry()}
        />
      ) : null}

      <section
        aria-label="Key figures"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatTile
          label="Total assets"
          icon={BoxesIcon}
          value={itemsReady ? summary.total : null}
        />
        <StatTile
          label="Assigned"
          icon={UserCheckIcon}
          value={itemsReady ? summary.assigned : null}
          hint={itemsReady ? share(summary.assigned, summary.total) : undefined}
        />
        <StatTile
          label="Unassigned"
          icon={UserXIcon}
          value={itemsReady ? summary.unassigned : null}
          hint={itemsReady ? share(summary.unassigned, summary.total) : undefined}
        />
        <StatTile
          label="Tagged with QR"
          icon={QrCodeIcon}
          value={itemsReady ? summary.tagged : null}
          hint={itemsReady ? share(summary.tagged, summary.total) : undefined}
        />
        <StatTile
          label="Pending approval"
          icon={ClipboardCheckIcon}
          value={itemsReady ? summary.pending : null}
          hint={
            itemsReady && summary.pending > 0 ? (
              <Link
                to="/assets"
                search={{ status: ItemStatus.pending }}
                className="hover:text-foreground underline underline-offset-4"
              >
                Review pending assets
              </Link>
            ) : undefined
          }
        />
        {openIssues.isError && openIssues.data === undefined ? (
          // The count failed: say so once, without a skeleton that never ends.
          <div
            role="group"
            aria-label="Open issues"
            className="bg-card flex flex-col gap-3 rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <div className="text-muted-foreground flex items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-wide uppercase">Open issues</p>
              <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
            </div>
            <p
              data-value
              className="text-muted-foreground text-3xl leading-9 font-extrabold tracking-tight"
            >
              —
            </p>
            <p className="text-muted-foreground text-xs">
              Could not load the count.{' '}
              <button
                type="button"
                className="hover:text-foreground underline underline-offset-4"
                onClick={() => void openIssues.refetch()}
              >
                Try again
              </button>
            </p>
          </div>
        ) : (
          <StatTile
            label="Open issues"
            icon={CircleAlertIcon}
            value={openIssues.data ?? null}
          />
        )}
        <StatTile
          label="Staff"
          icon={IdCardIcon}
          value={staff.status === 'ready' ? staff.data.length : null}
        />
        <StatTile
          label="Departments"
          icon={Building2Icon}
          value={departments.status === 'ready' ? departments.data.length : null}
        />
      </section>

      <section
        aria-labelledby="by-status"
        className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
      >
        <h2 id="by-status" className="text-base font-semibold">
          Assets by status
        </h2>
        {!itemsReady ? (
          <div className="mt-4">
            <Rows />
          </div>
        ) : summary.byStatus.length === 0 ? (
          <p className="text-muted-foreground mt-4 text-sm">No assets yet.</p>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-4">
            <Suspense fallback={<Skeleton className="size-[168px] rounded-full" />}>
              <StatusDonut data={statusSlices} />
            </Suspense>
            <ul className="flex min-w-64 flex-1 flex-col gap-3">
              {summary.byStatus.map(({ status, count }) => (
                <li
                  key={status}
                  className="grid grid-cols-[9rem_1fr_4rem] items-center gap-3"
                >
                  <span>
                    <StatusBadge status={status} />
                  </span>
                  <span className="bg-muted h-2 overflow-hidden rounded-full" aria-hidden>
                    <span
                      className="bg-primary block h-full rounded-full"
                      style={{ width: `${(count / summary.total) * 100}%` }}
                    />
                  </span>
                  <span className="text-right text-sm font-semibold tabular-nums">
                    {formatCount(count)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Assets by department" note="The eight largest">
          {!itemsReady ? (
            <Rows />
          ) : (
            <BarList
              label="Assets by department"
              items={top(inventory.byDepartment, 8)}
              empty="No assets yet."
            />
          )}
        </Card>

        <Card title="Top categories" note="The five largest">
          {!itemsReady ? (
            <Rows />
          ) : (
            <BarList
              label="Top categories"
              items={top(inventory.byCategory, 5)}
              empty="No assets yet."
            />
          )}
        </Card>

        <Card title="Activity, last 7 days" note="History entries per day">
          {week.isError ? (
            <LoadError
              what="the activity"
              message={week.error.message}
              onRetry={() => void week.refetch()}
            />
          ) : weekSeries === null ? (
            <Skeleton className="h-[220px] w-full" />
          ) : (
            <Suspense fallback={<Skeleton className="h-[220px] w-full" />}>
              <ActivityLineChart
                label="Activity over the last 7 days"
                data={weekSeries}
                height={220}
              />
            </Suspense>
          )}
          <p className="mt-3 text-xs">
            <Link
              to="/analytics"
              className="text-muted-foreground hover:text-foreground underline underline-offset-4"
            >
              Open analytics
            </Link>
          </p>
        </Card>

        <Card title="Recent activity">
          {recent.isError ? (
            <LoadError
              what="recent activity"
              message={recent.error.message}
              onRetry={() => void recent.refetch()}
            />
          ) : recent.data === undefined ? (
            <Rows count={5} />
          ) : recent.data.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing has happened yet.</p>
          ) : (
            <ul aria-label="Recent activity" className="flex flex-col divide-y">
              {recent.data.map((entry) => {
                const { subject, actor, detail } = describeRecent(entry)
                return (
                  <li
                    key={entry.id}
                    className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0"
                  >
                    <p className="text-sm">
                      <span className="font-medium">{historyTitle(entry)}</span>
                      {subject ? (
                        <span className="text-muted-foreground"> · {subject}</span>
                      ) : null}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {detail && detail !== subject ? `${detail} · ` : ''}
                      {actor} · {formatDateTime(entry.timestamp, 'No date')}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
