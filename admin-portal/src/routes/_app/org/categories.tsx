import { createFileRoute } from '@tanstack/react-router'
import { TagsIcon } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { createColumns } from '@/components/data-table-columns'
import { repointAssets } from '@/data/assets'
import {
  categoriesCollection,
  itemsCollection,
  useCategories,
  useItems,
} from '@/data/collections'
import { describeError } from '@/data/functions'
import { addCategory, deleteCategory, updateCategory } from '@/data/org'
import {
  countReferences,
  looseReferenceIds,
  nameTaken,
  usageStatus,
} from '@/data/org-logic'
import { ActiveChip, OrgTablePage, type OrgRow } from '@/features/org/org-table-page'
import { RecordDialog, type RecordField } from '@/features/org/record-dialog'
import { plural } from '@/lib/format'
import { useDialogTarget } from '@/lib/use-dialog-target'

export const Route = createFileRoute('/_app/org/categories')({
  component: CategoriesPage,
})

interface CategoryRow extends OrgRow {
  description: string
  active: boolean
  assets: number
}

const column = createColumns<CategoryRow>()
const columns = column.columns([
  column.accessor('name', {
    header: 'Name',
    size: 220,
    sortFn: 'text',
    cell: (info) => <span className="font-medium">{info.getValue()}</span>,
  }),
  column.accessor('description', {
    header: 'Description',
    size: 320,
    enableSorting: false,
    cell: (info) => info.getValue() || '—',
  }),
  column.accessor('assets', { header: 'Assets', size: 100 }),
  column.accessor('active', {
    header: 'Status',
    size: 110,
    cell: (info) => <ActiveChip active={info.getValue()} />,
  }),
])

const FIELDS: RecordField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'description', label: 'Description', type: 'textarea', optional: true },
  {
    key: 'isActive',
    label: 'Active',
    type: 'switch',
    hint: 'Inactive categories stay on existing assets but are not offered for new ones.',
  },
]

function CategoriesPage() {
  const categories = useCategories()
  const items = useItems()

  const editDialog = useDialogTarget<CategoryRow | null>()
  const deleteDialog = useDialogTarget<CategoryRow>()
  const showEdit = editDialog.show
  const showDelete = deleteDialog.show

  const rows = useMemo<CategoryRow[]>(
    () =>
      categories.data
        .map((category) => ({
          id: category.id,
          name: category.name,
          description: category.description ?? '',
          active: category.isActive,
          assets: countReferences(
            items.data,
            (item) => item.categoryId,
            categories.data,
            category,
          ),
          haystack: `${category.name}\n${category.description ?? ''}`.toLowerCase(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [categories.data, items.data],
  )

  const onDelete = useCallback(
    (row: CategoryRow) => {
      if (row.assets > 0) {
        toast.error(
          `${row.name} is still used by ${plural(row.assets, 'asset', 'assets')}. Make it inactive instead, or move them to another category first.`,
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
      title="Categories"
      description="The kinds of asset: vehicles, equipment, electronics."
      noun="category"
      icon={TagsIcon}
      rows={rows}
      loading={categories.status === 'idle' || categories.status === 'loading'}
      error={categories.status === 'error' ? (categories.error ?? {}) : null}
      onRetry={() => categoriesCollection.retry()}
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
        title={editing ? `Edit ${editing.name}` : 'Add category'}
        fields={FIELDS}
        initial={{
          name: editing?.name ?? '',
          description: editing?.description ?? '',
          isActive: editing?.active ?? true,
        }}
        submitLabel={editing ? 'Save' : 'Add category'}
        validate={(values) => {
          const name = String(values.name).trim()
          if (name === '') return 'Give the category a name.'
          const clash = nameTaken(categories.data, name, editing?.id ?? null)
          if (clash) return `There is already a category called “${clash.name}”.`
          if (editing && name !== editing.name && usage !== 'ready') {
            return usage === 'loading'
              ? 'Still checking what uses this category. Try again in a moment.'
              : 'Could not check what uses this category, so it cannot be renamed yet. Reload the page and try again.'
          }
          return null
        }}
        onSave={async (values) => {
          const input = {
            name: String(values.name),
            description: String(values.description),
            isActive: values.isActive === true,
          }
          if (editing) {
            // Assets that hold the old name where the id belongs would lose
            // the category when its name changes: point them at the id first.
            const itemIds =
              input.name.trim() === editing.name
                ? []
                : looseReferenceIds(
                    items.data,
                    (item) => item.categoryId,
                    categories.data,
                    editing,
                  )
            await repointAssets(itemIds, 'categoryId', editing.id)
            await updateCategory(editing.id, input)
            toast.success(
              itemIds.length > 0
                ? `Saved ${input.name.trim()}. ${plural(itemIds.length, 'asset', 'assets')} that used the old name now follow the category.`
                : `Saved ${input.name.trim()}.`,
            )
          } else {
            await addCategory(input)
            toast.success(`Added ${input.name.trim()}.`)
          }
        }}
        onClose={editDialog.hide}
      />

      <ConfirmDialog
        open={deleteDialog.open}
        onOpenChange={(open) => (open ? undefined : deleteDialog.hide())}
        title={`Delete ${deleteDialog.target?.name}?`}
        description="No assets use it. This cannot be undone."
        confirmLabel="Delete category"
        destructive
        onConfirm={async () => {
          const row = deleteDialog.target
          if (!row) return
          try {
            await deleteCategory(row.id)
            toast.success(`Deleted ${row.name}.`)
          } catch (error) {
            toast.error(describeError(error, 'Could not delete the category. Try again.'))
            throw error
          }
        }}
      />
    </OrgTablePage>
  )
}
