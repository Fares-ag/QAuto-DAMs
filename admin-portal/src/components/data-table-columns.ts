/**
 * The feature set and column helper for <DataTable>. Kept apart from the
 * component so column definitions can live at module scope in each page.
 */
import {
  columnSizingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  type ColumnDef,
  type RowData,
  type SortingState,
} from '@tanstack/react-table'

export const dataTableFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    text: sortFn_text,
    datetime: sortFn_datetime,
    basic: sortFn_basic,
  },
  columnVisibilityFeature,
  columnSizingFeature,
})

export type DataTableFeatures = typeof dataTableFeatures

/** Column helper bound to the table's feature set. Call once per row type, at module scope. */
export function createColumns<TData extends RowData>() {
  return createColumnHelper<DataTableFeatures, TData>()
}

/** Any column of the table: each column has its own value type. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type DataTableColumn<TData extends RowData> = ColumnDef<
  DataTableFeatures,
  TData,
  any
>
/* eslint-enable @typescript-eslint/no-explicit-any */

export type { SortingState }
