import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { cn } from 'cn'
import {
  ActivityIcon,
  BoxesIcon,
  CalculatorIcon,
  CircleAlertIcon,
  CoinsIcon,
  LogInIcon,
  LogOutIcon,
  TrendingUpIcon,
} from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { z } from 'zod'

import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { itemsCollection, useItems } from '@/data/collections'
import { BarList } from '@/features/analytics/bar-list'
import {
  ActivityBarChart,
  ActivityLineChart,
  StatusDonut,
} from '@/features/analytics/charts'
import {
  actorTallies,
  dailySeries,
  monthlySeries,
  rangeStart,
  summariseActivity,
  summariseInventory,
  TIME_RANGE_LABELS,
  TIME_RANGES,
  top,
  type Tally,
  type TimeRange,
} from '@/features/analytics/compute'
import {
  HISTORY_FETCH_LIMIT,
  historyRangeQuery,
  openIssuesCountQuery,
} from '@/features/analytics/history'
import { MetricTile } from '@/features/analytics/metric-tile'
import { formatQar, formatQarCompact } from '@/features/analytics/money'
import { useInventoryLookups } from '@/features/analytics/use-lookups'
import { formatCount } from '@/lib/format'

const DEFAULT_RANGE: TimeRange = '30d'
const TOP = 10

const searchSchema = z.object({
  /** How far back the activity figures look. */
  range: z.enum(TIME_RANGES).optional().catch(undefined),
})

export const Route = createFileRoute('/_app/analytics')({
  validateSearch: searchSchema,
  component: AnalyticsPage,
})

function Panel({
  title,
  note,
  children,
  className,
}: {
  title: string
  note?: ReactNode
  children: ReactNode
  className?: string
}) {
  const id = `panel-${title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`
  return (
    <section
      aria-labelledby={id}
      className={cn('bg-card rounded-xl border p-5 shadow-(--shadow-card)', className)}
    >
      <h3 id={id} className="text-sm font-semibold">
        {title}
      </h3>
      {note ? <p className="text-muted-foreground mt-0.5 text-xs">{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-6 w-full" />
      ))}
    </div>
  )
}

/** Shown in a panel whose data failed to load; the retry is at the top of the page. */
function PanelUnavailable() {
  return (
    <p className="text-muted-foreground text-sm">
      Could not load this. Use “Try again” at the top of the page.
    </p>
  )
}

/** What a figure shows when its data failed to load. */
const UNAVAILABLE = '—'

function AnalyticsPage() {
  const search = Route.useSearch()
  const range = search.range ?? DEFAULT_RANGE

  const items = useItems()
  const { lookups, users } = useInventoryLookups()
  const history = useQuery(historyRangeQuery(range))
  const openIssues = useQuery(openIssuesCountQuery)

  const inventory = useMemo(
    () => summariseInventory(items.data, lookups),
    [items.data, lookups],
  )
  const activity = useMemo(
    () => (history.data ? summariseActivity(history.data.entries) : null),
    [history.data],
  )

  // Daily points make sense up to a quarter; beyond that the months tell it.
  const daily = useMemo(() => {
    if (!activity || !history.data || range === '1y' || range === 'all') return null
    const from = history.data.since ?? rangeStart(range, new Date())
    return from ? dailySeries(activity.daily, from, new Date()) : null
  }, [activity, history.data, range])
  const monthly = useMemo(
    () => (activity ? monthlySeries(activity.monthly) : []),
    [activity],
  )

  const activeStaff = useMemo<Tally[]>(
    () =>
      activity ? top(actorTallies(activity.byActor, users, lookups.staff), TOP) : [],
    [activity, users, lookups.staff],
  )

  const itemsReady = items.status === 'ready'
  // A failed load must not leave skeletons spinning for ever: the figures
  // show a dash and the panels say so, next to the retry at the top.
  const itemsFailed = items.status === 'error'
  const historyFailed = history.isError && !history.data
  const itemsPlaceholder = itemsFailed ? <PanelUnavailable /> : <PanelSkeleton />
  const activityPlaceholder = historyFailed ? <PanelUnavailable /> : <PanelSkeleton />
  const itemFigure = (format: () => string) =>
    itemsReady ? format() : itemsFailed ? UNAVAILABLE : null
  const activityFigure = (count: (summary: NonNullable<typeof activity>) => number) =>
    activity ? formatCount(count(activity)) : historyFailed ? UNAVAILABLE : null
  const rangeLabel = TIME_RANGE_LABELS[range].toLowerCase()
  const inRange = range === 'all' ? 'all time' : `last ${rangeLabel}`

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Where the inventory sits, what it is worth, and how much is happening to it."
        actions={
          <div
            role="group"
            aria-label="Time range"
            className="bg-muted flex rounded-lg border p-0.5"
          >
            {TIME_RANGES.map((option) => (
              <Link
                key={option}
                to="/analytics"
                search={option === DEFAULT_RANGE ? {} : { range: option }}
                replace
                aria-current={option === range ? 'true' : undefined}
                className={cn(
                  'focus-visible:ring-ring/50 rounded-md px-2.5 py-1 text-xs font-semibold outline-none focus-visible:ring-[3px]',
                  option === range
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {TIME_RANGE_LABELS[option]}
              </Link>
            ))}
          </div>
        }
      />

      {items.status === 'error' ? (
        <LoadError
          what="the assets"
          message={items.error?.message}
          onRetry={() => itemsCollection.retry()}
        />
      ) : null}
      {history.isError ? (
        <LoadError
          what="the activity history"
          message={history.error.message}
          onRetry={() => void history.refetch()}
        />
      ) : null}
      {history.data?.truncated ? (
        <p
          role="status"
          className="bg-warning-muted text-warning rounded-md px-3 py-2 text-sm"
        >
          This range holds more than {formatCount(HISTORY_FETCH_LIMIT)} history entries.
          The activity figures cover the newest {formatCount(HISTORY_FETCH_LIMIT)}; choose
          a shorter range for exact numbers.
        </p>
      ) : null}

      <section
        aria-label="Key metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricTile
          label="Total assets"
          icon={BoxesIcon}
          value={itemFigure(() => formatCount(inventory.totalAssets))}
        />
        <MetricTile
          label="Total value"
          icon={CoinsIcon}
          value={itemFigure(() => formatQarCompact(inventory.totalValue))}
          hint={
            itemsReady
              ? `Purchase price of ${formatCount(inventory.valuedAssets)} priced ${inventory.valuedAssets === 1 ? 'asset' : 'assets'}`
              : undefined
          }
        />
        <MetricTile
          label="Average value"
          icon={CalculatorIcon}
          value={itemFigure(() => formatQarCompact(inventory.averageValue))}
          hint="Per asset that has a purchase price"
        />
        <MetricTile
          label="Current value"
          icon={TrendingUpIcon}
          value={itemFigure(() => formatQarCompact(inventory.totalCurrentValue))}
          hint={
            itemsReady
              ? `Recorded for ${formatCount(inventory.currentValuedAssets)} ${inventory.currentValuedAssets === 1 ? 'asset' : 'assets'}; not included in total value`
              : undefined
          }
        />
        <MetricTile
          label="Activity"
          icon={ActivityIcon}
          value={activityFigure((summary) => summary.total)}
          hint={`History entries, ${inRange}`}
        />
        <MetricTile
          label="Check-outs"
          icon={LogOutIcon}
          value={activityFigure((summary) => summary.checkOuts)}
          hint={inRange.charAt(0).toUpperCase() + inRange.slice(1)}
        />
        <MetricTile
          label="Check-ins"
          icon={LogInIcon}
          value={activityFigure((summary) => summary.checkIns)}
          hint={inRange.charAt(0).toUpperCase() + inRange.slice(1)}
        />
        <MetricTile
          label="Open issues"
          icon={CircleAlertIcon}
          value={
            openIssues.data !== undefined
              ? formatCount(openIssues.data)
              : openIssues.isError
                ? UNAVAILABLE
                : null
          }
          hint={
            openIssues.isError && openIssues.data === undefined
              ? 'Could not load the count'
              : 'Right now'
          }
        />
      </section>

      <h2 className="text-base font-semibold">Activity</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        {daily ? (
          <Panel title="Daily activity" note={`History entries per day, ${inRange}`}>
            <ActivityLineChart label={`Daily activity, ${inRange}`} data={daily} />
          </Panel>
        ) : null}
        <Panel
          title="Monthly activity"
          note={`History entries per month, ${inRange}`}
          className={daily ? undefined : 'xl:col-span-2'}
        >
          {!activity ? (
            activityPlaceholder
          ) : monthly.length === 0 ? (
            <p className="text-muted-foreground text-sm">No activity in this range.</p>
          ) : (
            <ActivityBarChart label={`Monthly activity, ${inRange}`} data={monthly} />
          )}
        </Panel>
        <Panel
          title="Most active staff"
          note={
            activity
              ? `${formatCount(activity.byActor.length)} ${activity.byActor.length === 1 ? 'person' : 'people'} made changes, ${inRange}`
              : undefined
          }
          className="xl:col-span-2"
        >
          {!activity ? (
            activityPlaceholder
          ) : (
            <BarList
              label="Most active staff"
              items={activeStaff}
              empty="No activity in this range."
            />
          )}
        </Panel>
      </div>

      <h2 className="text-base font-semibold">Asset value</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Value by department" note="Sum of purchase prices, top 10">
          {!itemsReady ? (
            itemsPlaceholder
          ) : (
            <BarList
              label="Value by department"
              items={top(inventory.valueByDepartment, TOP)}
              format={formatQar}
              empty="No asset has a purchase price yet."
            />
          )}
        </Panel>
        <Panel title="Value by category" note="Sum of purchase prices, top 10">
          {!itemsReady ? (
            itemsPlaceholder
          ) : (
            <BarList
              label="Value by category"
              items={top(inventory.valueByCategory, TOP)}
              format={formatQar}
              empty="No asset has a purchase price yet."
            />
          )}
        </Panel>
      </div>

      <h2 className="text-base font-semibold">Inventory</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Assets by status">
          {!itemsReady ? (
            itemsPlaceholder
          ) : inventory.byStatus.length === 0 ? (
            <p className="text-muted-foreground text-sm">No assets yet.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-6">
              <StatusDonut data={inventory.byStatus} />
              <ul className="flex min-w-48 flex-1 flex-col gap-2">
                {inventory.byStatus.map((status) => (
                  <li
                    key={status.key}
                    className="flex items-center justify-between gap-3"
                  >
                    <StatusBadge status={status.label} />
                    <span className="text-sm font-semibold tabular-nums">
                      {formatCount(status.value)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Panel title="Assets by department" note="Top 10">
          {!itemsReady ? (
            itemsPlaceholder
          ) : (
            <BarList
              label="Assets by department"
              items={top(inventory.byDepartment, TOP)}
              empty="No assets yet."
            />
          )}
        </Panel>
        <Panel title="Assets by category" note="Top 10">
          {!itemsReady ? (
            itemsPlaceholder
          ) : (
            <BarList
              label="Assets by category"
              items={top(inventory.byCategory, TOP)}
              empty="No assets yet."
            />
          )}
        </Panel>
        <Panel title="Assets by location" note="Top 10, assets with a location">
          {!itemsReady ? (
            itemsPlaceholder
          ) : (
            <BarList
              label="Assets by location"
              items={top(inventory.byLocation, TOP)}
              empty="No asset has a location yet."
            />
          )}
        </Panel>
        <Panel
          title="Assets by assignee"
          note="Top 10, assigned assets"
          className="xl:col-span-2"
        >
          {!itemsReady ? (
            itemsPlaceholder
          ) : (
            <BarList
              label="Assets by assignee"
              items={top(inventory.byAssignee, TOP)}
              empty="No asset is assigned yet."
            />
          )}
        </Panel>
      </div>
    </>
  )
}
