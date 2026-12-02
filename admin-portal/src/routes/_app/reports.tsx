import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { doc, getDoc } from 'firebase/firestore'
import {
  Building2Icon,
  CalendarRangeIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  Loader2Icon,
  SlidersHorizontalIcon,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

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
  useLocations,
  useStaff,
} from '@/data/collections'
import { resolveRef } from '@/data/resolve'
import { parseSystemSettings } from '@/data/schema/system'
import { buildCsv, filterItems } from '@/features/reports/csv'
import {
  itemsAsOfQuarterEnd,
  quarterDateRange,
  quarterOf,
  type Quarter,
  type ReportLookups,
} from '@/features/reports/period'
import { downloadBlob, downloadText } from '@/lib/download'
import { db } from '@/lib/firebase'
import { formatCount } from '@/lib/format'
import { ALL_STATUSES, statusLabel } from '@/lib/item-status'

export const Route = createFileRoute('/_app/reports')({
  component: ReportsPage,
})

/** The name printed on reports when `system/config` has no company name. */
const DEFAULT_COMPANY_NAME = 'Q-Auto Inventory'

const QUARTERS: Quarter[] = [1, 2, 3, 4]
const YEARS_BACK = 5

type ReportId = 'quarterly' | 'complete' | 'department' | 'csv' | 'custom'

/** What a report card says under its button. */
interface Notice {
  kind: 'empty' | 'error'
  text: string
}

async function loadCompanyName(): Promise<string> {
  const snapshot = await getDoc(doc(db, 'system', 'config'))
  if (!snapshot.exists()) return DEFAULT_COMPANY_NAME
  const name = parseSystemSettings(snapshot.id, snapshot.data()).companyName?.trim() ?? ''
  return name === '' ? DEFAULT_COMPANY_NAME : name
}

function ReportCard({
  icon: Icon,
  title,
  description,
  notice,
  children,
}: {
  icon: LucideIcon
  title: string
  description: string
  notice: Notice | undefined
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="bg-card flex flex-col gap-4 rounded-xl border p-5 shadow-(--shadow-card)"
    >
      <div className="flex items-start gap-3">
        <div className="bg-secondary flex size-10 shrink-0 items-center justify-center rounded-lg">
          <Icon className="size-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-muted-foreground mt-0.5 text-sm">{description}</p>
        </div>
      </div>
      {children}
      {notice ? (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={
            notice.kind === 'error'
              ? 'bg-danger-muted text-danger rounded-md px-3 py-2 text-sm'
              : 'bg-warning-muted text-warning rounded-md px-3 py-2 text-sm'
          }
        >
          {notice.text}
        </p>
      ) : null}
    </section>
  )
}

function ReportsPage() {
  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()
  const staff = useStaff()
  const locations = useLocations()

  const company = useQuery({
    queryKey: ['system', 'config', 'companyName'],
    queryFn: loadCompanyName,
  })

  const now = useMemo(() => new Date(), [])
  const [quarter, setQuarter] = useState<Quarter>(() => quarterOf(now))
  const [year, setYear] = useState(() => now.getFullYear())
  const [departmentId, setDepartmentId] = useState<string | null>(null)
  const [customDepartmentId, setCustomDepartmentId] = useState<string | null>(null)
  const [customStatus, setCustomStatus] = useState<string | null>(null)

  const [busy, setBusy] = useState<ReportId | null>(null)
  const [notices, setNotices] = useState<Partial<Record<ReportId, Notice>>>({})

  const lookups = useMemo<ReportLookups>(
    () => ({
      departments: departments.data,
      categories: categories.data,
      staff: staff.data.map((member) => ({ id: member.id, name: member.displayName })),
    }),
    [departments.data, categories.data, staff.data],
  )
  // The spreadsheets also name the location, which the PDFs do not print.
  const csvLookups = useMemo(
    () => ({ ...lookups, locations: locations.data }),
    [lookups, locations.data],
  )

  const departmentOptions = useMemo(
    () =>
      // Inactive departments stay on the assets they own, so they can still
      // be reported on.
      departments.data
        .map((department) => ({
          value: department.id,
          label: department.isActive ? department.name : `${department.name} (inactive)`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [departments.data],
  )
  const yearOptions = useMemo(
    () =>
      Array.from({ length: YEARS_BACK + 1 }, (_, index) => {
        const value = String(now.getFullYear() - index)
        return { value, label: value }
      }),
    [now],
  )
  const statusOptions = useMemo(
    () => ALL_STATUSES.map((status) => ({ value: status, label: statusLabel(status) })),
    [],
  )

  const ready = items.status === 'ready'
  const companyName = company.data ?? DEFAULT_COMPANY_NAME

  /**
   * Runs one export: clears its notice, shows the busy state, and reports an
   * empty selection or a failure under the card.
   */
  const run = async (id: ReportId, work: () => Promise<string | Notice>) => {
    setNotices((current) => ({ ...current, [id]: undefined }))
    setBusy(id)
    try {
      const result = await work()
      if (typeof result === 'string') {
        toast.success(`Downloaded ${result}`)
      } else {
        setNotices((current) => ({ ...current, [id]: result }))
      }
    } catch (error) {
      console.error(`Report "${id}" failed`, error)
      toast.error('Could not build the report. Try again.')
      setNotices((current) => ({
        ...current,
        [id]: { kind: 'error', text: 'The report could not be built. Try again.' },
      }))
    } finally {
      setBusy(null)
    }
  }

  const empty = (text: string): Notice => ({ kind: 'empty', text })

  const quarterly = () =>
    run('quarterly', async () => {
      const label = `Q${quarter} ${year}`
      if (itemsAsOfQuarterEnd(items.data, quarter, year).length === 0) {
        return empty(`No assets recorded up to the end of ${label}.`)
      }
      const { buildQuarterlyPdf } = await import('@/features/reports/pdf')
      const blob = await buildQuarterlyPdf({
        items: items.data,
        lookups,
        quarter,
        year,
        companyName,
      })
      const filename = `Q${quarter}_${year}_Asset_Report_${Date.now()}.pdf`
      downloadBlob(blob, filename)
      return filename
    })

  const complete = () =>
    run('complete', async () => {
      if (items.data.length === 0) return empty('There are no assets to report on yet.')
      const { buildSummaryPdf } = await import('@/features/reports/pdf')
      const blob = await buildSummaryPdf({
        items: items.data,
        lookups,
        title: 'Inventory Summary',
        companyName,
      })
      const filename = `asset_summary_${Date.now()}.pdf`
      downloadBlob(blob, filename)
      return filename
    })

  const department = () =>
    run('department', async () => {
      const chosen = resolveRef(departments.data, departmentId)
      if (chosen === null) return empty('Choose a department first.')
      const filtered = filterItems(
        items.data,
        { departmentId: chosen.id, status: null },
        departments.data,
      )
      if (filtered.length === 0) return empty(`No assets belong to ${chosen.name}.`)
      const { buildSummaryPdf } = await import('@/features/reports/pdf')
      const blob = await buildSummaryPdf({
        items: filtered,
        lookups,
        title: `Inventory Summary: ${chosen.name}`,
        companyName,
      })
      const filename = `dept_${chosen.id}_${Date.now()}.pdf`
      downloadBlob(blob, filename)
      return filename
    })

  const fullCsv = () =>
    run('csv', () => {
      if (items.data.length === 0)
        return Promise.resolve(empty('There are no assets to export yet.'))
      const filename = `inventory_export_${Date.now()}.csv`
      downloadText(buildCsv(items.data, csvLookups), filename, 'text/csv')
      return Promise.resolve(filename)
    })

  const customCsv = () =>
    run('custom', () => {
      const filtered = filterItems(
        items.data,
        { departmentId: customDepartmentId, status: customStatus },
        departments.data,
      )
      if (filtered.length === 0) {
        return Promise.resolve(empty('No assets match the selected filters.'))
      }
      const filename = `custom_report_${Date.now()}.csv`
      downloadText(buildCsv(filtered, csvLookups), filename, 'text/csv')
      return Promise.resolve(filename)
    })

  const action = (id: ReportId, label: string, onClick: () => Promise<void>) => (
    <Button
      className="self-start"
      disabled={!ready || busy !== null}
      onClick={() => void onClick()}
    >
      {busy === id ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
      {busy === id ? 'Building…' : label}
    </Button>
  )

  return (
    <>
      <PageHeader
        title="Reports"
        description={
          ready
            ? `PDF reports and CSV exports over ${formatCount(items.data.length)} assets. Files are built in your browser and downloaded.`
            : 'Loading assets…'
        }
      />

      {items.status === 'error' ? (
        <LoadError
          what="the assets"
          message={items.error?.message}
          onRetry={() => itemsCollection.retry()}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportCard
          icon={CalendarRangeIcon}
          title="Quarterly asset report"
          description={`The register as it stood at the end of a quarter: summary figures, distribution by department and category, and every asset. ${quarterDateRange(quarter, year)}.`}
          notice={notices.quarterly}
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField htmlFor="report-quarter" label="Quarter">
              <OptionSelect
                id="report-quarter"
                value={String(quarter)}
                onChange={(value) => setQuarter(Number(value ?? quarter) as Quarter)}
                options={QUARTERS.map((value) => ({
                  value: String(value),
                  label: `Q${value}`,
                }))}
              />
            </FormField>
            <FormField htmlFor="report-year" label="Year">
              <OptionSelect
                id="report-year"
                value={String(year)}
                onChange={(value) => setYear(Number(value ?? year))}
                options={yearOptions}
              />
            </FormField>
          </div>
          {action('quarterly', 'Download quarterly PDF', quarterly)}
        </ReportCard>

        <ReportCard
          icon={FileTextIcon}
          title="Complete assets report"
          description="Every asset in one PDF, with totals for active and assigned assets."
          notice={notices.complete}
        >
          {action('complete', 'Download assets PDF', complete)}
        </ReportCard>

        <ReportCard
          icon={Building2Icon}
          title="Department report"
          description="The same PDF for one department, including assets that store the department by name."
          notice={notices.department}
        >
          <FormField htmlFor="report-department" label="Department">
            <OptionSelect
              id="report-department"
              value={departmentId}
              onChange={setDepartmentId}
              options={departmentOptions}
              placeholder="Choose a department"
            />
          </FormField>
          {action('department', 'Download department PDF', department)}
        </ReportCard>

        <ReportCard
          icon={FileSpreadsheetIcon}
          title="Full CSV export"
          description="Every asset as a spreadsheet file that opens in Excel, Arabic text included."
          notice={notices.csv}
        >
          {action('csv', 'Download CSV', fullCsv)}
        </ReportCard>

        <ReportCard
          icon={SlidersHorizontalIcon}
          title="Custom CSV export"
          description="The same spreadsheet, limited to a department, a status, or both."
          notice={notices.custom}
        >
          <div className="grid grid-cols-2 gap-3">
            <FormField htmlFor="custom-department" label="Department">
              <OptionSelect
                id="custom-department"
                value={customDepartmentId}
                onChange={setCustomDepartmentId}
                options={departmentOptions}
                noneLabel="Any department"
              />
            </FormField>
            <FormField htmlFor="custom-status" label="Status">
              <OptionSelect
                id="custom-status"
                value={customStatus}
                onChange={setCustomStatus}
                options={statusOptions}
                noneLabel="Any status"
              />
            </FormField>
          </div>
          {action('custom', 'Download custom CSV', customCsv)}
        </ReportCard>
      </div>
    </>
  )
}
