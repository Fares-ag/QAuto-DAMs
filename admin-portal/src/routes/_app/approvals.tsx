import { createFileRoute, Link } from '@tanstack/react-router'
import { CheckIcon, ClipboardCheckIcon, XIcon } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTable } from '@/components/data-table'
import { createColumns } from '@/components/data-table-columns'
import { EmptyState } from '@/components/empty-state'
import { FormField } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { setAssetStatus } from '@/data/assets'
import { useCategories, useDepartments, useItems } from '@/data/collections'
import { describeError } from '@/data/functions'
import { refLabel } from '@/data/resolve'
import { formatDate, plural } from '@/lib/format'
import { ItemStatus, normalizeStatus } from '@/lib/item-status'

export const Route = createFileRoute('/_app/approvals')({
  component: ApprovalsPage,
})

interface PendingRow {
  id: string
  assetId: string
  name: string
  category: string
  department: string
  added: Date | undefined
}

const column = createColumns<PendingRow>()

function ApprovalsPage() {
  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()

  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [rejecting, setRejecting] = useState<PendingRow[] | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const deciding = useRef(false)

  const rows = useMemo<PendingRow[]>(
    () =>
      items.data
        .filter((item) => normalizeStatus(item.status) === ItemStatus.pending)
        .map((item) => ({
          id: item.id,
          assetId: item.assetId,
          name: item.name,
          category: refLabel(categories.data, item.categoryId),
          department: refLabel(departments.data, item.departmentId),
          added: item.createdAt ?? undefined,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [items.data, categories.data, departments.data],
  )
  const chosen = rows.filter((row) => selected.has(row.id))

  const approve = async (targets: PendingRow[]) => {
    // A second click before the first write lands would write a second
    // history row for the same decision.
    if (deciding.current) return
    deciding.current = true
    setBusy(true)
    try {
      await setAssetStatus(
        targets.map((row) => row.id),
        ItemStatus.active,
      )
      toast.success(
        targets.length === 1
          ? `Approved ${targets[0]?.name}.`
          : `Approved ${plural(targets.length, 'asset', 'assets')}.`,
      )
      setSelected(new Set())
    } catch (error) {
      toast.error(describeError(error, 'Could not approve. Try again.'))
    } finally {
      deciding.current = false
      setBusy(false)
    }
  }

  const reject = async () => {
    const targets = rejecting ?? []
    try {
      await setAssetStatus(
        targets.map((row) => row.id),
        ItemStatus.rejected,
        reason,
      )
      toast.success(
        targets.length === 1
          ? `Rejected ${targets[0]?.name}.`
          : `Rejected ${plural(targets.length, 'asset', 'assets')}.`,
      )
      setSelected(new Set())
      setReason('')
    } catch (error) {
      toast.error(describeError(error, 'Could not reject. Try again.'))
      throw error
    }
  }

  const columns = useMemo(
    () =>
      column.columns([
        column.accessor('assetId', {
          header: 'Asset ID',
          size: 150,
          sortFn: 'alphanumeric',
          cell: (info) => (
            <Link
              to="/assets/$id"
              params={{ id: info.row.original.id }}
              className="font-mono text-xs font-semibold underline-offset-4 hover:underline"
            >
              {info.getValue()}
            </Link>
          ),
        }),
        column.accessor('name', {
          header: 'Name',
          size: 240,
          sortFn: 'text',
          cell: (info) => <span className="font-medium">{info.getValue()}</span>,
        }),
        column.accessor('category', { header: 'Category', size: 150, sortFn: 'text' }),
        column.accessor('department', {
          header: 'Department',
          size: 150,
          sortFn: 'text',
        }),
        column.accessor('added', {
          header: 'Added',
          size: 120,
          sortFn: 'datetime',
          sortUndefined: 'last',
          cell: (info) => formatDate(info.getValue()),
        }),
        column.display({
          id: 'decision',
          header: () => <span className="sr-only">Decision</span>,
          size: 200,
          enableSorting: false,
          cell: (info) => {
            const row = info.row.original
            return (
              <span className="flex gap-2">
                <Button
                  size="sm"
                  aria-label={`Approve ${row.name}`}
                  disabled={busy}
                  onClick={() => void approve([row])}
                >
                  <CheckIcon aria-hidden />
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Reject ${row.name}`}
                  disabled={busy}
                  onClick={() => setRejecting([row])}
                >
                  <XIcon aria-hidden />
                  Reject
                </Button>
              </span>
            )
          },
        }),
      ]),
    // approve only uses state setters and the rows passed to it.
    [busy],
  )

  const loading = items.status === 'idle' || items.status === 'loading'

  return (
    <>
      <PageHeader
        title="Approvals"
        description={
          loading
            ? 'Loading…'
            : rows.length === 0
              ? 'Nothing is waiting for approval.'
              : `${plural(rows.length, 'asset is', 'assets are')} waiting for approval.`
        }
        actions={
          chosen.length > 0 ? (
            <>
              <Button disabled={busy} onClick={() => void approve(chosen)}>
                <CheckIcon aria-hidden />
                Approve {chosen.length} selected
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setRejecting(chosen)}
              >
                <XIcon aria-hidden />
                Reject {chosen.length} selected
              </Button>
            </>
          ) : undefined
        }
      />

      {loading ? (
        <Skeleton className="h-64 w-full rounded-lg" />
      ) : (
        <DataTable
          label="Pending assets"
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          selection={{ selected, onChange: setSelected }}
          className="max-h-[calc(100svh-14rem)] min-h-64"
          empty={
            <EmptyState
              icon={ClipboardCheckIcon}
              title="All caught up"
              description="New assets added as Pending will appear here for a decision."
            />
          }
        />
      )}

      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(open) => {
          if (open) return
          setRejecting(null)
          // A reason typed for one asset must not carry over to the next.
          setReason('')
        }}
        title={
          rejecting?.length === 1
            ? `Reject ${rejecting[0]?.name}?`
            : `Reject ${plural(rejecting?.length ?? 0, 'asset', 'assets')}?`
        }
        description={
          <div className="flex flex-col gap-3">
            <p>
              Rejected assets stay in the inventory with the status Rejected. They leave
              this list; to bring one back, change its status on the asset’s page.
            </p>
            <FormField htmlFor="reject-reason" label="Reason" optional>
              <Textarea
                id="reject-reason"
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </FormField>
          </div>
        }
        confirmLabel="Reject"
        destructive
        onConfirm={reject}
      />
    </>
  )
}
