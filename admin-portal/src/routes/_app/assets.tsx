import { createFileRoute } from '@tanstack/react-router'
import { PackageSearchIcon, SearchIcon, XIcon } from 'lucide-react'
import { useDeferredValue, useMemo } from 'react'
import { z } from 'zod'

import { DataTable } from '@/components/data-table'
import { createColumns, type SortingState } from '@/components/data-table-columns'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  itemsCollection,
  useCategories,
  useDepartments,
  useItems,
  useLocations,
  useStaff,
} from '@/data/collections'
import { refLabel } from '@/data/resolve'
import { formatCount, formatDate } from '@/lib/format'
import {
  ALL_STATUSES,
  isKnownStatus,
  normalizeStatus,
  statusLabel,
} from '@/lib/item-status'

const SORTABLE = [
  'assetId',
  'name',
  'category',
  'department',
  'status',
  'assignedTo',
  'location',
  'purchaseDate',
] as const

const OTHER_STATUS = 'other'
const ANY_STATUS = 'any'

const searchSchema = z.object({
  /** Free-text search over asset ID, name and description. */
  q: z.string().optional().catch(undefined),
  /** A status value, or "other" for values that are not a real status. */
  status: z.string().optional().catch(undefined),
  sort: z.enum(SORTABLE).optional().catch(undefined),
  dir: z.enum(['asc', 'desc']).optional().catch(undefined),
})

export const Route = createFileRoute('/_app/assets')({
  validateSearch: searchSchema,
  component: AssetsPage,
})

/** One table row: the item with its references already turned into names. */
interface AssetRow {
  id: string
  assetId: string
  name: string
  category: string
  department: string
  status: string
  assignedTo: string
  location: string
  purchaseDate: Date | undefined
  /** Lower-cased text the search box matches against. */
  haystack: string
}

const column = createColumns<AssetRow>()

const columns = column.columns([
  column.accessor('assetId', {
    header: 'Asset ID',
    size: 150,
    sortFn: 'alphanumeric',
    cell: (info) => (
      <span className="font-mono text-xs font-semibold">{info.getValue()}</span>
    ),
  }),
  column.accessor('name', {
    header: 'Name',
    size: 260,
    sortFn: 'text',
    cell: (info) => <span className="font-medium">{info.getValue()}</span>,
  }),
  column.accessor('category', { header: 'Category', size: 160, sortFn: 'text' }),
  column.accessor('department', { header: 'Department', size: 170, sortFn: 'text' }),
  column.accessor('status', {
    header: 'Status',
    size: 130,
    sortFn: 'text',
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
  column.accessor('assignedTo', { header: 'Assigned to', size: 170, sortFn: 'text' }),
  column.accessor('location', { header: 'Location', size: 150, sortFn: 'text' }),
  column.accessor('purchaseDate', {
    header: 'Purchased',
    size: 130,
    sortFn: 'datetime',
    sortUndefined: 'last',
    cell: (info) => (
      <span className="text-muted-foreground tabular-nums">
        {formatDate(info.getValue())}
      </span>
    ),
  }),
])

function AssetsPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()
  const staff = useStaff()

  const staffNames = useMemo(
    () => staff.data.map((member) => ({ id: member.id, name: member.displayName })),
    [staff.data],
  )

  const rows = useMemo<AssetRow[]>(
    () =>
      items.data.map((item) => ({
        id: item.id,
        assetId: item.assetId,
        name: item.name,
        category: refLabel(categories.data, item.categoryId),
        department: refLabel(departments.data, item.departmentId),
        status: item.status ?? '',
        // A staff id (bulk assign) or free text (add form, import).
        assignedTo: refLabel(staffNames, item.assignedTo),
        location: refLabel(locations.data, item.locationId),
        purchaseDate: item.purchaseDate ?? undefined,
        haystack:
          `${item.assetId}\n${item.name}\n${item.description ?? ''}`.toLowerCase(),
      })),
    [items.data, categories.data, departments.data, locations.data, staffNames],
  )

  const query = search.q ?? ''
  const deferredQuery = useDeferredValue(query)
  const statusFilter = search.status ?? ANY_STATUS

  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase()
    if (needle === '' && statusFilter === ANY_STATUS) return rows
    return rows.filter((row) => {
      if (needle !== '' && !row.haystack.includes(needle)) return false
      if (statusFilter === ANY_STATUS) return true
      const normalized = normalizeStatus(row.status)
      if (statusFilter === OTHER_STATUS) return !isKnownStatus(normalized)
      return normalized === statusFilter
    })
  }, [rows, deferredQuery, statusFilter])

  const sorting = useMemo<SortingState>(
    () => (search.sort ? [{ id: search.sort, desc: search.dir === 'desc' }] : []),
    [search.sort, search.dir],
  )

  const setSearch = (patch: Partial<z.infer<typeof searchSchema>>) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true })

  const onSortingChange = (next: SortingState) => {
    const first = next[0]
    const sort = SORTABLE.find((id) => id === first?.id)
    setSearch({ sort, dir: sort && first?.desc ? 'desc' : undefined })
  }

  const hasFilters = query !== '' || statusFilter !== ANY_STATUS
  const loading = items.status === 'idle' || items.status === 'loading'

  return (
    <>
      <PageHeader
        title="All assets"
        description={
          loading
            ? 'Loading assets…'
            : hasFilters
              ? `${formatCount(filtered.length)} of ${formatCount(rows.length)} assets`
              : `${formatCount(rows.length)} assets`
        }
      />

      {items.status === 'error' ? (
        <LoadError
          what="the assets"
          message={items.error?.message}
          onRetry={() => itemsCollection.retry()}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <SearchIcon
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search assets"
            placeholder="Search by asset ID, name or description"
            value={query}
            onChange={(event) => setSearch({ q: event.target.value || undefined })}
            className="bg-card pl-9"
          />
        </div>

        <Select
          value={statusFilter}
          onValueChange={(value) =>
            setSearch({ status: value === ANY_STATUS ? undefined : value })
          }
        >
          <SelectTrigger aria-label="Filter by status" className="bg-card w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_STATUS}>Any status</SelectItem>
            {ALL_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {statusLabel(status)}
              </SelectItem>
            ))}
            <SelectItem value={OTHER_STATUS}>Unrecognised</SelectItem>
          </SelectContent>
        </Select>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSearch({ q: undefined, status: undefined })}
          >
            <XIcon aria-hidden />
            Clear filters
          </Button>
        ) : null}
      </div>

      {loading ? (
        <div className="bg-card flex flex-col gap-2 rounded-lg border p-3">
          {Array.from({ length: 8 }, (_, row) => (
            <Skeleton key={row} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        <DataTable
          label="Assets"
          data={filtered}
          columns={columns}
          getRowId={(row) => row.id}
          sorting={sorting}
          onSortingChange={onSortingChange}
          className="max-h-[calc(100svh-17rem)] min-h-64"
          empty={
            hasFilters ? (
              <EmptyState
                icon={PackageSearchIcon}
                title="No assets match these filters"
                description="Try a different search, or clear the filters."
              />
            ) : (
              <EmptyState
                icon={PackageSearchIcon}
                title="No assets yet"
                description="Assets added in the Operator app or by import will appear here."
              />
            )
          }
        />
      )}
    </>
  )
}
