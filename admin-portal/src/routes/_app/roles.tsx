import { createFileRoute } from '@tanstack/react-router'
import {
  Loader2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  SparklesIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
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
import { Skeleton } from '@/components/ui/skeleton'
import {
  permissionSetsCollection,
  staffCollection,
  usePermissionSets,
  usersCollection,
  useStaff,
  useUsers,
} from '@/data/collections'
import { describeError, syncRoleHolders } from '@/data/functions'
import { applyDefaultRoles, deleteRole } from '@/data/people'
import {
  holdersOf,
  outOfDateHolders,
  planDefaultRoles,
  staffReferencing,
} from '@/data/role-logic'
import type { AppUser, PermissionSet } from '@/data/schema/lookups'
import { RoleDialog } from '@/features/people/role-dialog'
import { isAdminPermissionList, PERMISSION_CATALOG } from '@/lib/permissions'
import { useDialogTarget } from '@/lib/use-dialog-target'

export const Route = createFileRoute('/_app/roles')({
  component: RolesPage,
})

const PERMISSION_LABELS = new Map(
  PERMISSION_CATALOG.map((entry) => [entry.id, entry.label]),
)

interface RoleView {
  role: PermissionSet
  holders: AppUser[]
  outOfDate: AppUser[]
  /** Staff records that name this role. */
  staffCount: number
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

function RolesPage() {
  const roles = usePermissionSets()
  const users = useUsers()
  const staff = useStaff()

  const editDialog = useDialogTarget<RoleView | null>()
  const deleteDialog = useDialogTarget<RoleView>()
  const [applying, setApplying] = useState<string | null>(null)
  const [addingDefaults, setAddingDefaults] = useState(false)

  const views = useMemo<RoleView[]>(
    () =>
      roles.data
        .map((role) => {
          const holders = holdersOf(role, users.data, roles.data)
          return {
            role,
            holders,
            outOfDate: outOfDateHolders(role, holders),
            staffCount: staffReferencing(role, staff.data, roles.data).length,
          }
        })
        .sort((a, b) => a.role.name.localeCompare(b.role.name)),
    [roles.data, users.data, staff.data],
  )

  const defaultsPlan = useMemo(() => planDefaultRoles(roles.data), [roles.data])
  const defaultsNeeded = defaultsPlan.create.length + defaultsPlan.update.length > 0

  const apply = async (view: RoleView) => {
    setApplying(view.role.id)
    try {
      const { updated } = await syncRoleHolders(view.role.id)
      toast.success(`Applied ${view.role.name} to ${plural(updated, 'user', 'users')}.`)
    } catch (error) {
      toast.error(describeError(error, 'Could not apply the role. Try again.'))
    } finally {
      setApplying(null)
    }
  }

  const addDefaults = async () => {
    setAddingDefaults(true)
    try {
      await applyDefaultRoles(defaultsPlan)
      const created = defaultsPlan.create.map((role) => role.name)
      const repaired = defaultsPlan.update.map((role) => role.name)
      toast.success(
        [
          created.length > 0 ? `Created ${created.join(', ')}.` : '',
          repaired.length > 0 ? `Added “Manage assets” to ${repaired.join(', ')}.` : '',
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch (error) {
      toast.error(describeError(error, 'Could not create the default roles. Try again.'))
    } finally {
      setAddingDefaults(false)
    }
  }

  const remove = async (view: RoleView) => {
    try {
      await deleteRole(view.role.id)
      toast.success(`Deleted the ${view.role.name} role.`)
    } catch (error) {
      toast.error(describeError(error, 'Could not delete the role. Try again.'))
      throw error
    }
  }

  const loading =
    roles.status === 'idle' ||
    roles.status === 'loading' ||
    users.status === 'idle' ||
    users.status === 'loading' ||
    staff.status === 'idle' ||
    staff.status === 'loading'
  // Without the people, nobody can say whether a role is still in use.
  const holdersUnknown = users.status === 'error' || staff.status === 'error'

  return (
    <>
      <PageHeader
        title="Roles"
        description="A role is a named set of permissions. Giving a user a role decides which app they can use and what they can do there."
        actions={
          <>
            {defaultsNeeded && !loading ? (
              <Button
                variant="outline"
                disabled={addingDefaults}
                onClick={() => void addDefaults()}
              >
                {addingDefaults ? (
                  <Loader2Icon className="animate-spin" aria-hidden />
                ) : (
                  <SparklesIcon aria-hidden />
                )}
                Create default roles
              </Button>
            ) : null}
            <Button onClick={() => editDialog.show(null)}>
              <PlusIcon aria-hidden />
              Add role
            </Button>
          </>
        }
      />

      {roles.status === 'error' ? (
        <LoadError
          what="the roles"
          message={roles.error?.message}
          onRetry={() => permissionSetsCollection.retry()}
        />
      ) : null}

      {users.status === 'error' ? (
        <LoadError
          what="the users, so who holds each role is unknown"
          message={users.error?.message}
          onRetry={() => usersCollection.retry()}
        />
      ) : null}
      {staff.status === 'error' ? (
        <LoadError
          what="the staff list, so roles named on staff records are unknown"
          message={staff.error?.message}
          onRetry={() => staffCollection.retry()}
        />
      ) : null}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2].map((card) => (
            <Skeleton key={card} className="h-40 w-full rounded-xl" />
          ))}
        </div>
      ) : views.length === 0 ? (
        <div className="bg-card rounded-xl border">
          <EmptyState
            icon={ShieldCheckIcon}
            title="No roles yet"
            description="Start with the three standard roles (Admin, Finance, Operator), or add your own."
            action={
              <Button disabled={addingDefaults} onClick={() => void addDefaults()}>
                <SparklesIcon aria-hidden />
                Create default roles
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {views.map((view) => {
            const { role, holders, outOfDate, staffCount } = view
            const inUse = holdersUnknown || holders.length > 0 || staffCount > 0
            return (
              <li
                key={role.id}
                aria-label={role.name}
                className="bg-card flex flex-col gap-3 rounded-xl border p-5 shadow-(--shadow-card)"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <span className="truncate">{role.name}</span>
                      {isAdminPermissionList(role.permissions) ? (
                        <span className="bg-primary text-primary-foreground rounded-full px-2 py-px text-[10px] font-semibold tracking-wide uppercase">
                          Administrator
                        </span>
                      ) : null}
                    </h2>
                    {role.description ? (
                      <p className="text-muted-foreground mt-0.5 text-sm">
                        {role.description}
                      </p>
                    ) : null}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Actions for ${role.name}`}
                      >
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => editDialog.show(view)}>
                        <PencilIcon aria-hidden />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={holders.length === 0 || applying !== null}
                        onSelect={() => void apply(view)}
                      >
                        <RefreshCwIcon aria-hidden />
                        Apply to users
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={inUse}
                        onSelect={() => deleteDialog.show(view)}
                      >
                        <Trash2Icon aria-hidden />
                        {holdersUnknown
                          ? 'Delete (holders unknown)'
                          : inUse
                            ? 'Delete (in use)'
                            : 'Delete'}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {role.permissions.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    No permissions. Holders cannot use any app.
                  </p>
                ) : (
                  <ul aria-label="Permissions" className="flex flex-wrap gap-1.5">
                    {role.permissions.map((permission) => (
                      <li
                        key={permission}
                        className="bg-secondary rounded-full px-2.5 py-0.5 text-xs font-medium"
                        title={permission}
                      >
                        {PERMISSION_LABELS.get(permission) ?? permission}
                      </li>
                    ))}
                  </ul>
                )}

                <p className="text-muted-foreground mt-auto text-sm">
                  {users.status === 'error'
                    ? 'Could not load who holds this role'
                    : holders.length === 0
                      ? 'No users hold this role'
                      : `Held by ${plural(holders.length, 'user', 'users')}`}
                  {staffCount > 0
                    ? ` · named on ${plural(staffCount, 'staff record', 'staff records')}`
                    : ''}
                </p>

                {outOfDate.length > 0 ? (
                  <div
                    role="status"
                    className="bg-warning-muted text-warning flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-sm"
                  >
                    <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
                    <p className="min-w-0 flex-1">
                      {plural(outOfDate.length, 'user is', 'users are')} still on this
                      role’s old permissions.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={applying !== null}
                      onClick={() => void apply(view)}
                    >
                      {applying === role.id ? (
                        <Loader2Icon className="animate-spin" aria-hidden />
                      ) : null}
                      Apply to users
                    </Button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      <RoleDialog
        open={editDialog.open}
        role={editDialog.target?.role ?? null}
        holders={editDialog.target?.holders ?? []}
        roles={roles.data}
        onClose={editDialog.hide}
      />

      <ConfirmDialog
        open={deleteDialog.open}
        onOpenChange={(open) => (open ? undefined : deleteDialog.hide())}
        title={`Delete the ${deleteDialog.target?.role.name} role?`}
        description="Nobody holds it, so nobody loses access. This cannot be undone."
        confirmLabel="Delete role"
        destructive
        onConfirm={() =>
          deleteDialog.target ? remove(deleteDialog.target) : Promise.resolve()
        }
      />
    </>
  )
}
