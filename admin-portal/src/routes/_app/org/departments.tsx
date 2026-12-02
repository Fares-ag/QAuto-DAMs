import { createFileRoute } from '@tanstack/react-router'
import { Building2Icon, CircleCheckIcon, CircleSlashIcon } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { createColumns } from '@/components/data-table-columns'
import { repointAssets } from '@/data/assets'
import {
  departmentsCollection,
  itemsCollection,
  staffCollection,
  useDepartments,
  useItems,
  usersCollection,
  useStaff,
  useUsers,
} from '@/data/collections'
import { describeError } from '@/data/functions'
import {
  addDepartment,
  deleteDepartment,
  repointPeople,
  setDepartmentActive,
  updateDepartment,
} from '@/data/org'
import {
  countPeople,
  countReferences,
  looseReferenceIds,
  nameTaken,
  usageStatus,
} from '@/data/org-logic'
import type { Department } from '@/data/schema/lookups'
import { ActiveChip, OrgTablePage, type OrgRow } from '@/features/org/org-table-page'
import { RecordDialog, type RecordField } from '@/features/org/record-dialog'
import { plural } from '@/lib/format'
import { useDialogTarget } from '@/lib/use-dialog-target'

export const Route = createFileRoute('/_app/org/departments')({
  component: DepartmentsPage,
})

interface DepartmentRow extends OrgRow {
  description: string
  active: boolean
  assets: number
  people: number
  department: Department
}

const column = createColumns<DepartmentRow>()
const columns = column.columns([
  column.accessor('name', {
    header: 'Name',
    size: 220,
    sortFn: 'text',
    cell: (info) => <span className="font-medium">{info.getValue()}</span>,
  }),
  column.accessor('description', {
    header: 'Description',
    size: 300,
    enableSorting: false,
    cell: (info) => info.getValue() || '—',
  }),
  column.accessor('assets', { header: 'Assets', size: 100 }),
  column.accessor('people', { header: 'People', size: 100 }),
  column.accessor('active', {
    header: 'Status',
    size: 110,
    cell: (info) => <ActiveChip active={info.getValue()} />,
  }),
])

const FIELDS: RecordField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'description', label: 'Description', type: 'textarea', optional: true },
]

function DepartmentsPage() {
  const departments = useDepartments()
  const items = useItems()
  const users = useUsers()
  const staff = useStaff()

  const editDialog = useDialogTarget<DepartmentRow | null>()
  const deleteDialog = useDialogTarget<DepartmentRow>()
  const showEdit = editDialog.show
  const showDelete = deleteDialog.show

  const rows = useMemo<DepartmentRow[]>(
    () =>
      departments.data
        .map((department) => ({
          id: department.id,
          name: department.name,
          description: department.description ?? '',
          active: department.isActive,
          assets: countReferences(
            items.data,
            (item) => item.departmentId,
            departments.data,
            department,
          ),
          people: countPeople<{ id: string; departmentId?: string | null }>(
            [users.data, staff.data],
            (person) => person.departmentId,
            departments.data,
            department,
          ),
          haystack: `${department.name}\n${department.description ?? ''}`.toLowerCase(),
          department,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [departments.data, items.data, users.data, staff.data],
  )

  const onDelete = useCallback(
    (row: DepartmentRow) => {
      if (row.assets + row.people > 0) {
        toast.error(
          `${row.name} is still used by ${plural(row.assets, 'asset', 'assets')} and ${plural(row.people, 'person', 'people')}. Mark it inactive instead, or move them first.`,
        )
        return
      }
      showDelete(row)
    },
    [showDelete],
  )

  const toggleActive = useCallback((row: DepartmentRow) => {
    setDepartmentActive(row.id, !row.active)
      .then(() =>
        toast.success(
          row.active ? `${row.name} is now inactive.` : `${row.name} is active again.`,
        ),
      )
      .catch((error: unknown) =>
        toast.error(describeError(error, 'Could not update the department. Try again.')),
      )
  }, [])

  const extraActions = useCallback(
    (row: DepartmentRow) => [
      {
        label: row.active ? 'Mark inactive' : 'Mark active',
        icon: row.active ? CircleSlashIcon : CircleCheckIcon,
        onSelect: toggleActive,
      },
    ],
    [toggleActive],
  )

  const editing = editDialog.target
  const usage = usageStatus(items, users, staff)
  const retryUsage = () => {
    if (items.status === 'error') itemsCollection.retry()
    if (users.status === 'error') usersCollection.retry()
    if (staff.status === 'error') staffCollection.retry()
  }

  return (
    <OrgTablePage
      title="Departments"
      description="The parts of the business that own assets. Inactive departments stay on existing records but are not offered for new ones."
      noun="department"
      icon={Building2Icon}
      rows={rows}
      loading={departments.status === 'idle' || departments.status === 'loading'}
      error={departments.status === 'error' ? (departments.error ?? {}) : null}
      onRetry={() => departmentsCollection.retry()}
      columns={columns}
      onAdd={() => showEdit(null)}
      onEdit={showEdit}
      onDelete={onDelete}
      usage={usage}
      onRetryUsage={retryUsage}
      extraActions={extraActions}
    >
      <RecordDialog
        open={editDialog.open}
        formKey={editing?.id ?? 'new'}
        title={editing ? `Edit ${editing.name}` : 'Add department'}
        fields={FIELDS}
        initial={{ name: editing?.name ?? '', description: editing?.description ?? '' }}
        submitLabel={editing ? 'Save' : 'Add department'}
        validate={(values) => {
          const name = String(values.name).trim()
          if (name === '') return 'Give the department a name.'
          const clash = nameTaken(departments.data, name, editing?.id ?? null)
          if (clash) return `There is already a department called “${clash.name}”.`
          if (editing && name !== editing.name && usage !== 'ready') {
            return usage === 'loading'
              ? 'Still checking what uses this department. Try again in a moment.'
              : 'Could not check what uses this department, so it cannot be renamed yet. Reload the page and try again.'
          }
          return null
        }}
        onSave={async (values) => {
          const input = {
            name: String(values.name),
            description: String(values.description),
          }
          if (editing) {
            // Records that hold the old name where the id belongs would lose
            // the department when its name changes: point them at the id first.
            let repaired = 0
            if (input.name.trim() !== editing.name) {
              const byName = (
                records: readonly { id: string; departmentId?: string | null }[],
              ) =>
                looseReferenceIds(
                  records,
                  (record) => record.departmentId,
                  departments.data,
                  editing,
                )
              const itemIds = byName(items.data)
              const userIds = byName(users.data)
              const staffIds = byName(staff.data)
              await repointAssets(itemIds, 'departmentId', editing.id)
              await repointPeople(userIds, staffIds, editing.id)
              repaired = itemIds.length + userIds.length + staffIds.length
            }
            await updateDepartment(editing.id, input)
            toast.success(
              repaired > 0
                ? `Saved ${input.name.trim()}. ${plural(repaired, 'record', 'records')} that used the old name now follow the department.`
                : `Saved ${input.name.trim()}.`,
            )
          } else {
            await addDepartment(input)
            toast.success(`Added ${input.name.trim()}.`)
          }
        }}
        onClose={editDialog.hide}
      />

      <ConfirmDialog
        open={deleteDialog.open}
        onOpenChange={(open) => (open ? undefined : deleteDialog.hide())}
        title={`Delete ${deleteDialog.target?.name}?`}
        description="No assets or people use it. This cannot be undone."
        confirmLabel="Delete department"
        destructive
        onConfirm={async () => {
          const row = deleteDialog.target
          if (!row) return
          try {
            await deleteDepartment(row.id)
            toast.success(`Deleted ${row.name}.`)
          } catch (error) {
            toast.error(
              describeError(error, 'Could not delete the department. Try again.'),
            )
            throw error
          }
        }}
      />
    </OrgTablePage>
  )
}
