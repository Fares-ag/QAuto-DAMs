import { createFileRoute, Link, useBlocker } from '@tanstack/react-router'
import {
  CheckCircle2Icon,
  CircleAlertIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  Loader2Icon,
  UploadIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'

import { advanceAssetCounter } from '@/data/assets'
import { useAdmin } from '@/auth/use-auth'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTable } from '@/components/data-table'
import { createColumns } from '@/components/data-table-columns'
import { FormField } from '@/components/form-field'
import { LoadError } from '@/components/load-error'
import { OptionSelect } from '@/components/option-select'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  itemsCollection,
  useCategories,
  useDepartments,
  useItems,
} from '@/data/collections'
import { downloadText } from '@/features/import/download'
import {
  ImportFormatError,
  parseVehicleRows,
  type ParsedVehicle,
  type VehicleParseResult,
} from '@/features/import/parse'
import {
  hasNoDataRows,
  planImport,
  skippedRowsCsv,
  type SkippedRow,
} from '@/features/import/plan'
import {
  readFirstSheet,
  writeImport,
  type ImportProgress,
  type ImportResult,
} from '@/features/import/write'
import { formatCount } from '@/lib/format'
import { CREATABLE_STATUSES, ItemStatus, statusLabel } from '@/lib/item-status'

export const Route = createFileRoute('/_app/import')({
  component: ImportPage,
})

type Stage =
  | { step: 'choose' }
  | { step: 'review'; fileName: string; parsed: VehicleParseResult }
  | { step: 'importing'; fileName: string; progress: ImportProgress }
  | { step: 'done'; fileName: string; result: ImportResult; skipped: SkippedRow[] }

const VALUE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

const column = createColumns<ParsedVehicle>()

const previewColumns = column.columns([
  column.accessor('sheetRow', { header: 'Row', size: 70 }),
  column.accessor('assetId', {
    header: 'Asset ID',
    size: 150,
    sortFn: 'alphanumeric',
    cell: (info) => (
      <span className="font-mono text-xs font-semibold">{info.getValue()}</span>
    ),
  }),
  column.accessor('name', { header: 'Name', size: 240, sortFn: 'text' }),
  column.accessor((row) => row.model ?? '', {
    id: 'model',
    header: 'Model',
    size: 180,
    sortFn: 'text',
    cell: (info) => info.getValue() || '—',
  }),
  column.accessor((row) => row.assignedTo ?? '', {
    id: 'assignedTo',
    header: 'Assigned to',
    size: 170,
    sortFn: 'text',
    cell: (info) => info.getValue() || '—',
  }),
  column.accessor((row) => row.currentValue ?? undefined, {
    id: 'currentValue',
    header: 'Current value',
    size: 140,
    sortUndefined: 'last',
    cell: (info) => {
      const value = info.getValue()
      return value === undefined ? '—' : `QAR ${VALUE.format(value)}`
    },
  }),
])

const MAX_LISTED = 10

function SkippedList({ rows }: { rows: readonly SkippedRow[] }) {
  if (rows.length === 0) return null
  return (
    <div>
      <ul className="text-muted-foreground list-disc space-y-0.5 pl-5 text-sm">
        {rows.slice(0, MAX_LISTED).map((row) => (
          <li key={`${row.sheetRow}-${row.reason}`}>{row.message}</li>
        ))}
      </ul>
      {rows.length > MAX_LISTED ? (
        <p className="text-muted-foreground mt-1 pl-5 text-sm">
          …and {formatCount(rows.length - MAX_LISTED)} more. Download the list to see them
          all.
        </p>
      ) : null}
    </div>
  )
}

function ImportPage() {
  const admin = useAdmin()
  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()

  const [stage, setStage] = useState<Stage>({ step: 'choose' })
  const [reading, setReading] = useState(false)
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const [departmentId, setDepartmentId] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [status, setStatus] = useState<string>(ItemStatus.active)
  const [confirming, setConfirming] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const importing = stage.step === 'importing'

  // Leaving mid-import would cut it off between batches: closing or reloading
  // the tab asks first, and moving to another page of the portal (sidebar,
  // search, back button) is refused until it has finished.
  useEffect(() => {
    if (!importing) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [importing])
  useBlocker({
    disabled: !importing,
    enableBeforeUnload: false,
    shouldBlockFn: () => {
      toast.error('The import is still running. Stay on this page until it finishes.', {
        id: 'import-running',
      })
      return true
    },
  })

  const departmentOptions = useMemo(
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
        .filter((category) => category.isActive)
        .map((category) => ({ value: category.id, label: category.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [categories.data],
  )
  const statusOptions = useMemo(
    () => CREATABLE_STATUSES.map((value) => ({ value, label: statusLabel(value) })),
    [],
  )

  const parsed = stage.step === 'review' ? stage.parsed : null
  const inventoryReady = items.status === 'ready'
  const plan = useMemo(
    () =>
      parsed === null
        ? null
        : planImport(
            parsed,
            items.data.map((item) => item.assetId),
          ),
    [parsed, items.data],
  )

  const onFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Let the same file be picked again after a fix.
    event.target.value = ''
    if (!file) return

    setFileProblem(null)
    setReading(true)
    try {
      const sheet = await readFirstSheet(file)
      const result = parseVehicleRows(sheet)
      if (hasNoDataRows(result)) {
        // Headers only (or headers and blank rows): there is nothing to review.
        setStage({ step: 'choose' })
        setFileProblem(
          `${file.name} has a header row but no data rows. Add the vehicles under the headers, save the workbook, and choose it again.`,
        )
        return
      }
      setStage({ step: 'review', fileName: file.name, parsed: result })
    } catch (error) {
      setStage({ step: 'choose' })
      if (error instanceof ImportFormatError) {
        setFileProblem(error.message)
      } else {
        console.error('Could not read the spreadsheet', error)
        setFileProblem(
          'Could not read this file. It must be an Excel workbook (.xlsx) that is not password-protected.',
        )
      }
    } finally {
      setReading(false)
    }
  }

  const runImport = async () => {
    if (stage.step !== 'review' || plan === null) return
    if (departmentId === null || categoryId === null) return
    const { fileName } = stage
    const rows = plan.toImport
    const skipped = plan.skipped

    setStage({ step: 'importing', fileName, progress: { done: 0, total: rows.length } })
    try {
      const result = await writeImport({
        rows,
        mapping: { departmentId, categoryId, status },
        actorId: admin.user.uid,
        onProgress: (progress) => setStage({ step: 'importing', fileName, progress }),
        // Keep the next suggested asset ID ahead of what was just imported.
        onImported: advanceAssetCounter,
      })
      setStage({ step: 'done', fileName, result, skipped })
      if (result.imported.length === 0) {
        toast.error('Nothing was imported. See the reasons on the page.')
      } else if (result.failed.length === 0) {
        toast.success(
          `Imported ${formatCount(result.imported.length)} ${result.imported.length === 1 ? 'asset' : 'assets'}.`,
        )
      } else {
        toast.error(
          `${formatCount(result.failed.length)} rows could not be imported. Download the list for details.`,
        )
      }
    } catch (error) {
      console.error('Import failed', error)
      toast.error(
        'The import stopped unexpectedly. Check All assets before trying again.',
      )
      setStage({ step: 'choose' })
    }
  }

  const startOver = () => {
    setStage({ step: 'choose' })
    setFileProblem(null)
  }

  const mappingChosen = departmentId !== null && categoryId !== null
  const departmentName =
    departmentOptions.find((option) => option.value === departmentId)?.label ?? ''
  const categoryName =
    categoryOptions.find((option) => option.value === categoryId)?.label ?? ''

  return (
    <>
      <PageHeader
        title="Import"
        description="Add vehicles in bulk from an Excel workbook. You review exactly what will be created before anything is saved."
      />

      {items.status === 'error' ? (
        <LoadError
          what="the inventory"
          message={items.error?.message}
          onRetry={() => itemsCollection.retry()}
        />
      ) : null}

      <input
        ref={fileInput}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        aria-label="Excel workbook"
        className="sr-only"
        onChange={(event) => void onFileChosen(event)}
      />

      {stage.step === 'choose' ? (
        <section className="bg-card flex flex-col items-center gap-3 rounded-xl border px-6 py-12 text-center shadow-(--shadow-card)">
          <div className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
            <FileSpreadsheetIcon className="size-5" aria-hidden />
          </div>
          <h2 className="text-base font-semibold">Choose an Excel workbook (.xlsx)</h2>
          <p className="text-muted-foreground max-w-xl text-sm">
            The first sheet is read. Its first row must be column headers, with at least
            one of <strong>Plate</strong>, <strong>Name</strong> or <strong>Model</strong>
            . <strong>Assigned to</strong> and <strong>Value</strong> are read too. The
            plate becomes the asset ID.
          </p>
          <Button disabled={reading} onClick={() => fileInput.current?.click()}>
            {reading ? (
              <Loader2Icon className="animate-spin" aria-hidden />
            ) : (
              <UploadIcon aria-hidden />
            )}
            {reading ? 'Reading…' : 'Choose file'}
          </Button>
          {fileProblem ? (
            <p
              role="alert"
              className="bg-danger-muted text-danger max-w-xl rounded-md px-3 py-2 text-sm"
            >
              {fileProblem}
            </p>
          ) : null}
        </section>
      ) : null}

      {stage.step === 'review' && plan !== null ? (
        <>
          <section
            aria-label="Summary"
            className="bg-card flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <div className="min-w-0">
              <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                File
              </p>
              <p className="truncate text-sm font-medium">{stage.fileName}</p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                To import
              </p>
              <p data-testid="import-count" className="text-2xl font-extrabold">
                {formatCount(plan.toImport.length)}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                Skipped
              </p>
              <p data-testid="skipped-count" className="text-2xl font-extrabold">
                {formatCount(plan.skipped.length)}
              </p>
            </div>
            {plan.blankRowsSkipped > 0 ? (
              <p className="text-muted-foreground text-sm">
                {formatCount(plan.blankRowsSkipped)} blank{' '}
                {plan.blankRowsSkipped === 1 ? 'row' : 'rows'} ignored
              </p>
            ) : null}
            <div className="flex-1" />
            <Button variant="outline" onClick={() => fileInput.current?.click()}>
              Choose a different file
            </Button>
          </section>

          {!inventoryReady ? (
            <p
              role="status"
              className="text-muted-foreground flex items-center gap-2 text-sm"
            >
              <Loader2Icon className="size-4 animate-spin" aria-hidden />
              Checking the rows against the inventory…
            </p>
          ) : null}

          <section
            aria-labelledby="import-mapping"
            className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <h2 id="import-mapping" className="text-base font-semibold">
              Where the new assets go
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Every imported row gets this department, category and status.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <FormField htmlFor="import-department" label="Department">
                <OptionSelect
                  id="import-department"
                  value={departmentId}
                  onChange={setDepartmentId}
                  options={departmentOptions}
                  placeholder="Choose a department"
                />
              </FormField>
              <FormField htmlFor="import-category" label="Category">
                <OptionSelect
                  id="import-category"
                  value={categoryId}
                  onChange={setCategoryId}
                  options={categoryOptions}
                  placeholder="Choose a category"
                />
              </FormField>
              <FormField htmlFor="import-status" label="Status">
                <OptionSelect
                  id="import-status"
                  value={status}
                  onChange={(value) => setStatus(value ?? ItemStatus.active)}
                  options={statusOptions}
                />
              </FormField>
            </div>
          </section>

          {plan.skipped.length > 0 ? (
            <section
              aria-labelledby="import-skipped"
              className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="import-skipped" className="text-base font-semibold">
                  {formatCount(plan.skipped.length)}{' '}
                  {plan.skipped.length === 1 ? 'row' : 'rows'} will be skipped
                </h2>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadText('import_skipped_rows.csv', skippedRowsCsv(plan.skipped))
                  }
                >
                  <DownloadIcon aria-hidden />
                  Download the list
                </Button>
              </div>
              <div className="mt-3">
                <SkippedList rows={plan.skipped} />
              </div>
            </section>
          ) : null}

          <section aria-labelledby="import-preview" className="flex flex-col gap-3">
            <h2 id="import-preview" className="text-base font-semibold">
              Rows to import
            </h2>
            <DataTable
              label="Rows to import"
              data={plan.toImport}
              columns={previewColumns}
              getRowId={(row) => String(row.sheetRow)}
              className="max-h-[28rem] min-h-40"
              empty={
                <p className="text-muted-foreground px-6 py-10 text-center text-sm">
                  Nothing to import: every row is already in the inventory or repeats
                  another row.
                </p>
              }
            />
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              disabled={!mappingChosen || !inventoryReady || plan.toImport.length === 0}
              onClick={() => setConfirming(true)}
            >
              Import {formatCount(plan.toImport.length)}{' '}
              {plan.toImport.length === 1 ? 'asset' : 'assets'}
            </Button>
            {!mappingChosen && plan.toImport.length > 0 ? (
              <p className="text-muted-foreground text-sm">
                Choose a department and a category first.
              </p>
            ) : null}
          </div>

          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Import ${formatCount(plan.toImport.length)} ${plan.toImport.length === 1 ? 'asset' : 'assets'}?`}
            description={`They are created in ${departmentName}, category ${categoryName}, with status ${statusLabel(status)}. This cannot be undone in one step: each asset would have to be deleted individually.`}
            confirmLabel="Import"
            onConfirm={() => {
              // The dialog closes at once; progress is shown on the page.
              void runImport()
              return Promise.resolve()
            }}
          />
        </>
      ) : null}

      {stage.step === 'importing' ? (
        <section
          role="status"
          className="bg-card flex flex-col gap-3 rounded-xl border p-6 shadow-(--shadow-card)"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Loader2Icon className="size-4 animate-spin" aria-hidden />
            Importing… {formatCount(stage.progress.done)} of{' '}
            {formatCount(stage.progress.total)}
          </h2>
          <div className="bg-muted h-2 overflow-hidden rounded-full" aria-hidden>
            <div
              className="bg-primary h-full rounded-full transition-[width]"
              style={{
                width: `${stage.progress.total === 0 ? 0 : (stage.progress.done / stage.progress.total) * 100}%`,
              }}
            />
          </div>
          <p className="text-muted-foreground text-sm">
            Keep this page open until it finishes.
          </p>
        </section>
      ) : null}

      {stage.step === 'done' ? (
        <section
          aria-label="Import result"
          className="bg-card flex flex-col gap-4 rounded-xl border p-6 shadow-(--shadow-card)"
        >
          {stage.result.imported.length === 0 ? (
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <CircleAlertIcon className="text-warning size-5" aria-hidden />
              Nothing was imported from {stage.fileName}
            </h2>
          ) : (
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <CheckCircle2Icon className="text-success size-5" aria-hidden />
              Imported {formatCount(stage.result.imported.length)}{' '}
              {stage.result.imported.length === 1 ? 'asset' : 'assets'} from{' '}
              {stage.fileName}
            </h2>
          )}

          {stage.result.followUpFailed ? (
            <p
              role="status"
              className="bg-warning-muted text-warning rounded-md px-3 py-2 text-sm"
            >
              The assets were saved, but the next suggested asset ID could not be updated.
              When you next add an asset, check the suggested ID before using it.
            </p>
          ) : null}

          {stage.result.failed.length > 0 ? (
            <div
              role="alert"
              className="bg-danger-muted text-danger rounded-md px-3 py-2"
            >
              <p className="text-sm font-semibold">
                {formatCount(stage.result.failed.length)}{' '}
                {stage.result.failed.length === 1 ? 'row was' : 'rows were'} not imported.
              </p>
              <p className="text-sm">{stage.result.failed[0]?.message}</p>
            </div>
          ) : null}

          {stage.skipped.length > 0 ? (
            <div>
              <p className="text-sm font-medium">
                {formatCount(stage.skipped.length)}{' '}
                {stage.skipped.length === 1 ? 'row was' : 'rows were'} skipped
              </p>
              <div className="mt-2">
                <SkippedList rows={stage.skipped} />
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {stage.result.failed.length + stage.skipped.length > 0 ? (
              <Button
                variant="outline"
                onClick={() =>
                  downloadText(
                    'import_skipped_rows.csv',
                    skippedRowsCsv(
                      [...stage.skipped, ...stage.result.failed].sort(
                        (a, b) => a.sheetRow - b.sheetRow,
                      ),
                    ),
                  )
                }
              >
                <DownloadIcon aria-hidden />
                Download rows not imported
              </Button>
            ) : null}
            <Button variant="outline" onClick={startOver}>
              Import another file
            </Button>
            <Button asChild>
              <Link to="/assets">View all assets</Link>
            </Button>
          </div>
        </section>
      ) : null}
    </>
  )
}
