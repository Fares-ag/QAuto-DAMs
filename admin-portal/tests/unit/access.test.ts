// Who gets into the Admin portal. Mirrors PortalAccessGate and the lookup in
// PermissionService, so the React portal admits the same accounts the Flutter
// one does.
import { describe, expect, it } from 'vitest'

import {
  decideAccess,
  isUserRecordDisabled,
  resolvePermissions,
  type AccessReader,
  type DocData,
  type ResolvedPermissions,
} from '@/auth/access'
import { DEFAULT_ROLE_PERMISSIONS } from '@/lib/permissions'

const ADMIN = [...DEFAULT_ROLE_PERMISSIONS.Admin]

interface World {
  users?: Record<string, DocData>
  staff?: Record<string, DocData>
  /** Keyed by document id. */
  permissionSets?: Record<string, DocData>
}

function readerFor(world: World): AccessReader & { reads: string[] } {
  const reads: string[] = []
  return {
    reads,
    getUser: (uid) => {
      reads.push(`users/${uid}`)
      return Promise.resolve(world.users?.[uid] ?? null)
    },
    getStaff: (uid) => {
      reads.push(`staff/${uid}`)
      return Promise.resolve(world.staff?.[uid] ?? null)
    },
    getPermissionSet: (id) => {
      reads.push(`permissionSets/${id}`)
      return Promise.resolve(world.permissionSets?.[id] ?? null)
    },
    findPermissionSetByName: (name) => {
      reads.push(`permissionSets?name=${name}`)
      const match = Object.values(world.permissionSets ?? {}).find(
        (set) => set.name === name,
      )
      return Promise.resolve(match ?? null)
    },
  }
}

describe('isUserRecordDisabled', () => {
  it('is false for a missing profile and for a plain active one', () => {
    expect(isUserRecordDisabled(null)).toBe(false)
    expect(isUserRecordDisabled({})).toBe(false)
    expect(isUserRecordDisabled({ isActive: true, isDisabled: false })).toBe(false)
  })

  it('is true when either flag says so', () => {
    expect(isUserRecordDisabled({ isDisabled: true })).toBe(true)
    expect(isUserRecordDisabled({ isActive: false })).toBe(true)
    expect(isUserRecordDisabled({ isActive: true, isDisabled: true })).toBe(true)
  })
})

describe('resolvePermissions', () => {
  it('uses the permissions array on the user profile first', async () => {
    const reader = readerFor({
      users: { u: { permissions: ['admin', '*'], roleId: 'whatever' } },
      staff: { u: { permissions: ['view_items'] } },
    })
    await expect(resolvePermissions(reader, 'u')).resolves.toEqual({
      permissions: ['admin', '*'],
      source: 'user-profile',
    })
    // Nothing else needs reading once the profile answers.
    expect(reader.reads).toEqual(['users/u'])
  })

  it('does not re-read the profile when the caller already has it', async () => {
    const reader = readerFor({})
    const result = await resolvePermissions(reader, 'u', { permissions: ['admin'] })
    expect(result.source).toBe('user-profile')
    expect(reader.reads).toEqual([])
  })

  it('falls back to the permission set named by roleId', async () => {
    const reader = readerFor({
      users: { u: { roleId: 'adminset' } },
      permissionSets: { adminset: { name: 'Admin', permissions: ADMIN } },
    })
    await expect(resolvePermissions(reader, 'u')).resolves.toEqual({
      permissions: ADMIN,
      source: 'permission-set',
    })
  })

  it('finds a permission set by name when the role is not a document id', async () => {
    const reader = readerFor({
      users: { u: { role: 'Finance' } },
      permissionSets: {
        abc123: { name: 'Finance', permissions: ['finance', 'view_items'] },
      },
    })
    const result = await resolvePermissions(reader, 'u')
    expect(result).toEqual({
      permissions: ['finance', 'view_items'],
      source: 'permission-set',
    })
  })

  it('prefers roleId over role on the user profile', async () => {
    const reader = readerFor({
      users: { u: { roleId: 'opset', role: 'adminset' } },
      permissionSets: {
        opset: { name: 'Operator', permissions: ['view_items', 'manage_items'] },
        adminset: { name: 'Admin', permissions: ADMIN },
      },
    })
    const result = await resolvePermissions(reader, 'u')
    expect(result.permissions).toEqual(['view_items', 'manage_items'])
  })

  it('gives an operator role manage_items even if its set omits it', async () => {
    const reader = readerFor({
      users: { u: { roleId: 'opset' } },
      permissionSets: { opset: { name: 'Operator', permissions: ['view_items'] } },
    })
    const result = await resolvePermissions(reader, 'u')
    expect(result.permissions).toEqual(['view_items', 'manage_items'])
  })

  it('reads the staff record when there is no user profile', async () => {
    const reader = readerFor({ staff: { u: { permissions: ['admin'] } } })
    await expect(resolvePermissions(reader, 'u')).resolves.toEqual({
      permissions: ['admin'],
      source: 'staff-profile',
    })
  })

  it('uses staff.permissionSetId, then staff.role', async () => {
    const bySetId = readerFor({
      staff: { u: { permissionSetId: 'adminset', role: 'opset' } },
      permissionSets: {
        adminset: { name: 'Admin', permissions: ADMIN },
        opset: { name: 'Operator', permissions: ['view_items'] },
      },
    })
    expect((await resolvePermissions(bySetId, 'u')).permissions).toEqual(ADMIN)

    const byRole = readerFor({
      staff: { u: { role: 'adminset' } },
      permissionSets: { adminset: { name: 'Admin', permissions: ADMIN } },
    })
    expect((await resolvePermissions(byRole, 'u')).permissions).toEqual(ADMIN)
  })

  it('guesses from the role name only as a last resort', async () => {
    const reader = readerFor({ users: { u: { role: 'Super Admin' } } })
    await expect(resolvePermissions(reader, 'u')).resolves.toEqual({
      permissions: ADMIN,
      source: 'role-name',
    })
  })

  it('gives nothing to an account with no profile at all', async () => {
    const reader = readerFor({})
    await expect(resolvePermissions(reader, 'ghost')).resolves.toEqual({
      permissions: [],
      source: 'none',
    })
  })

  it('gives nothing when the role is unknown and its name means nothing', async () => {
    const reader = readerFor({ users: { u: { roleId: 'viewer' } } })
    expect((await resolvePermissions(reader, 'u')).permissions).toEqual([])
  })

  it('treats a permissions value that is not a list as unusable', async () => {
    // The security rules call .hasAny() on it and refuse the request.
    const reader = readerFor({
      users: { u: { permissions: { admin: true }, roleId: 'adminset' } },
      permissionSets: { adminset: { name: 'Admin', permissions: ADMIN } },
    })
    await expect(resolvePermissions(reader, 'u')).resolves.toEqual({
      permissions: [],
      source: 'none',
    })
  })

  it('ignores an empty permissions array and carries on down the list', async () => {
    const reader = readerFor({
      users: { u: { permissions: [], roleId: 'adminset' } },
      permissionSets: { adminset: { name: 'Admin', permissions: ADMIN } },
    })
    expect((await resolvePermissions(reader, 'u')).source).toBe('permission-set')
  })

  it('lets a read failure surface to the caller', async () => {
    const reader = readerFor({})
    reader.getUser = () => Promise.reject(new Error('permission-denied'))
    await expect(resolvePermissions(reader, 'u')).rejects.toThrow('permission-denied')
  })
})

describe('decideAccess', () => {
  const profile = (permissions: string[]): ResolvedPermissions => ({
    permissions,
    source: 'user-profile',
  })

  it('admits an administrator', () => {
    expect(
      decideAccess({ userDoc: {}, resolved: profile(['admin']), adminClaim: true }),
    ).toEqual({ outcome: 'granted', permissions: ['admin'], rulesEnforced: true })
  })

  it('admits a wildcard holder', () => {
    const decision = decideAccess({
      userDoc: {},
      resolved: profile(['*']),
      adminClaim: false,
    })
    expect(decision).toMatchObject({ outcome: 'granted', rulesEnforced: true })
  })

  it('refuses an operator', () => {
    expect(
      decideAccess({
        userDoc: {},
        resolved: profile(['view_items', 'manage_items']),
        adminClaim: false,
      }),
    ).toEqual({ outcome: 'denied', reason: 'not-admin' })
  })

  it('refuses a finance user', () => {
    const decision = decideAccess({
      userDoc: {},
      resolved: profile([...DEFAULT_ROLE_PERMISSIONS.Finance]),
      adminClaim: false,
    })
    expect(decision).toEqual({ outcome: 'denied', reason: 'not-admin' })
  })

  it('refuses an account that was never provisioned', () => {
    expect(
      decideAccess({
        userDoc: null,
        resolved: { permissions: [], source: 'none' },
        adminClaim: false,
      }),
    ).toEqual({ outcome: 'denied', reason: 'not-provisioned' })
  })

  it('refuses a stale admin claim with no profile behind it', () => {
    // A demoted admin whose ID token has not expired yet.
    expect(
      decideAccess({
        userDoc: null,
        resolved: { permissions: [], source: 'none' },
        adminClaim: true,
      }),
    ).toEqual({ outcome: 'denied', reason: 'not-provisioned' })
  })

  it('signs out a disabled account, whatever its permissions', () => {
    expect(
      decideAccess({
        userDoc: { isDisabled: true },
        resolved: profile(['admin', '*']),
        adminClaim: true,
      }),
    ).toEqual({ outcome: 'disabled' })
    expect(
      decideAccess({
        userDoc: { isActive: false },
        resolved: profile(['admin']),
        adminClaim: false,
      }),
    ).toEqual({ outcome: 'disabled' })
  })

  it('flags admins the security rules will not recognise', () => {
    // Admitted through a permission-set or role-name lookup: the Flutter
    // portal lets them in too, but the rules only read the profile's
    // permissions array (or the admin claim), so their writes are refused.
    for (const source of ['permission-set', 'role-name'] as const) {
      expect(
        decideAccess({
          userDoc: { roleId: 'Admin' },
          resolved: { permissions: ['admin', '*'], source },
          adminClaim: false,
        }),
      ).toEqual({ outcome: 'granted', permissions: ['admin', '*'], rulesEnforced: false })
    }
  })

  it('treats the admin claim as rules-enforced even without a profile array', () => {
    const decision = decideAccess({
      userDoc: { roleId: 'adminset' },
      resolved: { permissions: ['admin'], source: 'permission-set' },
      adminClaim: true,
    })
    expect(decision).toMatchObject({ outcome: 'granted', rulesEnforced: true })
  })
})
