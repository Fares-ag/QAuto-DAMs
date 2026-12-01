/**
 * Roles and the people who hold them. Pure functions, unit-tested.
 *
 * A role is a `permissionSets` document. A user holds it when their profile
 * points at it: by document id, or (older profiles) by its name. The rules do
 * not look at the role at all: they read the `permissions` array that was
 * copied onto the profile when the role was assigned. So a profile can be
 * "out of date": holding a role whose permissions have since been edited.
 */
import { DEFAULT_ROLE_PERMISSIONS, isAdminPermissionList } from '@/lib/permissions'

import { resolveRef } from './resolve'
import type { AppUser, PermissionSet, StaffMember } from './schema/lookups'

/** The role a user's profile points at, if it matches one. */
export function roleOfUser(
  user: AppUser,
  roles: readonly PermissionSet[],
): PermissionSet | null {
  return resolveRef(roles, user.permissionSetId)
}

export function holdersOf(
  role: PermissionSet,
  users: readonly AppUser[],
  roles: readonly PermissionSet[],
): AppUser[] {
  return users.filter((user) => roleOfUser(user, roles)?.id === role.id)
}

/** Same permissions, whatever the order. */
export function samePermissions(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const left = [...a].sort()
  const right = [...b].sort()
  return left.every((permission, index) => permission === right[index])
}

/** Holders whose copied permissions no longer match the role. */
export function outOfDateHolders(
  role: PermissionSet,
  holders: readonly AppUser[],
): AppUser[] {
  return holders.filter((user) => !samePermissions(user.permissions, role.permissions))
}

/** Holders that point at the role by its name rather than its id. */
export function holdersByName(
  role: PermissionSet,
  holders: readonly AppUser[],
): AppUser[] {
  return holders.filter((user) => user.permissionSetId !== role.id)
}

/** Staff records that name the role (it is shown on them; it grants nothing). */
export function staffReferencing(
  role: PermissionSet,
  staff: readonly StaffMember[],
  roles: readonly PermissionSet[],
): StaffMember[] {
  return staff.filter(
    (member) =>
      resolveRef(roles, member.permissionSetId)?.id === role.id ||
      resolveRef(roles, member.role)?.id === role.id,
  )
}

/**
 * Why a role edit must be refused, or null when it may go ahead.
 *
 * `currentUid` is the administrator making the change.
 */
export function roleEditProblem(input: {
  role: PermissionSet | null
  name: string
  permissions: readonly string[]
  roles: readonly PermissionSet[]
  holders: readonly AppUser[]
  currentUid: string
}): string | null {
  const { role, permissions, roles, holders, currentUid } = input
  const name = input.name.trim()

  if (name === '') return 'Give the role a name.'

  // Profiles and the Cloud Functions look roles up by name too, so two roles
  // with one name would be ambiguous.
  const clash = roles.find(
    (other) =>
      other.id !== role?.id && other.name.trim().toLowerCase() === name.toLowerCase(),
  )
  if (clash) return `There is already a role called "${clash.name}".`

  if (role === null) return null

  if (
    holders.some((user) => user.id === currentUid) &&
    !isAdminPermissionList(permissions)
  ) {
    return 'You hold this role. Removing administrator access from it would lock you out; ask another administrator to make this change.'
  }

  const byName = holdersByName(role, holders)
  if (byName.length > 0 && name.toLowerCase() !== role.name.trim().toLowerCase()) {
    const count = byName.length === 1 ? '1 user points' : `${byName.length} users point`
    return `${count} at this role by its name. Re-select their role on the Users page before renaming it.`
  }

  return null
}

export interface DefaultRolesPlan {
  create: { name: string; description: string; permissions: string[] }[]
  /** Existing roles whose permissions need repairing. */
  update: { id: string; name: string; permissions: string[] }[]
}

const DEFAULT_ROLE_DESCRIPTIONS: Record<keyof typeof DEFAULT_ROLE_PERMISSIONS, string> = {
  Finance: 'Finance role with limited editing capabilities',
  Operator: 'Standard operator role',
  Admin: 'Administrator with full access',
}

/**
 * What "Create default roles" would do. Port of ensureDefaultPermissionSets
 * (lib/services/firebase_services.dart): add Finance, Operator and Admin
 * where no role has that name, and give an existing Operator role
 * `manage_items` if it lacks it.
 */
export function planDefaultRoles(existing: readonly PermissionSet[]): DefaultRolesPlan {
  const names = new Set(existing.map((role) => role.name.trim().toLowerCase()))
  const plan: DefaultRolesPlan = { create: [], update: [] }

  for (const name of ['Finance', 'Operator', 'Admin'] as const) {
    if (!names.has(name.toLowerCase())) {
      plan.create.push({
        name,
        description: DEFAULT_ROLE_DESCRIPTIONS[name],
        permissions: [...DEFAULT_ROLE_PERMISSIONS[name]],
      })
    }
  }

  const operator = existing.find((role) => role.name.trim().toLowerCase() === 'operator')
  if (operator && !operator.permissions.includes('manage_items')) {
    plan.update.push({
      id: operator.id,
      name: operator.name,
      permissions: [...operator.permissions, 'manage_items'],
    })
  }

  return plan
}
