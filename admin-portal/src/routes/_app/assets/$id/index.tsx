import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  DownloadIcon,
  ImageUpIcon,
  LogInIcon,
  LogOutIcon,
  PencilIcon,
  PlusIcon,
  QrCodeIcon,
  Trash2Icon,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AssetError,
  deleteAsset,
  setAssetField,
  setAssetStatus,
  uploadAssetPhoto,
  uploadQrImage,
} from '@/data/assets'
import {
  itemsCollection,
  useCategories,
  useDepartments,
  useItems,
  useLocations,
  useStaff,
} from '@/data/collections'
import { describeError } from '@/data/functions'
import { refLabel } from '@/data/resolve'
import { isCheckedOut, isOverdue } from '@/data/schema/item'
import {
  numberFromUnknown,
  parseTimestamp,
  stringFromUnknown,
} from '@/data/schema/lenient'
import {
  CommentsPanel,
  HistoryPanel,
  IssuesPanel,
} from '@/features/assets/activity-panels'
import { CheckInDialog, CheckOutDialog } from '@/features/assets/custody-dialogs'
import { ASSET_FIELDS, ASSET_SECTIONS, type AssetField } from '@/features/assets/fields'
import { ReminderDialog } from '@/features/assets/reminder-dialog'
import { qrPayload, qrPngDataUrl, qrPngFileName } from '@/features/labels/qr'
import { downloadBlob } from '@/lib/download'
import { formatCount, formatDate } from '@/lib/format'
import { ALL_STATUSES, normalizeStatus, statusLabel } from '@/lib/item-status'

export const Route = createFileRoute('/_app/assets/$id/')({
  component: AssetPage,
})

const TABS = ['History', 'Comments', 'Issues'] as const

function AssetPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()
  const staff = useStaff()

  const [tab, setTab] = useState<(typeof TABS)[number]>('History')
  const [checkingOut, setCheckingOut] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [addingReminder, setAddingReminder] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [makingQr, setMakingQr] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const staffNames = useMemo(
    () => staff.data.map((member) => ({ id: member.id, name: member.displayName })),
    [staff.data],
  )
  const staffOptions = useMemo(
    () =>
      staff.data
        .filter((member) => member.isActive)
        .map((member) => ({ value: member.id, label: member.displayName }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [staff.data],
  )

  const item = items.data.find((entry) => entry.id === id) ?? null

  if (items.status === 'idle' || items.status === 'loading') {
    return <Skeleton className="h-96 w-full rounded-xl" />
  }
  // A failed load is not "not found": the asset may well exist.
  if (items.status === 'error' && item === null) {
    return (
      <LoadError
        what="this asset"
        message={items.error?.message}
        onRetry={() => itemsCollection.retry()}
      />
    )
  }
  if (item === null) {
    return (
      <EmptyState
        title="Asset not found"
        description="It may have been deleted, or the link is wrong."
        action={
          <Button asChild>
            <Link to="/assets">Back to all assets</Link>
          </Button>
        }
      />
    )
  }

  const display = (field: AssetField): string => {
    const raw = field.read(item)
    switch (field.type) {
      case 'bool':
        return raw === true ? 'Yes' : 'No'
      case 'date':
      case 'isoDate':
        return formatDate(parseTimestamp(raw))
      case 'int':
      case 'number': {
        const number = numberFromUnknown(raw)
        return number === null ? '—' : formatCount(number)
      }
      case 'status':
        // Same reading as the badge: legacy "available" is Active.
        return statusLabel(normalizeStatus(item.status))
      case 'category':
        return refLabel(categories.data, item.categoryId)
      case 'department':
        return refLabel(departments.data, item.departmentId)
      case 'location':
        return refLabel(locations.data, item.locationId)
      case 'staff':
        return refLabel(staffNames, item.assignedTo, 'Unassigned')
      default:
        return stringFromUnknown(raw) ?? '—'
    }
  }

  const changeStatus = (status: string) => {
    setAssetStatus([item.id], status)
      .then(() => toast.success(`Status changed to ${statusLabel(status)}.`))
      .catch((error: unknown) =>
        toast.error(describeError(error, 'Could not change the status. Try again.')),
      )
  }

  const onPhoto = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      const url = await uploadAssetPhoto(item.id, file)
      await setAssetField(item.id, 'thumbnailUrl', url)
      toast.success('Photo updated.')
    } catch (error) {
      toast.error(
        error instanceof AssetError
          ? error.message
          : describeError(error, 'Could not upload the photo. Try again.'),
      )
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  // The QR encodes the same payload the Operator app's scanner reads.
  const qrBlob = async () => {
    const dataUrl = await qrPngDataUrl(qrPayload(item))
    return (await fetch(dataUrl)).blob()
  }
  const downloadQr = async () => {
    try {
      downloadBlob(await qrBlob(), qrPngFileName(item.assetId))
    } catch (error) {
      console.error('QR download failed', error)
      toast.error('Could not create the QR code. Try again.')
    }
  }
  const saveQr = async () => {
    setMakingQr(true)
    try {
      const url = await uploadQrImage(item.id, await qrBlob())
      await setAssetField(item.id, 'qrCodeUrl', url)
      toast.success('QR code saved. The asset now counts as tagged.')
    } catch (error) {
      toast.error(describeError(error, 'Could not save the QR code. Try again.'))
    } finally {
      setMakingQr(false)
    }
  }

  const held = isCheckedOut(item)
  const overdue = isOverdue(item)
  const reminders = Array.isArray(item.customFields?.reminders)
    ? (item.customFields.reminders as unknown[])
    : []

  return (
    <>
      <div>
        <Link
          to="/assets"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          All assets
        </Link>
        <header className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">{item.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono font-semibold">{item.assetId}</span>
              <StatusBadge status={item.status} />
              {held ? (
                <span
                  className="rounded-full px-2 py-0.5 text-xs font-semibold"
                  style={{
                    color: `var(--status-${overdue ? 'rejected' : 'maintenance'})`,
                    backgroundColor: `var(--status-${overdue ? 'rejected' : 'maintenance'}-bg)`,
                  }}
                >
                  Checked out{item.checkedOutToName ? ` to ${item.checkedOutToName}` : ''}
                  {item.dueBackAt
                    ? overdue
                      ? ` · overdue since ${formatDate(item.dueBackAt)}`
                      : ` · due ${formatDate(item.dueBackAt)}`
                    : ''}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {held ? (
              <Button variant="outline" onClick={() => setCheckingIn(true)}>
                <LogInIcon aria-hidden />
                Check in
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setCheckingOut(true)}>
                <LogOutIcon aria-hidden />
                Check out
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  Change status
                  <ChevronDownIcon aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {ALL_STATUSES.filter(
                  (status) => status !== normalizeStatus(item.status),
                ).map((status) => (
                  <DropdownMenuItem key={status} onSelect={() => changeStatus(status)}>
                    {statusLabel(status)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button asChild>
              <Link to="/assets/$id/edit" params={{ id: item.id }}>
                <PencilIcon aria-hidden />
                Edit
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete asset"
              onClick={() => setDeleting(true)}
            >
              <Trash2Icon />
            </Button>
          </div>
        </header>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {ASSET_SECTIONS.map((section) => {
            const fields = ASSET_FIELDS.filter(
              (field) =>
                field.section === section &&
                field.key !== 'name' &&
                field.key !== 'assetId',
            )
            return (
              <section
                key={section}
                aria-label={section}
                className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
              >
                <h2 className="text-base font-semibold">{section}</h2>
                <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {fields.map((field) => (
                    <div key={field.key} className="min-w-0">
                      <dt className="text-muted-foreground text-xs font-medium">
                        {field.label}
                      </dt>
                      <dd className="text-sm break-words whitespace-pre-wrap">
                        {display(field)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          })}

          <section
            aria-label="Reminders"
            className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">Reminders</h2>
              <Button variant="outline" size="sm" onClick={() => setAddingReminder(true)}>
                <PlusIcon aria-hidden />
                Add reminder
              </Button>
            </div>
            {reminders.length === 0 ? (
              <p className="text-muted-foreground mt-3 text-sm">No reminders yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y">
                {reminders.map((entry, index) => {
                  const reminder = (entry ?? {}) as Record<string, unknown>
                  return (
                    <li key={index} className="py-2 text-sm">
                      <span className="font-medium">
                        {stringFromUnknown(reminder.title) ?? 'Reminder'}
                      </span>
                      <span className="text-muted-foreground">
                        {' · '}
                        {formatDate(parseTimestamp(reminder.date), 'no date')}
                      </span>
                      {stringFromUnknown(reminder.notes) ? (
                        <p className="text-muted-foreground">
                          {stringFromUnknown(reminder.notes)}
                        </p>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          <section
            aria-label="Photo"
            className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <h2 className="text-base font-semibold">Photo</h2>
            {item.thumbnailUrl ? (
              <img
                src={item.thumbnailUrl}
                alt={`Photo of ${item.name}`}
                className="bg-muted mt-3 aspect-video w-full rounded-md object-cover"
              />
            ) : (
              <p className="text-muted-foreground mt-3 text-sm">No photo yet.</p>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Choose a photo"
              onChange={(event) => void onPhoto(event.target.files?.[0])}
            />
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImageUpIcon aria-hidden />
              {uploading
                ? 'Uploading…'
                : item.thumbnailUrl
                  ? 'Replace photo'
                  : 'Add photo'}
            </Button>
          </section>

          <section
            aria-label="QR code"
            className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <h2 className="text-base font-semibold">QR code</h2>
            {item.qrCodeUrl ? (
              <img
                src={item.qrCodeUrl}
                alt={`QR code for ${item.assetId}`}
                className="mt-3 size-36 rounded-md border bg-white p-2"
              />
            ) : (
              <p className="text-muted-foreground mt-3 text-sm">
                No QR code saved yet, so this asset counts as untagged.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={makingQr}
                onClick={() => void saveQr()}
              >
                <QrCodeIcon aria-hidden />
                {makingQr
                  ? 'Saving…'
                  : item.qrCodeUrl
                    ? 'Regenerate'
                    : 'Generate QR code'}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void downloadQr()}>
                <DownloadIcon aria-hidden />
                Download PNG
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/labels" search={{ ids: item.id }}>
                  Print label
                </Link>
              </Button>
            </div>
          </section>

          <section
            aria-label="Activity"
            className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
          >
            <div
              role="tablist"
              aria-label="Activity"
              className="mb-4 flex gap-1 border-b"
            >
              {TABS.map((name, index) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  id={`activity-tab-${name}`}
                  aria-controls="activity-panel"
                  aria-selected={tab === name}
                  tabIndex={tab === name ? 0 : -1}
                  onClick={() => setTab(name)}
                  onKeyDown={(event) => {
                    const step =
                      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                    if (step === 0) return
                    event.preventDefault()
                    const next = TABS[(index + step + TABS.length) % TABS.length]
                    if (next === undefined) return
                    setTab(next)
                    document.getElementById(`activity-tab-${next}`)?.focus()
                  }}
                  className={
                    tab === name
                      ? 'border-primary -mb-px border-b-2 px-3 py-2 text-sm font-semibold'
                      : 'text-muted-foreground hover:text-foreground -mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium'
                  }
                >
                  {name}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              id="activity-panel"
              aria-labelledby={`activity-tab-${tab}`}
            >
              {tab === 'History' ? <HistoryPanel itemId={item.id} /> : null}
              {tab === 'Comments' ? <CommentsPanel itemId={item.id} /> : null}
              {tab === 'Issues' ? <IssuesPanel itemId={item.id} /> : null}
            </div>
          </section>
        </aside>
      </div>

      <CheckOutDialog
        open={checkingOut}
        item={item}
        staff={staffOptions}
        onClose={() => setCheckingOut(false)}
      />
      <CheckInDialog open={checkingIn} item={item} onClose={() => setCheckingIn(false)} />
      <ReminderDialog
        open={addingReminder}
        itemId={item.id}
        itemName={item.name}
        onClose={() => setAddingReminder(false)}
      />

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${item.name}?`}
        description={
          <>
            The asset <span className="font-mono">{item.assetId}</span> is removed from
            the inventory for everyone. Its history is kept, but its comments, issues and
            photos are no longer reachable. To take it out of service and keep the record,
            change its status to Retired instead.
          </>
        }
        confirmLabel="Delete asset"
        destructive
        onConfirm={async () => {
          try {
            await deleteAsset(item)
            toast.success(`Deleted ${item.name}.`)
            await navigate({ to: '/assets' })
          } catch (error) {
            toast.error(describeError(error, 'Could not delete the asset. Try again.'))
            throw error
          }
        }}
      />
    </>
  )
}
