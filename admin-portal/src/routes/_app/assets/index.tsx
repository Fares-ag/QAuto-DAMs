import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  DownloadIcon,
  PackageSearchIcon,
  PlusIcon,
  QrCodeIcon,
  SearchIcon,
  UserPlusIcon,
  XIcon,
} from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { z } from 'zod'

import { DataTable } from '@/components/data-table'
import { createColumns, type SortingState } from '@/components/data-table-columns'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { OptionSelect } from '@/components/option-select'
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
import { refLabel, resolveRef } from '@/data/resolve'
import { isAssigned } from '@/data/schema/item'
import { BulkAssignDialog } from '@/features/assets/bulk-assign-dialog'
import { buildCsv } from '@/features/reports/csv'
import { downloadText } from '@/lib/download'
import { formatCount, formatDate, plural } from '@/lib/format'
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
  /** A department id. */
  dept: z.string().optional().catch(undefined),
  /** A category id. */
  cat: z.string().optional().catch(undefined),
  assigned: z.enum(['yes', 'no']).optional().catch(undefined),
  sort: z.enum(SORTABLE).optional().catch(undefined),
  dir: z.enum(['asc', 'desc']).optional().catch(undefined),
})

export const Route = createFileRoute('/_app/assets/')({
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
  /** The department / category record the item resolves to (by id or name). */
  departmentKey: string
  categoryKey: string
  assigned: boolean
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
  const goTo = useNavigate()

  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()
  const staff = useStaff()

  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [assigning, setAssigning] = useState(false)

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
        departmentKey: resolveRef(departments.data, item.departmentId)?.id ?? '',
        categoryKey: resolveRef(categories.data, item.categoryId)?.id ?? '',
        assigned: isAssigned(item),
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
    return rows.filter((row) => {
      if (needle !== '' && !row.haystack.includes(needle)) return false
      if (search.dept && row.departmentKey !== search.dept) return false
      if (search.cat && row.categoryKey !== search.cat) return false
      if (search.assigned === 'yes' && !row.assigned) return false
      if (search.assigned === 'no' && row.assigned) return false
      if (statusFilter === ANY_STATUS) return true
      const normalized = normalizeStatus(row.status)
      if (statusFilter === OTHER_STATUS) return !isKnownStatus(normalized)
      return normalized === statusFilter
    })
  }, [rows, deferredQuery, statusFilter, search.dept, search.cat, search.assigned])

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

  const departmentOptions = useMemo(
    () =>
      departments.data
        .map((department) => ({ value: department.id, label: department.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [departments.data],
  )
  const activeDepartmentOptions = useMemo(
    () =>
      departments.data
        .filter((department) => department.isActive)
        .map((department) => ({ value: department.id, label: department.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [departments.data],
  )
  const categoryOptions = useMemo(
    () =>
      categories.data
        .map((category) => ({ value: category.id, label: category.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [categories.data],
  )
  const staffOptions = useMemo(
    () =>
      staff.data
        .filter((member) => member.isActive)
        .map((member) => ({ value: member.id, label: member.displayName }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [staff.data],
  )

  // Only rows on screen are acted on: a row the filters have hidden must not
  // be reassigned, printed or exported by a button that cannot show it.
  const selectedIds = useMemo(
    () => filtered.filter((row) => selected.has(row.id)).map((row) => row.id),
    [filtered, selected],
  )

  const exportSelected = () => {
    const wanted = new Set(selectedIds)
    const chosen = items.data.filter((item) => wanted.has(item.id))
    downloadText(
      buildCsv(chosen, {
        categories: categories.data,
        departments: departments.data,
        locations: locations.data,
        staff: staffNames,
      }),
      `assets_selection_${Date.now()}.csv`,
      'text/csv',
    )
  }

  const hasFilters =
    query !== '' ||
    statusFilter !== ANY_STATUS ||
    Boolean(search.dept) ||
    Boolean(search.cat) ||
    Boolean(search.assigned)
  const loading = items.status === 'idle' || items.status === 'loading'

  return (
    <>
      <PageHeader
        title="All assets"
        description={
          loading
            ? 'Loading assets…'
            : hasFilters
              ? `${formatCount(filtered.length)} of ${formatCount(rows.length)} ${rows.length === 1 ? 'asset' : 'assets'}`
              : `${formatCount(rows.length)} ${rows.length === 1 ? 'asset' : 'assets'}`
        }
        actions={
          <Button asChild>
            <Link to="/assets/new">
              <PlusIcon aria-hidden />
              Add asset
            </Link>
          </Button>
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
        <div className="relative w-full max-w-xs">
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
          <SelectTrigger aria-label="Filter by status" className="bg-card w-40">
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

        <div className="w-44">
          <OptionSelect
            id="filter-department"
            ariaLabel="Filter by department"
            value={search.dept ?? null}
            onChange={(value) => setSearch({ dept: value ?? undefined })}
            options={departmentOptions}
            noneLabel="Any department"
          />
        </div>
        <div className="w-44">
          <OptionSelect
            id="filter-category"
            ariaLabel="Filter by category"
            value={search.cat ?? null}
            onChange={(value) => setSearch({ cat: value ?? undefined })}
            options={categoryOptions}
            noneLabel="Any category"
          />
        </div>
        <div className="w-40">
          <OptionSelect
            id="filter-assigned"
            ariaLabel="Filter by assignment"
            value={search.assigned ?? null}
            onChange={(value) =>
              setSearch({
                assigned: value === 'yes' || value === 'no' ? value : undefined,
              })
            }
            options={[
              { value: 'yes', label: 'Assigned' },
              { value: 'no', label: 'Unassigned' },
            ]}
            noneLabel="Assigned or not"
          />
        </div>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setSearch({
                q: undefined,
                status: undefined,
                dept: undefined,
                cat: undefined,
                assigned: undefined,
              })
            }
          >
            <XIcon aria-hidden />
            Clear filters
          </Button>
        ) : null}
      </div>

      {selectedIds.length > 0 ? (
        <div
          role="region"
          aria-label="Selected assets"
          className="bg-secondary flex flex-wrap items-center gap-2 rounded-lg px-4 py-2"
        >
          <p className="mr-auto text-sm font-semibold">
            {plural(selectedIds.length, 'asset', 'assets')} selected
          </p>
          <Button variant="outline" size="sm" onClick={() => setAssigning(true)}>
            <UserPlusIcon aria-hidden />
            Assign
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void goTo({ to: '/labels', search: { ids: selectedIds.join(',') } })
            }
          >
            <QrCodeIcon aria-hidden />
            Print labels
          </Button>
          <Button variant="outline" size="sm" onClick={exportSelected}>
            <DownloadIcon aria-hidden />
            Export CSV
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      ) : null}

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
          selection={{ selected, onChange: setSelected }}
          rowLabel={(row) => row.assetId}
          onRowClick={(row) => void goTo({ to: '/assets/$id', params: { id: row.id } })}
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
                description="Add the first one with “Add asset”, or import a spreadsheet."
              />
            )
          }
        />
      )}

      <BulkAssignDialog
        open={assigning}
        itemIds={selectedIds}
        departments={activeDepartmentOptions}
        staff={staffOptions}
        onClose={() => setAssigning(false)}
        onDone={() => setSelected(new Set())}
      />
    </>
  )
}
