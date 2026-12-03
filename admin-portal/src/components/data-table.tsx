/**
 * The portal's table: sortable headers and a virtualised
 * body so a 20,000-row asset list scrolls as smoothly as a 20-row one.
 *
 * Filtering stays with the page (it knows the URL and the id-or-name rules
 * for legacy references); the table receives the already-filtered rows.
 */
import {
  functionalUpdate,
  useTable,
  type RowData,
  type SortingState,
  type Updater,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from 'cn'
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

import { Checkbox } from '@/components/ui/checkbox'

import { dataTableFeatures, type DataTableColumn } from './data-table-columns'

interface DataTableProps<TData extends RowData> {
  /** Rows to show, already filtered. Keep the array stable between renders. */
  data: TData[]
  /** Define at module scope (or memoise): a new array resets the table. */
  columns: DataTableColumn<TData>[]
  getRowId: (row: TData) => string
  /** Accessible name, e.g. "Assets". */
  label: string
  /** Controlled sorting (so the page can keep it in the URL). */
  sorting?: SortingState
  onSortingChange?: (sorting: SortingState) => void
  /**
   * Told the row ids in the order shown, whenever that order changes, for a
   * page that prints or exports "what the table shows". Keep it stable.
   */
  onOrderChange?: (ids: string[]) => void
  /** Shown instead of the body when there are no rows. */
  empty?: ReactNode
  onRowClick?: (row: TData) => void
  /** Names a row for its checkbox ("Select QA-2025-0001"). */
  rowLabel?: (row: TData) => string
  /** Adds a checkbox column. The page owns which rows are selected. */
  selection?: {
    selected: ReadonlySet<string>
    onChange: (selected: Set<string>) => void
  }
  /** Pixel height of each row. Rows are fixed-height so scrolling stays cheap. */
  rowHeight?: number
  /** Sizes the scroll area, e.g. "h-[60svh]". */
  className?: string
}

export function DataTable<TData extends RowData>({
  data,
  columns,
  getRowId,
  label,
  sorting,
  onSortingChange,
  onOrderChange,
  empty,
  onRowClick,
  rowLabel,
  selection,
  rowHeight = 44,
  className,
}: DataTableProps<TData>) {
  const controlled = sorting !== undefined && onSortingChange !== undefined

  const table = useTable({
    features: dataTableFeatures,
    columns,
    data,
    getRowId,
    ...(controlled
      ? {
          state: { sorting },
          onSortingChange: (updater: Updater<SortingState>) =>
            onSortingChange(functionalUpdate(updater, sorting)),
        }
      : {}),
  })

  const scrollRef = useRef<HTMLDivElement>(null)
  const rows = table.getRowModel().rows

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    getItemKey: (index) => rows[index]?.id ?? index,
    overscan: 12,
  })

  const cellStyle = (size: number) => ({ width: size, flex: `${size} 0 auto` })

  const visibleIds = rows.map((row) => row.id)
  // A string, so the effect below runs only when the order really changes.
  const orderKey = onOrderChange ? JSON.stringify(visibleIds) : ''
  useEffect(() => {
    if (onOrderChange && orderKey !== '') onOrderChange(JSON.parse(orderKey) as string[])
  }, [onOrderChange, orderKey])
  const selectedVisible = selection
    ? visibleIds.filter((id) => selection.selected.has(id)).length
    : 0
  const toggleAll = (checked: boolean) => {
    if (!selection) return
    const next = new Set(selection.selected)
    for (const id of visibleIds) {
      if (checked) next.add(id)
      else next.delete(id)
    }
    selection.onChange(next)
  }
  const toggleOne = (id: string, checked: boolean) => {
    if (!selection) return
    const next = new Set(selection.selected)
    if (checked) next.add(id)
    else next.delete(id)
    selection.onChange(next)
  }

  return (
    <div
      ref={scrollRef}
      className={cn('bg-card relative overflow-auto rounded-lg border', className)}
    >
      <table
        aria-label={label}
        aria-rowcount={rows.length + 1}
        className="grid min-w-full text-sm"
      >
        <thead className="bg-muted sticky top-0 z-10 grid border-b">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="flex w-full">
              {selection ? (
                <th
                  scope="col"
                  className="flex h-10 w-11 shrink-0 items-center justify-center"
                >
                  <Checkbox
                    aria-label="Select all rows"
                    checked={
                      visibleIds.length > 0 && selectedVisible === visibleIds.length
                        ? true
                        : selectedVisible > 0
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={(checked) => toggleAll(checked === true)}
                  />
                </th>
              ) : null}
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted()
                const canSort = header.column.getCanSort()
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={
                      sorted === 'asc'
                        ? 'ascending'
                        : sorted === 'desc'
                          ? 'descending'
                          : canSort
                            ? 'none'
                            : undefined
                    }
                    style={cellStyle(header.getSize())}
                    className="text-muted-foreground flex h-10 items-center px-3 text-left text-xs font-semibold tracking-wide uppercase"
                  >
                    {header.isPlaceholder ? null : canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="hover:text-foreground focus-visible:ring-ring/50 -mx-1 flex min-w-0 items-center gap-1 rounded px-1 py-0.5 uppercase outline-none focus-visible:ring-[3px]"
                      >
                        <span className="truncate">
                          <table.FlexRender header={header} />
                        </span>
                        {sorted === 'asc' ? (
                          <ArrowUpIcon className="size-3.5 shrink-0" aria-hidden />
                        ) : sorted === 'desc' ? (
                          <ArrowDownIcon className="size-3.5 shrink-0" aria-hidden />
                        ) : (
                          <ChevronsUpDownIcon
                            className="size-3.5 shrink-0 opacity-40"
                            aria-hidden
                          />
                        )}
                      </button>
                    ) : (
                      <span className="truncate">
                        <table.FlexRender header={header} />
                      </span>
                    )}
                  </th>
                )
              })}
            </tr>
          ))}
        </thead>

        {rows.length === 0 ? (
          <tbody className="grid">
            <tr className="flex w-full">
              <td className="w-full">{empty ?? null}</td>
            </tr>
          </tbody>
        ) : (
          <tbody className="relative grid" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index]
              if (row === undefined) return null
              return (
                <tr
                  key={row.id}
                  aria-rowindex={item.index + 2}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  // Rows that open something are reachable and usable from
                  // the keyboard, not only by mouse.
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (
                            event.key !== 'Enter' ||
                            event.target !== event.currentTarget
                          )
                            return
                          event.preventDefault()
                          onRowClick(row.original)
                        }
                      : undefined
                  }
                  className={cn(
                    'absolute top-0 left-0 flex w-full items-center border-b last:border-b-0',
                    onRowClick &&
                      'hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-ring/50 cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-inset',
                  )}
                  style={{ height: rowHeight, transform: `translateY(${item.start}px)` }}
                >
                  {selection ? (
                    <td
                      className="flex w-11 shrink-0 items-center justify-center"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Checkbox
                        aria-label={
                          rowLabel ? `Select ${rowLabel(row.original)}` : 'Select row'
                        }
                        checked={selection.selected.has(row.id)}
                        onCheckedChange={(checked) => toggleOne(row.id, checked === true)}
                      />
                    </td>
                  ) : null}
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      style={cellStyle(cell.column.getSize())}
                      className="truncate px-3"
                    >
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        )}
      </table>
    </div>
  )
}
