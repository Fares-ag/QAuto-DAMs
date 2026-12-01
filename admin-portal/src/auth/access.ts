/**
 * Who may use the Admin portal.
 *
 * Port of PortalAccessGate (lib/widgets/portal_access_gate.dart) and the
 * permission lookup in PermissionService (lib/services/permission_service.dart
 * `_fetchUserPermissionsUncached` / `_fetchUserRoleUncached`). It admits the
 * same accounts the Flutter Admin portal admits.
 *
 * Everything here is pure or takes its Firestore reads through AccessReader,
 * so it can be unit-tested without Firebase.
 */
import {
  ensureOperatorManageItems,
  fallbackPermissionsForRoleName,
  hasPermission,
  isAdminPermissionList,
} from '@/lib/permissions'

export type DocData = Record<string, unknown>

/** The Firestore reads the lookup needs. */
export interface AccessReader {
  getUser(uid: string): Promise<DocData | null>
  getStaff(uid: string): Promise<DocData | null>
  getPermissionSet(id: string): Promise<DocData | null>
  findPermissionSetByName(name: string): Promise<DocData | null>
}

/**
 * Where the permission list came from. Security rules only honour the first
 * two (the `permissions` array on the profile) and the `admin` token claim.
 */
export type PermissionSource =
  'user-profile' | 'staff-profile' | 'permission-set' | 'role-name' | 'none'

export interface ResolvedPermissions {
  permissions: string[]
  source: PermissionSource
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function stringList(value: unknown[]): string[] {
  return value.filter((entry): entry is string => typeof entry === 'string')
}

/** Same test as isUserRecordDisabled in lib/services/auth_session_service.dart. */
export function isUserRecordDisabled(data: DocData | null): boolean {
  if (data === null) return false
  const isDisabled = data.isDisabled === true
  const isActive = data.isActive !== false
  return isDisabled || !isActive
}

async function permissionsFromSet(
  reader: AccessReader,
  idOrName: string | null,
): Promise<string[]> {
  if (idOrName === null || idOrName === '') return []
  const byId = await reader.getPermissionSet(idOrName)
  if (byId !== null && Array.isArray(byId.permissions)) {
    return stringList(byId.permissions)
  }
  const byName = await reader.findPermissionSetByName(idOrName)
  if (byName !== null && Array.isArray(byName.permissions)) {
    return stringList(byName.permissions)
  }
  return []
}

/** The role's display name: the permission set's name when the role is a set id. */
async function resolveRoleName(
  reader: AccessReader,
  user: DocData | null,
  loadStaff: () => Promise<DocData | null>,
): Promise<string | null> {
  let roleId =
    user === null ? null : (stringOrNull(user.roleId) ?? stringOrNull(user.role))
  if (roleId === null) {
    const staff = await loadStaff()
    if (staff !== null) {
      roleId = stringOrNull(staff.role) ?? stringOrNull(staff.permissionSetId)
    }
  }
  if (roleId === null || roleId === '') return null

  try {
    const byId = await reader.getPermissionSet(roleId)
    const name = byId === null ? null : stringOrNull(byId.name)
    if (name !== null && name !== '') return name

    const byName = await reader.findPermissionSetByName(roleId)
    if (byName !== null) return stringOrNull(byName.name) ?? roleId
  } catch {
    // Lookup failed: fall back to the stored value.
  }
  return roleId
}

/**
 * Works out the account's permissions, in the order the Flutter apps use:
 *   1. `users/{uid}.permissions`
 *   2. the permission set named by `users/{uid}.roleId` / `.role`
 *   3. `staff/{uid}.permissions`
 *   4. the set named by `staff/{uid}.permissionSetId`, then `.role`
 *   5. a guess from the role's name (admin / finance / operator)
 *
 * Pass `userDoc` when the caller already has the profile (null = no profile).
 */
export async function resolvePermissions(
  reader: AccessReader,
  uid: string,
  userDoc?: DocData | null,
): Promise<ResolvedPermissions> {
  const none: ResolvedPermissions = { permissions: [], source: 'none' }

  const user = userDoc === undefined ? await reader.getUser(uid) : userDoc

  let staffLoaded: Promise<DocData | null> | undefined
  const loadStaff = () => (staffLoaded ??= reader.getStaff(uid))
  let roleNameLoaded: Promise<string | null> | undefined
  const loadRoleName = () => (roleNameLoaded ??= resolveRoleName(reader, user, loadStaff))

  const viaSet = async (permissions: string[]): Promise<ResolvedPermissions> => ({
    permissions: ensureOperatorManageItems(await loadRoleName(), permissions),
    source: 'permission-set',
  })

  let role: string | null = null

  if (user !== null) {
    const raw = user.permissions
    // A permissions value that is not a list is unusable: the rules refuse
    // such a profile and so did the Flutter lookup.
    if (raw != null && !Array.isArray(raw)) return none
    const explicit = Array.isArray(raw) ? stringList(raw) : []
    if (explicit.length > 0) return { permissions: explicit, source: 'user-profile' }

    role = stringOrNull(user.roleId) ?? stringOrNull(user.role)
    const fromRole = await permissionsFromSet(reader, role)
    if (fromRole.length > 0) return viaSet(fromRole)
  }

  const staff = await loadStaff()
  if (staff !== null) {
    const raw = staff.permissions
    if (raw != null && !Array.isArray(raw)) return none
    const explicit = Array.isArray(raw) ? stringList(raw) : []
    if (explicit.length > 0) return { permissions: explicit, source: 'staff-profile' }

    role ??= stringOrNull(staff.role)
    const fromSet = await permissionsFromSet(reader, stringOrNull(staff.permissionSetId))
    if (fromSet.length > 0) return viaSet(fromSet)
    const fromRole = await permissionsFromSet(reader, role)
    if (fromRole.length > 0) return viaSet(fromRole)
  }

  role ??= await loadRoleName()
  if (role !== null && role !== '') {
    const fromRole = await permissionsFromSet(reader, role)
    if (fromRole.length > 0) return viaSet(fromRole)
    const guessed = fallbackPermissionsForRoleName(role)
    if (guessed.length > 0) return { permissions: guessed, source: 'role-name' }
  }

  return none
}

export type AccessDecision =
  | { outcome: 'disabled' }
  | { outcome: 'denied'; reason: 'not-provisioned' | 'not-admin' }
  | {
      outcome: 'granted'
      permissions: string[]
      /**
       * False when the account got in through a role lookup the security
       * rules do not honour: it can browse, but its changes will be refused
       * until an administrator re-applies its role.
       */
      rulesEnforced: boolean
    }

/**
 * The gate itself. Disabled accounts are signed out; accounts with no
 * permissions, or without `admin`, are refused.
 */
export function decideAccess(input: {
  userDoc: DocData | null
  resolved: ResolvedPermissions
  adminClaim: boolean
}): AccessDecision {
  const { userDoc, resolved, adminClaim } = input

  if (isUserRecordDisabled(userDoc)) return { outcome: 'disabled' }
  if (resolved.permissions.length === 0) {
    return { outcome: 'denied', reason: 'not-provisioned' }
  }
  if (!hasPermission(resolved.permissions, 'admin')) {
    return { outcome: 'denied', reason: 'not-admin' }
  }

  const onProfile =
    resolved.source === 'user-profile' || resolved.source === 'staff-profile'
  return {
    outcome: 'granted',
    permissions: resolved.permissions,
    rulesEnforced:
      adminClaim || (onProfile && isAdminPermissionList(resolved.permissions)),
  }
}
