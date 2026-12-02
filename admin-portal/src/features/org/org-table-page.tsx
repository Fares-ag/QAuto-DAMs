import {
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { DataTable } from '@/components/data-table'
import { createColumns, type DataTableColumn } from '@/components/data-table-columns'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

/** The least a row needs for the shared list page. */
export interface OrgRow {
  id: string
  name: string
  /** Lower-cased text the search box matches. */
  haystack: string
}

export interface OrgRowAction<TRow> {
  label: string
  icon: LucideIcon
  onSelect: (row: TRow) => void
}

interface OrgTablePageProps<TRow extends OrgRow> {
  title: string
  description: string
  /** Singular, lower case: "department". */
  noun: string
  icon: LucideIcon
  rows: TRow[]
  loading: boolean
  error: { message?: string } | null
  onRetry: () => void
  /** Columns after Name. Define at module scope. */
  columns: DataTableColumn<TRow>[]
  onAdd: () => void
  onEdit: (row: TRow) => void
  onDelete: (row: TRow) => void
  /**
   * Whether the records that may still use a row (assets, people) have
   * loaded. Delete is refused until they have: a count of 0 that only means
   * "not loaded" must not let something in use be deleted.
   */
  usage: 'loading' | 'error' | 'ready'
  /** Reloads whatever `usage` reports on. */
  onRetryUsage: () => void
  /** Extra menu entries between Edit and Delete. */
  extraActions?: (row: TRow) => OrgRowAction<TRow>[]
  /** Dialogs. */
  children: ReactNode
}

/**
 * The list page shared by departments, categories and locations: a header
 * with an Add button, a search box, and a table whose rows have an actions
 * menu.
 */
export function OrgTablePage<TRow extends OrgRow>({
  title,
  description,
  noun,
  icon,
  rows,
  loading,
  error,
  onRetry,
  columns,
  onAdd,
  onEdit,
  onDelete,
  usage,
  onRetryUsage,
  extraActions,
  children,
}: OrgTablePageProps<TRow>) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)

  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase()
    return needle === '' ? rows : rows.filter((row) => row.haystack.includes(needle))
  }, [rows, deferredQuery])

  const guardedDelete = useCallback(
    (row: TRow) => {
      if (usage === 'loading') {
        toast.error(`Still checking what uses ${row.name}. Try again in a moment.`)
        return
      }
      if (usage === 'error') {
        toast.error(
          `Could not check what uses ${row.name}, so it cannot be deleted yet. Reload what failed and try again.`,
        )
        return
      }
      onDelete(row)
    },
    [usage, onDelete],
  )

  const allColumns = useMemo(() => {
    const column = createColumns<TRow>()
    return [
      ...columns,
      column.display({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        size: 56,
        enableSorting: false,
        cell: (info) => {
          const row = info.row.original
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${row.name}`}
                >
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onEdit(row)}>
                  <PencilIcon aria-hidden />
                  Edit
                </DropdownMenuItem>
                {extraActions?.(row).map((action) => {
                  const Icon = action.icon
                  return (
                    <DropdownMenuItem
                      key={action.label}
                      onSelect={() => action.onSelect(row)}
                    >
                      <Icon aria-hidden />
                      {action.label}
                    </DropdownMenuItem>
                  )
                })}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => guardedDelete(row)}
                >
                  <Trash2Icon aria-hidden />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        },
      }),
    ]
  }, [columns, onEdit, guardedDelete, extraActions])

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button onClick={onAdd}>
            <PlusIcon aria-hidden />
            Add {noun}
          </Button>
        }
      />

      {error ? (
        <LoadError what={`the ${noun} list`} message={error.message} onRetry={onRetry} />
      ) : null}

      {usage === 'error' ? (
        <LoadError
          what={`what uses each ${noun}, so the counts are incomplete and Delete is off`}
          onRetry={onRetryUsage}
        />
      ) : null}

      <div className="relative w-full max-w-sm">
        <SearchIcon
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          type="search"
          aria-label={`Search ${title.toLowerCase()}`}
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="bg-card pl-9"
        />
      </div>

      {loading ? (
        <div className="bg-card flex flex-col gap-2 rounded-lg border p-3">
          {Array.from({ length: 5 }, (_, row) => (
            <Skeleton key={row} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        <DataTable
          label={title}
          data={filtered}
          columns={allColumns}
          getRowId={(row) => row.id}
          className="max-h-[calc(100svh-17rem)] min-h-64"
          empty={
            <EmptyState
              icon={icon}
              title={
                query === ''
                  ? `No ${title.toLowerCase()} yet`
                  : 'Nothing matches this search'
              }
              description={
                query === ''
                  ? `Add the first one with “Add ${noun}”.`
                  : 'Try a different word.'
              }
            />
          }
        />
      )}

      {children}
    </>
  )
}

/** "Active" / "Inactive" chip used by the organisation tables. */
export function ActiveChip({ active }: { active: boolean }) {
  const tone = active ? 'active' : 'inactive'
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{
        color: `var(--status-${tone})`,
        backgroundColor: `var(--status-${tone}-bg)`,
      }}
    >
      {active ? 'Active' : 'Inactive'}
    </span>
  )
}
