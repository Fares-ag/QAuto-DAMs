import { createFileRoute } from '@tanstack/react-router'
import { MapPinIcon } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { createColumns } from '@/components/data-table-columns'
import { repointAssets } from '@/data/assets'
import {
  itemsCollection,
  locationsCollection,
  useItems,
  useLocations,
} from '@/data/collections'
import { describeError } from '@/data/functions'
import { deleteLocation, saveLocation } from '@/data/org'
import {
  countReferences,
  looseReferenceIds,
  nameTaken,
  usageStatus,
} from '@/data/org-logic'
import { OrgTablePage, type OrgRow } from '@/features/org/org-table-page'
import { RecordDialog, type RecordField } from '@/features/org/record-dialog'
import { plural } from '@/lib/format'
import { useDialogTarget } from '@/lib/use-dialog-target'

export const Route = createFileRoute('/_app/org/locations')({
  component: LocationsPage,
})

interface LocationRow extends OrgRow {
  address: string
  notes: string
  primary: boolean
  assets: number
}

const column = createColumns<LocationRow>()
const columns = column.columns([
  column.accessor('name', {
    header: 'Name',
    size: 240,
    sortFn: 'text',
    cell: (info) => (
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium">{info.getValue()}</span>
        {info.row.original.primary ? (
          <span className="bg-primary text-primary-foreground rounded-full px-2 py-px text-[10px] font-semibold tracking-wide uppercase">
            Primary
          </span>
        ) : null}
      </span>
    ),
  }),
  column.accessor('address', {
    header: 'Address',
    size: 260,
    enableSorting: false,
    cell: (info) => info.getValue() || '—',
  }),
  column.accessor('notes', {
    header: 'Notes',
    size: 220,
    enableSorting: false,
    cell: (info) => info.getValue() || '—',
  }),
  column.accessor('assets', { header: 'Assets', size: 100 }),
])

const FIELDS: RecordField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'address', label: 'Address', type: 'text', optional: true },
  { key: 'notes', label: 'Notes', type: 'textarea', optional: true },
  {
    key: 'isPrimary',
    label: 'Primary location',
    type: 'switch',
    hint: 'There is one primary location. Turning this on moves the mark from the current one.',
  },
]

function LocationsPage() {
  const locations = useLocations()
  const items = useItems()

  const editDialog = useDialogTarget<LocationRow | null>()
  const deleteDialog = useDialogTarget<LocationRow>()
  const showEdit = editDialog.show
  const showDelete = deleteDialog.show

  const rows = useMemo<LocationRow[]>(
    () =>
      locations.data
        .map((location) => ({
          id: location.id,
          name: location.name,
          address: location.address ?? '',
          notes: location.notes ?? '',
          primary: location.isPrimary,
          assets: countReferences(
            items.data,
            (item) => item.locationId,
            locations.data,
            location,
          ),
          haystack:
            `${location.name}\n${location.address ?? ''}\n${location.notes ?? ''}`.toLowerCase(),
        }))
        .sort(
          (a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name),
        ),
    [locations.data, items.data],
  )

  const onDelete = useCallback(
    (row: LocationRow) => {
      if (row.assets > 0) {
        toast.error(
          `${row.name} still holds ${plural(row.assets, 'asset', 'assets')}. Move them to another location first.`,
        )
        return
      }
      showDelete(row)
    },
    [showDelete],
  )

  const editing = editDialog.target
  const usage = usageStatus(items)

  return (
    <OrgTablePage
      title="Locations"
      description="The sites and stores where assets are kept."
      noun="location"
      icon={MapPinIcon}
      rows={rows}
      loading={locations.status === 'idle' || locations.status === 'loading'}
      error={locations.status === 'error' ? (locations.error ?? {}) : null}
      onRetry={() => locationsCollection.retry()}
      columns={columns}
      onAdd={() => showEdit(null)}
      onEdit={showEdit}
      onDelete={onDelete}
      usage={usage}
      onRetryUsage={() => itemsCollection.retry()}
    >
      <RecordDialog
        open={editDialog.open}
        formKey={editing?.id ?? 'new'}
        title={editing ? `Edit ${editing.name}` : 'Add location'}
        fields={FIELDS}
        initial={{
          name: editing?.name ?? '',
          address: editing?.address ?? '',
          notes: editing?.notes ?? '',
          isPrimary: editing?.primary ?? false,
        }}
        submitLabel={editing ? 'Save' : 'Add location'}
        validate={(values) => {
          const name = String(values.name).trim()
          if (name === '') return 'Give the location a name.'
          const clash = nameTaken(locations.data, name, editing?.id ?? null)
          if (clash) return `There is already a location called “${clash.name}”.`
          if (editing && name !== editing.name && usage !== 'ready') {
            return usage === 'loading'
              ? 'Still checking what uses this location. Try again in a moment.'
              : 'Could not check what uses this location, so it cannot be renamed yet. Reload the page and try again.'
          }
          return null
        }}
        onSave={async (values) => {
          const name = String(values.name).trim()
          // Assets that hold the old name where the id belongs would lose the
          // location when its name changes: point them at the id first.
          const itemIds =
            editing && name !== editing.name
              ? looseReferenceIds(
                  items.data,
                  (item) => item.locationId,
                  locations.data,
                  editing,
                )
              : []
          if (editing) await repointAssets(itemIds, 'locationId', editing.id)
          await saveLocation(
            editing?.id ?? null,
            {
              name,
              address: String(values.address),
              notes: String(values.notes),
              isPrimary: values.isPrimary === true,
            },
            locations.data
              .filter((location) => location.isPrimary)
              .map((location) => location.id),
          )
          toast.success(
            itemIds.length > 0
              ? `Saved ${name}. ${plural(itemIds.length, 'asset', 'assets')} that used the old name now follow the location.`
              : editing
                ? `Saved ${name}.`
                : `Added ${name}.`,
          )
        }}
        onClose={editDialog.hide}
      />

      <ConfirmDialog
        open={deleteDialog.open}
        onOpenChange={(open) => (open ? undefined : deleteDialog.hide())}
        title={`Delete ${deleteDialog.target?.name}?`}
        description="No assets are kept there. This cannot be undone."
        confirmLabel="Delete location"
        destructive
        onConfirm={async () => {
          const row = deleteDialog.target
          if (!row) return
          try {
            await deleteLocation(row.id)
            toast.success(`Deleted ${row.name}.`)
          } catch (error) {
            toast.error(describeError(error, 'Could not delete the location. Try again.'))
            throw error
          }
        }}
      />
    </OrgTablePage>
  )
}
