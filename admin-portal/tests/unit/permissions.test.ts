// Port of test/services/permission_service_test.dart, plus the helpers that
// mirror functions/index.js and PermissionService.
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_ROLE_PERMISSIONS,
  ensureOperatorManageItems,
  fallbackPermissionsForRoleName,
  hasPermission,
  isAdminPermissionList,
  PERMISSION_CATALOG,
} from '@/lib/permissions'

describe('hasPermission', () => {
  it('returns true when permission is in list', () => {
    expect(hasPermission(['admin', 'view_items'], 'admin')).toBe(true)
  })

  it('returns false when permission is not in list', () => {
    expect(hasPermission(['view_items'], 'admin')).toBe(false)
  })

  it('wildcard grants any permission', () => {
    expect(hasPermission(['*'], 'any_permission')).toBe(true)
  })

  it('empty list grants no permissions', () => {
    expect(hasPermission([], 'admin')).toBe(false)
  })

  it('exact match required (no partial)', () => {
    expect(hasPermission(['admin_read'], 'admin')).toBe(false)
  })

  it('multiple permissions checked correctly', () => {
    const perms = ['view_items', 'manage_items', 'view_reports']
    expect(hasPermission(perms, 'view_items')).toBe(true)
    expect(hasPermission(perms, 'manage_items')).toBe(true)
    expect(hasPermission(perms, 'admin')).toBe(false)
  })

  it('finance permissions set', () => {
    const finance = [...DEFAULT_ROLE_PERMISSIONS.Finance]
    expect(hasPermission(finance, 'finance')).toBe(true)
    expect(hasPermission(finance, 'edit_financial_fields')).toBe(true)
    expect(hasPermission(finance, 'admin')).toBe(false)
    expect(hasPermission(finance, 'manage_items')).toBe(false)
  })

  it('admin wildcard grants everything', () => {
    const admin = ['admin', 'manage_items', '*']
    expect(hasPermission(admin, 'anything')).toBe(true)
    expect(hasPermission(admin, 'finance')).toBe(true)
  })
})

describe('isAdminPermissionList', () => {
  it('matches the Cloud Functions helper: admin or wildcard', () => {
    expect(isAdminPermissionList(['admin'])).toBe(true)
    expect(isAdminPermissionList(['*'])).toBe(true)
    expect(isAdminPermissionList(['manage_items', 'view_reports'])).toBe(false)
    expect(isAdminPermissionList([])).toBe(false)
  })
})

describe('ensureOperatorManageItems', () => {
  it('adds manage_items to an operator role that lacks it', () => {
    expect(ensureOperatorManageItems('Operator', ['view_items'])).toEqual([
      'view_items',
      'manage_items',
    ])
    expect(ensureOperatorManageItems('Senior operator', ['view_items'])).toContain(
      'manage_items',
    )
  })

  it('leaves other roles and already-capable lists alone', () => {
    expect(ensureOperatorManageItems('Finance', ['view_items'])).toEqual(['view_items'])
    expect(ensureOperatorManageItems('Operator', ['manage_items'])).toEqual([
      'manage_items',
    ])
    expect(ensureOperatorManageItems('Operator', ['*'])).toEqual(['*'])
    expect(ensureOperatorManageItems(null, ['view_items'])).toEqual(['view_items'])
  })

  it('never invents permissions for an empty list', () => {
    expect(ensureOperatorManageItems('Operator', [])).toEqual([])
  })
})

describe('fallbackPermissionsForRoleName', () => {
  it('guesses from the role name, case-insensitively', () => {
    expect(fallbackPermissionsForRoleName('Super ADMIN')).toEqual([
      ...DEFAULT_ROLE_PERMISSIONS.Admin,
    ])
    expect(fallbackPermissionsForRoleName('finance team')).toEqual([
      ...DEFAULT_ROLE_PERMISSIONS.Finance,
    ])
    expect(fallbackPermissionsForRoleName('Operator')).toEqual([
      ...DEFAULT_ROLE_PERMISSIONS.Operator,
    ])
  })

  it('gives nothing for an unrecognised role', () => {
    expect(fallbackPermissionsForRoleName('Viewer')).toEqual([])
    expect(fallbackPermissionsForRoleName('')).toEqual([])
  })
})

describe('permission catalog', () => {
  it('covers every permission the default roles use', () => {
    const known = new Set(PERMISSION_CATALOG.map((entry) => entry.id))
    for (const permissions of Object.values(DEFAULT_ROLE_PERMISSIONS)) {
      for (const permission of permissions) expect(known).toContain(permission)
    }
  })

  it('has no duplicate ids', () => {
    const ids = PERMISSION_CATALOG.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
