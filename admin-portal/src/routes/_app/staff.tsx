import { createFileRoute } from '@tanstack/react-router'
import {
  IdCardIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  UserCheckIcon,
  UserXIcon,
} from 'lucide-react'
import { useDeferredValue, useMemo } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'

import { useAdmin } from '@/auth/use-auth'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTable } from '@/components/data-table'
import { createColumns } from '@/components/data-table-columns'
import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  staffCollection,
  useDepartments,
  usePermissionSets,
  useStaff,
  useUsers,
} from '@/data/collections'
import { describeError } from '@/data/functions'
import { deleteStaffMember, setStaffActive } from '@/data/people'
import { refLabel } from '@/data/resolve'
import type { StaffMember } from '@/data/schema/lookups'
import { StaffDialog } from '@/features/people/staff-dialog'
import {
  TempPasswordDialog,
  type CreatedAccount,
} from '@/features/people/temp-password-dialog'
import { formatCount } from '@/lib/format'
import { useDialogTarget } from '@/lib/use-dialog-target'

const searchSchema = z.object({
  q: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/staff')({
  validateSearch: searchSchema,
  component: StaffPage,
})

interface StaffRow {
  id: string
  name: string
  email: string
  department: string
  phone: string
  /** A sign-in account exists with the same id as this staff record. */
  hasLogin: boolean
  /** The staff record of the administrator who is signed in. */
  isSelf: boolean
  status: 'Active' | 'Inactive'
  member: StaffMember
}

const column = createColumns<StaffRow>()

function StaffPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const admin = useAdmin()
  const ownId = admin.user.uid
  const staff = useStaff()
  const users = useUsers()
  const departments = useDepartments()
  const roles = usePermissionSets()

  const editDialog = useDialogTarget<StaffRow | null>()
  const toggleDialog = useDialogTarget<StaffRow>()
  const deleteDialog = useDialogTarget<StaffRow>()
  const createdDialog = useDialogTarget<CreatedAccount>()
  const showEdit = editDialog.show
  const showToggle = toggleDialog.show
  const showDelete = deleteDialog.show

  const loginIds = useMemo(() => new Set(users.data.map((user) => user.id)), [users.data])
  // A staff record with no name of its own borrows its sign-in profile's.
  const loginNames = useMemo(
    () => new Map(users.data.map((user) => [user.id, user.displayName])),
    [users.data],
  )

  const rows = useMemo<StaffRow[]>(
    () =>
      staff.data
        .map((member) => ({
          id: member.id,
          name:
            member.displayName === member.id
              ? (loginNames.get(member.id) ?? member.displayName)
              : member.displayName,
          email: member.email,
          department: refLabel(departments.data, member.departmentId),
          phone: member.phoneNumber ?? '',
          hasLogin: loginIds.has(member.id),
          isSelf: member.id === ownId,
          status: member.isActive ? ('Active' as const) : ('Inactive' as const),
          member,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [staff.data, departments.data, loginIds, loginNames, ownId],
  )

  const query = search.q ?? ''
  const deferredQuery = useDeferredValue(query)
  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase()
    if (needle === '') return rows
    return rows.filter((row) =>
      `${row.name}\n${row.email}\n${row.department}\n${row.phone}`
        .toLowerCase()
        .includes(needle),
    )
  }, [rows, deferredQuery])

  const departmentOptions = useMemo(
    () =>
      departments.data
        .filter((department) => department.isActive)
        .map((department) => ({ value: department.id, label: department.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [departments.data],
  )
  const roleOptions = useMemo(
    () =>
      roles.data
        .map((role) => ({ value: role.id, label: role.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [roles.data],
  )

  const toggleActive = async (row: StaffRow) => {
    const activate = row.status === 'Inactive'
    // An inactive staff record locks its own sign-in account out of every app.
    if (!activate && row.isSelf) {
      toast.error('You cannot mark your own staff record inactive.')
      return
    }
    try {
      await setStaffActive(row.id, activate)
      toast.success(
        activate ? `${row.name} is active again.` : `${row.name} is now inactive.`,
      )
    } catch (error) {
      toast.error(describeError(error, 'Could not update the staff record. Try again.'))
      throw error
    }
  }

  const remove = async (row: StaffRow) => {
    try {
      await deleteStaffMember(row.id)
      toast.success(`Removed ${row.name} from staff.`)
    } catch (error) {
      toast.error(describeError(error, 'Could not delete the staff record. Try again.'))
      throw error
    }
  }

  const columns = useMemo(
    () =>
      column.columns([
        column.accessor('name', {
          header: 'Name',
          size: 220,
          sortFn: 'text',
          cell: (info) => (
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-medium">{info.getValue()}</span>
              {info.row.original.isSelf ? (
                <span className="bg-secondary rounded-full px-1.5 py-px text-[10px] font-semibold uppercase">
                  You
                </span>
              ) : null}
            </span>
          ),
        }),
        column.accessor('email', {
          header: 'Email',
          size: 240,
          sortFn: 'text',
          cell: (info) => info.getValue() || '—',
        }),
        column.accessor('department', {
          header: 'Department',
          size: 160,
          sortFn: 'text',
        }),
        column.accessor('phone', {
          header: 'Phone',
          size: 150,
          enableSorting: false,
          cell: (info) => info.getValue() || '—',
        }),
        column.accessor('hasLogin', {
          header: 'Sign-in',
          size: 110,
          cell: (info) =>
            info.getValue() ? (
              <span title="Has a sign-in account (see Users)">Yes</span>
            ) : (
              <span className="text-muted-foreground">No</span>
            ),
        }),
        column.accessor('status', {
          header: 'Status',
          size: 110,
          sortFn: 'text',
          cell: (info) => {
            const active = info.getValue() === 'Active'
            return (
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold"
                style={{
                  color: `var(--status-${active ? 'active' : 'inactive'})`,
                  backgroundColor: `var(--status-${active ? 'active' : 'inactive'}-bg)`,
                }}
              >
                {info.getValue()}
              </span>
            )
          },
        }),
        column.display({
          id: 'actions',
          header: () => <span className="sr-only">Actions</span>,
          size: 56,
          enableSorting: false,
          cell: (info) => {
            const row = info.row.original
            const active = row.status === 'Active'
            return (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Actions for ${row.name}`}
                  >
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => showEdit(row)}>
                    <PencilIcon aria-hidden />
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={active && row.isSelf}
                    title={
                      active && row.isSelf
                        ? 'This is your own record: marking it inactive would lock you out.'
                        : undefined
                    }
                    onSelect={() => showToggle(row)}
                  >
                    {active ? <UserXIcon aria-hidden /> : <UserCheckIcon aria-hidden />}
                    {active ? 'Mark inactive' : 'Mark active'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => showDelete(row)}
                  >
                    <Trash2Icon aria-hidden />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          },
        }),
      ]),
    [showEdit, showToggle, showDelete],
  )

  const loading = staff.status === 'idle' || staff.status === 'loading'
  const toggling = toggleDialog.target
  const deactivating = toggling?.status === 'Active'
  const deleting = deleteDialog.target

  return (
    <>
      <PageHeader
        title="Staff"
        description={
          loading
            ? 'Loading staff…'
            : `${formatCount(rows.length)} ${rows.length === 1 ? 'person' : 'people'} assets can be assigned and handed to`
        }
        actions={
          <Button onClick={() => showEdit(null)}>
            <PlusIcon aria-hidden />
            Add staff member
          </Button>
        }
      />

      {staff.status === 'error' ? (
        <LoadError
          what="the staff list"
          message={staff.error?.message}
          onRetry={() => staffCollection.retry()}
        />
      ) : null}

      <div className="relative w-full max-w-sm">
        <SearchIcon
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          type="search"
          aria-label="Search staff"
          placeholder="Search by name, email, department or phone"
          value={query}
          onChange={(event) =>
            void navigate({
              search: { q: event.target.value || undefined },
              replace: true,
            })
          }
          className="bg-card pl-9"
        />
      </div>

      {loading ? (
        <div className="bg-card flex flex-col gap-2 rounded-lg border p-3">
          {Array.from({ length: 6 }, (_, row) => (
            <Skeleton key={row} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        <DataTable
          label="Staff"
          data={filtered}
          columns={columns}
          getRowId={(row) => row.id}
          className="max-h-[calc(100svh-17rem)] min-h-64"
          empty={
            <EmptyState
              icon={IdCardIcon}
              title={query === '' ? 'No staff yet' : 'No staff match this search'}
              description={
                query === ''
                  ? 'Add the people assets get assigned to with “Add staff member”.'
                  : 'Try a different name or email.'
              }
            />
          }
        />
      )}

      <StaffDialog
        open={editDialog.open}
        member={editDialog.target?.member ?? null}
        onClose={editDialog.hide}
        departments={departmentOptions}
        roles={roleOptions}
        onLoginCreated={createdDialog.show}
      />
      <TempPasswordDialog
        open={createdDialog.open}
        account={createdDialog.target}
        onClose={createdDialog.hide}
      />

      <ConfirmDialog
        open={toggleDialog.open}
        onOpenChange={(open) => (open ? undefined : toggleDialog.hide())}
        title={
          deactivating
            ? `Mark ${toggling?.name} inactive?`
            : `Mark ${toggling?.name} active?`
        }
        description={
          deactivating ? (
            <>
              They stop appearing when assigning assets. Their record and history are
              kept.
              {toggling?.hasLogin ? (
                <strong className="text-foreground mt-2 block font-semibold">
                  This also blocks their sign-in account: an inactive staff record locks
                  the account out of every app.
                </strong>
              ) : null}
            </>
          ) : (
            'They can be assigned assets again.'
          )
        }
        confirmLabel={deactivating ? 'Mark inactive' : 'Mark active'}
        destructive={deactivating && (toggling?.hasLogin ?? false)}
        onConfirm={() => (toggling ? toggleActive(toggling) : Promise.resolve())}
      />

      <ConfirmDialog
        open={deleteDialog.open}
        onOpenChange={(open) => (open ? undefined : deleteDialog.hide())}
        title={`Delete ${deleting?.name}?`}
        description={
          <>
            Their staff record is removed. Assets assigned to them keep showing the stored
            reference until they are reassigned. To keep the record, mark them inactive
            instead.
            {deleting?.hasLogin ? (
              <strong className="text-foreground mt-2 block font-semibold">
                Their sign-in account is not deleted. Disable it on the Users page if they
                should no longer sign in.
              </strong>
            ) : null}
          </>
        }
        confirmLabel="Delete staff member"
        destructive
        onConfirm={() => (deleting ? remove(deleting) : Promise.resolve())}
      />
    </>
  )
}
