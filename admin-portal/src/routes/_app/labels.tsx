import { createFileRoute } from '@tanstack/react-router'
import { DownloadIcon, Loader2Icon, QrCodeIcon, SearchIcon, XIcon } from 'lucide-react'
import {
  createContext,
  use,
  useCallback,
  useDeferredValue,
  useMemo,
  useState,
} from 'react'
import { toast } from 'sonner'
import { z } from 'zod'

import { DataTable } from '@/components/data-table'
import { createColumns } from '@/components/data-table-columns'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { itemsCollection, useDepartments, useItems } from '@/data/collections'
import { refLabel } from '@/data/resolve'
import { downloadBlob } from '@/features/labels/download'
import { LabelPreview } from '@/features/labels/label-preview'
import { LABELS_PER_FILE } from '@/features/labels/qr'
import { labelCandidates, parseIdList } from '@/features/labels/selection'
import { formatCount, plural } from '@/lib/format'

const ANY_DEPARTMENT = 'any'

const searchSchema = z.object({
  /** Document ids, comma-separated: print exactly these assets. */
  ids: z.string().optional().catch(undefined),
  /** A department id to list. */
  department: z.string().optional().catch(undefined),
  /** Free-text search over asset ID and name. */
  q: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/labels')({
  validateSearch: searchSchema,
  component: LabelsPage,
})

interface LabelRow {
  id: string
  assetId: string
  name: string
  department: string
}

/** Which rows are unticked, and how to change that. Read by the checkbox cells. */
interface Selection {
  excluded: ReadonlySet<string>
  toggle: (id: string) => void
  /** Ticks or unticks every row currently listed. */
  setAll: (selected: boolean) => void
  /** How many listed rows are ticked, and how many are listed. */
  selectedCount: number
  total: number
}

const SelectionContext = createContext<Selection | null>(null)

function useSelection(): Selection {
  const selection = use(SelectionContext)
  if (selection === null) throw new Error('Selection cells used outside the labels page')
  return selection
}

function SelectAllCell() {
  const { selectedCount, total, setAll } = useSelection()
  return (
    <Checkbox
      aria-label="Select all assets"
      disabled={total === 0}
      checked={
        total > 0 && selectedCount === total
          ? true
          : selectedCount > 0
            ? 'indeterminate'
            : false
      }
      onCheckedChange={(checked) => setAll(checked === true)}
    />
  )
}

function SelectCell({ row }: { row: LabelRow }) {
  const { excluded, toggle } = useSelection()
  return (
    <Checkbox
      aria-label={`Print a label for ${row.assetId}`}
      checked={!excluded.has(row.id)}
      onCheckedChange={() => toggle(row.id)}
      onClick={(event) => event.stopPropagation()}
    />
  )
}

const column = createColumns<LabelRow>()

const columns = column.columns([
  column.display({
    id: 'select',
    header: () => <SelectAllCell />,
    size: 48,
    enableSorting: false,
    cell: (info) => <SelectCell row={info.row.original} />,
  }),
  column.accessor('assetId', {
    header: 'Asset ID',
    size: 160,
    sortFn: 'alphanumeric',
    cell: (info) => (
      <span className="font-mono text-xs font-semibold">{info.getValue()}</span>
    ),
  }),
  column.accessor('name', {
    header: 'Name',
    size: 280,
    sortFn: 'text',
    cell: (info) => <span className="font-medium">{info.getValue()}</span>,
  }),
  column.accessor('department', { header: 'Department', size: 180, sortFn: 'text' }),
])

function LabelsPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const items = useItems()
  const departments = useDepartments()

  // Rows the admin has unticked. Everything listed starts ticked, as the
  // Flutter bulk print prints everything it lists.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const ids = useMemo(() => parseIdList(search.ids), [search.ids])
  const preset = ids.length > 0
  const query = search.q ?? ''
  const deferredQuery = useDeferredValue(query)
  const departmentId = search.department ?? null

  const candidates = useMemo(
    () =>
      labelCandidates(items.data, departments.data, {
        ids,
        departmentId,
        query: deferredQuery,
      }),
    [items.data, departments.data, ids, departmentId, deferredQuery],
  )

  const rows = useMemo<LabelRow[]>(
    () =>
      candidates.map((item) => ({
        id: item.id,
        assetId: item.assetId,
        name: item.name,
        department: refLabel(departments.data, item.departmentId),
      })),
    [candidates, departments.data],
  )

  // The order the table shows (after sorting), so the labels print in it.
  const [order, setOrder] = useState<readonly string[]>([])

  const selected = useMemo(() => {
    const position = new Map(order.map((id, index) => [id, index]))
    return candidates
      .filter((item) => !excluded.has(item.id))
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          (position.get(a.item.id) ?? order.length + a.index) -
          (position.get(b.item.id) ?? order.length + b.index),
      )
      .map((entry) => entry.item)
  }, [candidates, excluded, order])

  const toggle = useCallback((id: string) => {
    setExcluded((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  const setAll = useCallback(
    (select: boolean) => {
      setExcluded((current) => {
        const next = new Set(current)
        for (const item of candidates) {
          if (select) next.delete(item.id)
          else next.add(item.id)
        }
        return next
      })
    },
    [candidates],
  )

  const selection = useMemo<Selection>(
    () => ({
      excluded,
      toggle,
      setAll,
      selectedCount: selected.length,
      total: candidates.length,
    }),
    [excluded, toggle, setAll, selected.length, candidates.length],
  )

  const departmentOptions = useMemo(
    () =>
      departments.data
        .filter((department) => department.isActive || department.id === departmentId)
        .map((department) => ({ value: department.id, label: department.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [departments.data, departmentId],
  )

  const setSearch = (patch: Partial<z.infer<typeof searchSchema>>) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true })

  const download = async () => {
    const job = selected.map((item) => ({
      id: item.id,
      assetId: item.assetId,
      name: item.name,
    }))
    setProgress({ done: 0, total: job.length })
    try {
      // Loaded here, not at the top: the PDF library is large and only
      // needed once someone prints.
      const { generateLabelPdfs } = await import('@/features/labels/label-pdf')
      const files = await generateLabelPdfs(job, (done, total) =>
        setProgress({ done, total }),
      )
      for (const file of files) downloadBlob(file.fileName, file.blob)
      toast.success(
        files.length === 1
          ? `Downloaded ${plural(job.length, 'label', 'labels')}.`
          : `Downloaded ${plural(job.length, 'label', 'labels')} in ${files.length} files.`,
      )
    } catch (error) {
      console.error('Label PDF failed', error)
      toast.error('Could not create the labels. Try again.')
    } finally {
      setProgress(null)
    }
  }

  const loading = items.status === 'idle' || items.status === 'loading'
  const busy = progress !== null
  const missing = preset ? ids.length - candidates.length : 0
  const previewItem = selected[0]
  const fileCount = Math.ceil(selected.length / LABELS_PER_FILE)

  return (
    <SelectionContext value={selection}>
      <PageHeader
        title="QR labels"
        description="Print QR labels for assets: three to a 33 × 106.68 mm strip. Scanning a label in the Operator app opens the asset."
        actions={
          <Button
            disabled={busy || loading || selected.length === 0}
            onClick={() => void download()}
          >
            {busy ? (
              <Loader2Icon className="animate-spin" aria-hidden />
            ) : (
              <DownloadIcon aria-hidden />
            )}
            {busy
              ? `Preparing ${formatCount(progress.done)} of ${formatCount(progress.total)}…`
              : `Download labels (${formatCount(selected.length)})`}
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

      {preset ? (
        <div className="bg-secondary flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2.5 text-sm">
          <p className="min-w-0 flex-1">
            Showing the {plural(candidates.length, 'asset', 'assets')} you chose.
            {missing > 0
              ? ` ${plural(missing, 'asset was', 'assets were')} not found and left out.`
              : ''}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSearch({ ids: undefined })}
          >
            <XIcon aria-hidden />
            Choose other assets
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={departmentId ?? ANY_DEPARTMENT}
            onValueChange={(value) =>
              setSearch({ department: value === ANY_DEPARTMENT ? undefined : value })
            }
          >
            <SelectTrigger aria-label="Filter by department" className="bg-card w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_DEPARTMENT}>All departments</SelectItem>
              {departmentOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative w-full max-w-sm">
            <SearchIcon
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden
            />
            <Input
              type="search"
              aria-label="Search assets"
              placeholder="Search by asset ID or name"
              value={query}
              onChange={(event) => setSearch({ q: event.target.value || undefined })}
              className="bg-card pl-9"
            />
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_auto]">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-muted-foreground text-sm" role="status">
            {loading
              ? 'Loading assets…'
              : `${formatCount(selected.length)} of ${plural(candidates.length, 'asset', 'assets')} selected` +
                (fileCount > 1
                  ? `. Larger jobs are split: this one makes ${fileCount} files of up to ${LABELS_PER_FILE} labels.`
                  : '')}
          </p>
          {loading ? (
            <div className="bg-card flex flex-col gap-2 rounded-lg border p-3">
              {Array.from({ length: 8 }, (_, row) => (
                <Skeleton key={row} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <DataTable
              label="Assets to label"
              data={rows}
              columns={columns}
              getRowId={(row) => row.id}
              onOrderChange={setOrder}
              onRowClick={(row) => toggle(row.id)}
              className="max-h-[calc(100svh-19rem)] min-h-64"
              empty={
                <EmptyState
                  icon={QrCodeIcon}
                  title="No assets to label"
                  description={
                    preset
                      ? 'The selected assets no longer exist. Choose other assets.'
                      : query !== '' || departmentId !== null
                        ? 'Nothing matches this department and search.'
                        : 'Assets appear here once they have been added.'
                  }
                />
              }
            />
          )}
        </div>

        <aside aria-label="Label preview" className="flex flex-col gap-2">
          <p className="text-sm font-medium">Preview</p>
          <div className="bg-muted flex justify-center rounded-lg border p-4">
            {previewItem ? (
              <LabelPreview item={previewItem} />
            ) : (
              <p className="text-muted-foreground w-32 py-10 text-center text-sm">
                Select an asset to see its label.
              </p>
            )}
          </div>
          <p className="text-muted-foreground max-w-40 text-xs">
            Shown four times life size. The code is drawn as shapes, so it prints sharp.
          </p>
        </aside>
      </div>
    </SelectionContext>
  )
}
