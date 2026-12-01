/**
 * Permission strings and the pure checks on them.
 *
 * Ported from lib/services/permission_service.dart and the helpers in
 * functions/index.js. Security rules are the real boundary (firestore.rules
 * `hasPerm`); this only decides what the UI shows.
 */

export interface PermissionInfo {
  id: string
  label: string
  description: string
}

/** Every permission the rules or the apps look at. */
export const PERMISSION_CATALOG: readonly PermissionInfo[] = [
  {
    id: 'admin',
    label: 'Administrator',
    description:
      'Full access: users, roles, settings, and everything the other permissions allow.',
  },
  {
    id: '*',
    label: 'Everything (wildcard)',
    description: 'Passes every permission check. Only for administrator roles.',
  },
  {
    id: 'manage_items',
    label: 'Manage assets',
    description: 'Create and edit assets and categories, approve pending assets.',
  },
  {
    id: 'manage_departments',
    label: 'Manage departments',
    description: 'Create and edit departments and locations.',
  },
  {
    id: 'manage_staff',
    label: 'Manage staff',
    description: 'Create and edit staff records.',
  },
  {
    id: 'view_reports',
    label: 'View reports',
    description: 'Open the reports hub and export data.',
  },
  {
    id: 'view_items',
    label: 'View assets',
    description: 'Browse assets in the apps.',
  },
  {
    id: 'finance',
    label: 'Finance',
    description: 'Use the Finance portal and edit financial fields.',
  },
  {
    id: 'edit_financial_fields',
    label: 'Edit financial fields',
    description: 'Edit purchase price, SAP codes and other finance fields.',
  },
  {
    id: 'edit_asset_number',
    label: 'Edit asset number',
    description: 'Edit the SAP asset number.',
  },
]

/** Default roles, as created by ensureDefaultPermissionSets in the Flutter app. */
export const DEFAULT_ROLE_PERMISSIONS = {
  Admin: [
    'admin',
    'manage_items',
    'manage_departments',
    'manage_staff',
    'view_reports',
    '*',
  ],
  Finance: [
    'finance',
    'edit_financial_fields',
    'edit_asset_number',
    'view_items',
    'view_reports',
  ],
  Operator: ['view_items', 'manage_items'],
} as const satisfies Record<string, readonly string[]>

/** True when the list holds the permission, or the wildcard. */
export function hasPermission(
  permissions: readonly string[],
  permission: string,
): boolean {
  return permissions.includes(permission) || permissions.includes('*')
}

/**
 * True when the list makes its holder an administrator. Matches
 * isAdminPermissionList in functions/index.js and `hasPerm('admin')` in the
 * rules: the wildcard counts.
 */
export function isAdminPermissionList(permissions: readonly string[]): boolean {
  return permissions.includes('admin') || permissions.includes('*')
}

/**
 * Operators can always add and edit items, even when an old permission set
 * left `manage_items` out (PermissionService._ensureOperatorManageItems).
 */
export function ensureOperatorManageItems(
  resolvedRole: string | null,
  permissions: readonly string[],
): string[] {
  if (permissions.length === 0) return []
  const role = (resolvedRole ?? '').toLowerCase()
  if (!role.includes('operator')) return [...permissions]
  if (
    permissions.includes('manage_items') ||
    permissions.includes('admin') ||
    permissions.includes('*')
  ) {
    return [...permissions]
  }
  return [...permissions, 'manage_items']
}

/**
 * Last-resort permissions for a role that has no permission set, chosen by
 * the role's name. The rules do NOT honour these (they only read the
 * `permissions` array on the profile), so an account that gets in this way
 * can browse but its writes are refused.
 */
export function fallbackPermissionsForRoleName(role: string): string[] {
  const lower = role.toLowerCase()
  if (lower.includes('admin')) return [...DEFAULT_ROLE_PERMISSIONS.Admin]
  if (lower.includes('finance')) return [...DEFAULT_ROLE_PERMISSIONS.Finance]
  if (lower.includes('operator')) return [...DEFAULT_ROLE_PERMISSIONS.Operator]
  return []
}
