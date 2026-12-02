import { createFileRoute } from '@tanstack/react-router'
import { sendPasswordResetEmail } from 'firebase/auth'
import {
  KeyRoundIcon,
  MailIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  UserCheckIcon,
  UserXIcon,
  UsersIcon,
} from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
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
  useDepartments,
  usePermissionSets,
  useUsers,
  usersCollection,
} from '@/data/collections'
import { describeError, setUserDisabled } from '@/data/functions'
import { refLabel } from '@/data/resolve'
import { roleOfUser, samePermissions } from '@/data/role-logic'
import type { AppUser } from '@/data/schema/lookups'
import {
  TempPasswordDialog,
  type CreatedAccount,
} from '@/features/people/temp-password-dialog'
import {
  CreateUserDialog,
  EditUserDialog,
  SetPasswordDialog,
} from '@/features/people/user-dialogs'
import { auth } from '@/lib/firebase'
import { useDialogTarget } from '@/lib/use-dialog-target'
import { formatCount } from '@/lib/format'

const searchSchema = z.object({
  q: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/users')({
  validateSearch: searchSchema,
  component: UsersPage,
})

interface UserRow {
  id: string
  name: string
  email: string
  department: string
  /** The role's name, or the stored value when it matches no role. */
  role: string
  roleId: string | null
  /** The profile's permissions no longer match its role's. */
  outOfDate: boolean
  status: 'Active' | 'Disabled'
  isSelf: boolean
  user: AppUser
}

const column = createColumns<UserRow>()

function StatusChip({ status }: { status: UserRow['status'] }) {
  const active = status === 'Active'
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{
        color: `var(--status-${active ? 'active' : 'rejected'})`,
        backgroundColor: `var(--status-${active ? 'active' : 'rejected'}-bg)`,
      }}
    >
      {status}
    </span>
  )
}

function UsersPage() {
  const admin = useAdmin()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const users = useUsers()
  const departments = useDepartments()
  const roles = usePermissionSets()

  const [creating, setCreating] = useState(false)
  const createdDialog = useDialogTarget<CreatedAccount>()
  const editDialog = useDialogTarget<UserRow>()
  const passwordDialog = useDialogTarget<UserRow>()
  const toggleDialog = useDialogTarget<UserRow>()
  const showEdit = editDialog.show
  const showPassword = passwordDialog.show
  const showToggle = toggleDialog.show

  const rows = useMemo<UserRow[]>(
    () =>
      users.data
        .map((user) => {
          const role = roleOfUser(user, roles.data)
          return {
            id: user.id,
            name: user.displayName,
            email: user.email,
            department: refLabel(departments.data, user.departmentId),
            role: role?.name ?? user.permissionSetId ?? '—',
            roleId: role?.id ?? null,
            outOfDate:
              role !== null && !samePermissions(user.permissions, role.permissions),
            status: user.isDisabled ? ('Disabled' as const) : ('Active' as const),
            isSelf: user.id === admin.user.uid,
            user,
          }
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users.data, roles.data, departments.data, admin.user.uid],
  )

  const query = search.q ?? ''
  const deferredQuery = useDeferredValue(query)
  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase()
    if (needle === '') return rows
    return rows.filter((row) =>
      `${row.name}\n${row.email}\n${row.department}\n${row.role}`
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

  const sendReset = async (row: UserRow) => {
    try {
      await sendPasswordResetEmail(auth, row.email)
      toast.success(`Password reset email sent to ${row.email}.`)
    } catch (error) {
      console.error('Password reset email failed', error)
      toast.error(`Could not send a reset email to ${row.email}.`)
    }
  }

  const toggleDisabled = async (row: UserRow) => {
    const disable = row.status === 'Active'
    try {
      await setUserDisabled(row.id, disable)
      toast.success(
        disable ? `${row.name} has been disabled.` : `${row.name} can sign in again.`,
      )
    } catch (error) {
      toast.error(describeError(error, 'Could not update the account. Try again.'))
      throw error
    }
  }

  // Handlers here only call state setters, so the columns never need rebuilding.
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
        column.accessor('email', { header: 'Email', size: 250, sortFn: 'text' }),
        column.accessor('department', {
          header: 'Department',
          size: 160,
          sortFn: 'text',
        }),
        column.accessor('role', {
          header: 'Role',
          size: 190,
          sortFn: 'text',
          cell: (info) => {
            const row = info.row.original
            return (
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate">{info.getValue()}</span>
                {row.roleId === null && row.user.permissionSetId !== null ? (
                  <span
                    className="text-warning text-xs font-medium"
                    title="This value does not match any role"
                  >
                    Unknown
                  </span>
                ) : row.outOfDate ? (
                  <span
                    className="text-warning text-xs font-medium"
                    title="The role was edited after it was given to this user. Open Roles and apply it."
                  >
                    Out of date
                  </span>
                ) : null}
              </span>
            )
          },
        }),
        column.accessor('status', {
          header: 'Status',
          size: 110,
          sortFn: 'text',
          cell: (info) => <StatusChip status={info.getValue()} />,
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
                    disabled={row.isSelf}
                    onSelect={() => showPassword(row)}
                  >
                    <KeyRoundIcon aria-hidden />
                    Set password
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={row.email === ''}
                    onSelect={() => void sendReset(row)}
                  >
                    <MailIcon aria-hidden />
                    Send password reset email
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={row.isSelf}
                    variant={active ? 'destructive' : 'default'}
                    onSelect={() => showToggle(row)}
                  >
                    {active ? <UserXIcon aria-hidden /> : <UserCheckIcon aria-hidden />}
                    {active ? 'Disable account' : 'Enable account'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          },
        }),
      ]),
    [showEdit, showPassword, showToggle],
  )

  const loading = users.status === 'idle' || users.status === 'loading'
  const toggling = toggleDialog.target
  const disabling = toggling?.status === 'Active'

  return (
    <>
      <PageHeader
        title="Users"
        description={
          loading
            ? 'Loading users…'
            : `${formatCount(rows.length)} sign-in ${rows.length === 1 ? 'account' : 'accounts'} across the Operator, Finance and Admin apps`
        }
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon aria-hidden />
            Add user
          </Button>
        }
      />

      {users.status === 'error' ? (
        <LoadError
          what="the users"
          message={users.error?.message}
          onRetry={() => usersCollection.retry()}
        />
      ) : null}

      <div className="relative w-full max-w-sm">
        <SearchIcon
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          type="search"
          aria-label="Search users"
          placeholder="Search by name, email, department or role"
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
          label="Users"
          data={filtered}
          columns={columns}
          getRowId={(row) => row.id}
          className="max-h-[calc(100svh-17rem)] min-h-64"
          empty={
            <EmptyState
              icon={UsersIcon}
              title={query === '' ? 'No users yet' : 'No users match this search'}
              description={
                query === ''
                  ? 'Add the first account with “Add user”.'
                  : 'Try a different name or email.'
              }
            />
          }
        />
      )}

      <CreateUserDialog
        open={creating}
        onOpenChange={setCreating}
        departments={departmentOptions}
        roles={roleOptions}
        onCreated={createdDialog.show}
      />
      <TempPasswordDialog
        open={createdDialog.open}
        account={createdDialog.target}
        onClose={createdDialog.hide}
      />

      <EditUserDialog
        open={editDialog.open}
        user={editDialog.target?.user ?? null}
        currentRoleId={editDialog.target?.roleId ?? null}
        isSelf={editDialog.target?.isSelf ?? false}
        onClose={editDialog.hide}
        departments={departmentOptions}
        roles={roleOptions}
      />

      <SetPasswordDialog
        open={passwordDialog.open}
        user={passwordDialog.target?.user ?? null}
        onClose={passwordDialog.hide}
        onSet={createdDialog.show}
      />

      <ConfirmDialog
        open={toggleDialog.open}
        onOpenChange={(open) => (open ? undefined : toggleDialog.hide())}
        title={disabling ? `Disable ${toggling?.name}?` : `Enable ${toggling?.name}?`}
        description={
          disabling
            ? 'They are signed out everywhere and cannot sign in to any app until the account is enabled again. Nothing is deleted.'
            : 'They will be able to sign in again with the role they had.'
        }
        confirmLabel={disabling ? 'Disable account' : 'Enable account'}
        destructive={disabling}
        onConfirm={() => (toggling ? toggleDisabled(toggling) : Promise.resolve())}
      />
    </>
  )
}
