import { createFileRoute, Link } from '@tanstack/react-router'
import {
  BoxesIcon,
  Building2Icon,
  ClipboardCheckIcon,
  IdCardIcon,
  QrCodeIcon,
  UserCheckIcon,
  UserXIcon,
} from 'lucide-react'
import { useMemo } from 'react'

import { useAdmin } from '@/auth/use-auth'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { StatTile } from '@/components/stat-tile'
import { StatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { itemsCollection, useDepartments, useItems, useStaff } from '@/data/collections'
import { isAssigned, isTagged, type InventoryItem } from '@/data/schema/item'
import { formatCount } from '@/lib/format'
import {
  ALL_STATUSES,
  isKnownStatus,
  ItemStatus,
  normalizeStatus,
} from '@/lib/item-status'

export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
})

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

function DashboardPage() {
  const admin = useAdmin()
  const items = useItems()
  const departments = useDepartments()
  const staff = useStaff()

  const summary = useMemo(() => summarise(items.data), [items.data])
  const itemsReady = items.status === 'ready'
  const firstName = admin.displayName.split(/\s+/)[0] ?? admin.displayName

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
          <div className="mt-4 flex flex-col gap-3">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-6 w-full" />
            ))}
          </div>
        ) : summary.byStatus.length === 0 ? (
          <p className="text-muted-foreground mt-4 text-sm">No assets yet.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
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
        )}
      </section>
    </>
  )
}
