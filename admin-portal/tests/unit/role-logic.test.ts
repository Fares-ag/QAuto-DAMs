// Roles, who holds them, and when a role edit must be refused.
import { describe, expect, it } from 'vitest'

import {
  holdersByName,
  holdersOf,
  outOfDateHolders,
  planDefaultRoles,
  roleEditProblem,
  roleOfUser,
  samePermissions,
  staffReferencing,
} from '@/data/role-logic'
import { parseAppUser, parsePermissionSet, parseStaffMember } from '@/data/schema/lookups'
import { DEFAULT_ROLE_PERMISSIONS } from '@/lib/permissions'

const admin = parsePermissionSet('adminset', {
  name: 'Admin',
  permissions: [...DEFAULT_ROLE_PERMISSIONS.Admin],
})
const operator = parsePermissionSet('opset', {
  name: 'Operator',
  permissions: ['view_items', 'manage_items'],
})
const roles = [admin, operator]

const boss = parseAppUser('boss', { roleId: 'adminset', permissions: admin.permissions })
const byId = parseAppUser('op1', {
  roleId: 'opset',
  permissions: ['manage_items', 'view_items'],
})
const byName = parseAppUser('op2', { role: 'operator', permissions: ['view_items'] })
const unknown = parseAppUser('x', { roleId: 'ghost', permissions: [] })
const users = [boss, byId, byName, unknown]

describe('who holds a role', () => {
  it('matches a profile by role id, or by role name', () => {
    expect(roleOfUser(byId, roles)?.id).toBe('opset')
    expect(roleOfUser(byName, roles)?.id).toBe('opset')
    expect(roleOfUser(unknown, roles)).toBeNull()
  })

  it('lists the holders of a role', () => {
    expect(holdersOf(operator, users, roles).map((user) => user.id)).toEqual([
      'op1',
      'op2',
    ])
    expect(holdersOf(admin, users, roles).map((user) => user.id)).toEqual(['boss'])
  })

  it('tells apart holders that point at the role by name', () => {
    const holders = holdersOf(operator, users, roles)
    expect(holdersByName(operator, holders).map((user) => user.id)).toEqual(['op2'])
  })

  it('counts staff records that name the role', () => {
    const staff = [
      parseStaffMember('s1', { permissionSetId: 'opset' }),
      parseStaffMember('s2', { role: 'Operator' }),
      parseStaffMember('s3', { role: 'adminset' }),
      parseStaffMember('s4', {}),
    ]
    expect(staffReferencing(operator, staff, roles).map((member) => member.id)).toEqual([
      's1',
      's2',
    ])
  })
})

describe('out-of-date holders', () => {
  it('ignores the order of permissions', () => {
    expect(samePermissions(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(samePermissions(['a'], ['a', 'b'])).toBe(false)
    expect(samePermissions([], [])).toBe(true)
  })

  it('flags holders whose copied permissions differ from the role', () => {
    const holders = holdersOf(operator, users, roles)
    expect(outOfDateHolders(operator, holders).map((user) => user.id)).toEqual(['op2'])
  })
})

describe('roleEditProblem', () => {
  const base = { roles, currentUid: 'boss' }

  it('allows an ordinary edit', () => {
    expect(
      roleEditProblem({
        ...base,
        role: operator,
        name: 'Operator',
        permissions: ['view_items'],
        holders: [byId],
      }),
    ).toBeNull()
  })

  it('requires a name', () => {
    expect(
      roleEditProblem({ ...base, role: null, name: '  ', permissions: [], holders: [] }),
    ).toMatch(/name/)
  })

  it('refuses a name another role already has, whatever the case', () => {
    expect(
      roleEditProblem({
        ...base,
        role: null,
        name: 'operator',
        permissions: [],
        holders: [],
      }),
    ).toMatch(/already a role called "Operator"/)
    // Keeping its own name is fine.
    expect(
      roleEditProblem({
        ...base,
        role: operator,
        name: 'OPERATOR',
        permissions: operator.permissions,
        holders: [],
      }),
    ).toBeNull()
  })

  it('stops an administrator removing admin from the role they hold', () => {
    expect(
      roleEditProblem({
        ...base,
        role: admin,
        name: 'Admin',
        permissions: ['manage_items'],
        holders: [boss],
      }),
    ).toMatch(/lock you out/)
    // Still an admin role (wildcard): allowed.
    expect(
      roleEditProblem({
        ...base,
        role: admin,
        name: 'Admin',
        permissions: ['*'],
        holders: [boss],
      }),
    ).toBeNull()
  })

  it('lets an administrator edit an admin role they do not hold', () => {
    expect(
      roleEditProblem({
        ...base,
        currentUid: 'someone-else',
        role: admin,
        name: 'Admin',
        permissions: ['manage_items'],
        holders: [boss],
      }),
    ).toBeNull()
  })

  it('refuses a rename while profiles point at the role by name', () => {
    expect(
      roleEditProblem({
        ...base,
        role: operator,
        name: 'Field operator',
        permissions: operator.permissions,
        holders: [byId, byName],
      }),
    ).toMatch(/1 user points at this role by its name/)
    expect(
      roleEditProblem({
        ...base,
        role: operator,
        name: 'Field operator',
        permissions: operator.permissions,
        holders: [byId],
      }),
    ).toBeNull()
  })
})

describe('planDefaultRoles', () => {
  it('creates all three when there are none', () => {
    const plan = planDefaultRoles([])
    expect(plan.create.map((role) => role.name)).toEqual(['Finance', 'Operator', 'Admin'])
    expect(plan.create.find((role) => role.name === 'Admin')?.permissions).toEqual([
      ...DEFAULT_ROLE_PERMISSIONS.Admin,
    ])
    expect(plan.update).toEqual([])
  })

  it('creates only what is missing, matching names case-insensitively', () => {
    const plan = planDefaultRoles([parsePermissionSet('a', { name: 'ADMIN' }), operator])
    expect(plan.create.map((role) => role.name)).toEqual(['Finance'])
  })

  it('repairs an Operator role that cannot manage items', () => {
    const old = parsePermissionSet('old', {
      name: 'operator',
      permissions: ['view_items'],
    })
    expect(planDefaultRoles([old, admin]).update).toEqual([
      { id: 'old', name: 'operator', permissions: ['view_items', 'manage_items'] },
    ])
  })

  it('does nothing when the defaults are in place', () => {
    const finance = parsePermissionSet('f', { name: 'Finance', permissions: ['finance'] })
    expect(planDefaultRoles([admin, operator, finance])).toEqual({
      create: [],
      update: [],
    })
  })
})
