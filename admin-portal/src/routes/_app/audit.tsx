import { useQueries, useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  query,
  Timestamp,
} from 'firebase/firestore'
import { CircleCheckIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'
import { useMemo, useState } from 'react'

import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  categoriesCollection,
  departmentsCollection,
  itemsCollection,
  locationsCollection,
  useCategories,
  useDepartments,
  useItems,
  useLocations,
} from '@/data/collections'
import { assetQualityFindings } from '@/data/org-logic'
import { db } from '@/lib/firebase'
import { formatCount, plural } from '@/lib/format'

export const Route = createFileRoute('/_app/audit')({
  component: AuditPage,
})

/** Every collection the apps use. Mirrors the list in the Flutter Data Audit screen. */
const COLLECTIONS = [
  'items',
  'history',
  'issues',
  'comments',
  'users',
  'staff',
  'permissionSets',
  'departments',
  'categories',
  'locations',
  'stocktakes',
  'assetCounter',
  'system',
  'subDepartments',
  'sub_departments',
  'vehicle_checkinout',
  'vehicle_maintenance',
] as const

async function countOf(path: string): Promise<number> {
  const snapshot = await getCountFromServer(collection(db, path))
  return snapshot.data().count
}

/** Makes a document printable: Timestamps become ISO text. */
function printable(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (Array.isArray(value)) return value.map(printable)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        printable(entry),
      ]),
    )
  }
  return value
}

async function sampleOf(path: string): Promise<{ id: string; json: string }[]> {
  const snapshot = await getDocs(query(collection(db, path), limit(5)))
  return snapshot.docs.map((document) => ({
    id: document.id,
    json: JSON.stringify(printable(document.data()), null, 2),
  }))
}

function AuditPage() {
  const [preview, setPreview] = useState<string | null>(null)

  const counts = useQueries({
    queries: COLLECTIONS.map((path) => ({
      queryKey: ['audit', 'count', path],
      queryFn: () => countOf(path),
      staleTime: 60_000,
    })),
  })
  const refreshing = counts.some((count) => count.isFetching)

  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()

  const ready =
    items.status === 'ready' &&
    departments.status === 'ready' &&
    categories.status === 'ready' &&
    locations.status === 'ready'

  // The checks compare assets with the organisation lists: if any of them
  // failed to load there is nothing to show but the failure.
  const sources = [
    { what: 'assets', state: items, collection: itemsCollection },
    { what: 'departments', state: departments, collection: departmentsCollection },
    { what: 'categories', state: categories, collection: categoriesCollection },
    { what: 'locations', state: locations, collection: locationsCollection },
  ]
  const failedSources = sources.filter((source) => source.state.status === 'error')

  const findings = useMemo(
    () =>
      ready
        ? assetQualityFindings({
            items: items.data,
            departments: departments.data,
            categories: categories.data,
            locations: locations.data,
          })
        : [],
    [ready, items.data, departments.data, categories.data, locations.data],
  )

  return (
    <>
      <PageHeader
        title="Data audit"
        description="How much is stored, and what in the asset data needs tidying."
        actions={
          <Button
            variant="outline"
            disabled={refreshing}
            onClick={() => counts.forEach((count) => void count.refetch())}
          >
            <RefreshCwIcon
              className={refreshing ? 'animate-spin' : undefined}
              aria-hidden
            />
            Refresh counts
          </Button>
        }
      />

      <section
        aria-labelledby="quality"
        className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
      >
        <h2 id="quality" className="text-base font-semibold">
          Asset data quality
        </h2>
        {failedSources.length > 0 ? (
          <div className="mt-4">
            <LoadError
              what={`the ${failedSources.map((source) => source.what).join(', ')}, so the checks cannot run`}
              message={failedSources[0]?.state.error?.message}
              onRetry={() => failedSources.forEach((source) => source.collection.retry())}
            />
          </div>
        ) : !ready ? (
          <div className="mt-4 flex flex-col gap-3">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-10 w-full" />
            ))}
          </div>
        ) : findings.length === 0 && items.malformed.length === 0 ? (
          <p className="text-success mt-4 flex items-center gap-2 text-sm font-medium">
            <CircleCheckIcon className="size-4" aria-hidden />
            Nothing to fix in {plural(items.data.length, 'asset', 'assets')}.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col divide-y">
            {items.malformed.length > 0 ? (
              <li className="flex gap-3 py-3">
                <TriangleAlertIcon
                  className="text-danger mt-0.5 size-4 shrink-0"
                  aria-hidden
                />
                <div>
                  <p className="text-sm font-semibold">
                    {plural(items.malformed.length, 'asset', 'assets')} could not be read
                  </p>
                  <p className="text-muted-foreground text-sm">
                    Document IDs:{' '}
                    {items.malformed
                      .slice(0, 5)
                      .map((entry) => entry.id)
                      .join(', ')}
                  </p>
                </div>
              </li>
            ) : null}
            {findings.map((finding) => (
              <li key={finding.id} className="flex gap-3 py-3">
                <TriangleAlertIcon
                  className="text-warning mt-0.5 size-4 shrink-0"
                  aria-hidden
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {finding.title}: {formatCount(finding.count)}
                  </p>
                  <p className="text-muted-foreground text-sm">{finding.detail}</p>
                  <p className="text-muted-foreground mt-1 font-mono text-xs break-words">
                    {finding.examples.join(', ')}
                    {finding.count > finding.examples.length ? ', …' : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="collections"
        className="bg-card rounded-xl border shadow-(--shadow-card)"
      >
        <h2 id="collections" className="px-5 pt-5 text-base font-semibold">
          Collections
        </h2>
        <p className="text-muted-foreground px-5 text-sm">
          Document counts straight from Firestore. Select one to look at a few documents.
        </p>
        <ul className="mt-3 divide-y border-t">
          {COLLECTIONS.map((path, index) => {
            const count = counts[index]
            return (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => setPreview(path)}
                  className="hover:bg-muted flex w-full items-center justify-between gap-4 px-5 py-2.5 text-left text-sm"
                >
                  <span className="font-mono">{path}</span>
                  <span className="font-semibold tabular-nums">
                    {count?.isPending ? (
                      <Skeleton className="h-4 w-10" />
                    ) : count?.isError ? (
                      <span className="text-muted-foreground font-normal">
                        Could not count
                      </span>
                    ) : (
                      formatCount(count?.data ?? 0)
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <SampleDialog path={preview} onClose={() => setPreview(null)} />
    </>
  )
}

function SampleDialog({ path, onClose }: { path: string | null; onClose: () => void }) {
  const sample = useQuery({
    queryKey: ['audit', 'sample', path],
    queryFn: () => sampleOf(path ?? ''),
    enabled: path !== null,
  })

  return (
    <Dialog open={path !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-mono">{path}</DialogTitle>
          <DialogDescription>The first few documents, as stored.</DialogDescription>
        </DialogHeader>
        {sample.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : sample.isError ? (
          <p className="text-danger text-sm">These documents could not be read.</p>
        ) : sample.data.length === 0 ? (
          <p className="text-muted-foreground text-sm">This collection is empty.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {sample.data.map((document) => (
              <li key={document.id} className="rounded-md border">
                <p className="bg-muted border-b px-3 py-1.5 font-mono text-xs font-semibold">
                  {document.id}
                </p>
                <pre className="overflow-x-auto p-3 text-xs">{document.json}</pre>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
