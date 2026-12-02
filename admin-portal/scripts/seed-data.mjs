// Demo data for the Firebase emulators: accounts for every access case and a
// small inventory that includes the awkward shapes found in real data
// (name-instead-of-id references, statuses that are not statuses, a nameless
// asset). Used by seed-emulators.mjs and read by the e2e tests, so the
// numbers they assert come from here rather than being typed twice.

export const PASSWORD = 'Passw0rd!'

export const ADMIN_PERMISSIONS = [
  'admin',
  'manage_items',
  'manage_departments',
  'manage_staff',
  'view_reports',
  '*',
]
export const FINANCE_PERMISSIONS = [
  'finance',
  'edit_financial_fields',
  'edit_asset_number',
  'view_items',
  'view_reports',
]
export const OPERATOR_PERMISSIONS = ['view_items', 'manage_items']

export const VIEWER_PERMISSIONS = ['view_items']

export const permissionSets = {
  viewerset: {
    name: 'Viewer',
    description: 'Can look, cannot change',
    permissions: VIEWER_PERMISSIONS,
  },
  adminset: { name: 'Admin', description: 'Full access', permissions: ADMIN_PERMISSIONS },
  financeset: {
    name: 'Finance',
    description: 'Finance portal',
    permissions: FINANCE_PERMISSIONS,
  },
  opset: {
    name: 'Operator',
    description: 'Day-to-day asset work',
    permissions: OPERATOR_PERMISSIONS,
  },
}

/**
 * One account per access case. `profile` is the users/{uid} document (null =
 * none), `claims` the custom claims, `authDisabled` the Firebase Auth flag.
 */
export const accounts = {
  admin: {
    uid: 'seed-admin',
    email: 'admin@qauto.test',
    displayName: 'Aisha Admin',
    claims: { admin: true },
    profile: { roleId: 'adminset', role: 'adminset', permissions: ADMIN_PERMISSIONS },
  },
  secondAdmin: {
    uid: 'seed-admin-2',
    email: 'admin2@qauto.test',
    displayName: 'Bilal Admin',
    claims: { admin: true },
    profile: { roleId: 'adminset', role: 'adminset', permissions: ADMIN_PERMISSIONS },
  },
  operator: {
    uid: 'seed-operator',
    email: 'operator@qauto.test',
    displayName: 'Omar Operator',
    profile: { roleId: 'opset', role: 'opset', permissions: OPERATOR_PERMISSIONS },
  },
  finance: {
    uid: 'seed-finance',
    email: 'finance@qauto.test',
    displayName: 'Fatima Finance',
    profile: {
      roleId: 'financeset',
      role: 'financeset',
      permissions: FINANCE_PERMISSIONS,
    },
  },
  // Disabled the way setUserDisabled does it: Auth account and profile both.
  disabled: {
    uid: 'seed-disabled',
    email: 'disabled@qauto.test',
    displayName: 'Dana Disabled',
    authDisabled: true,
    profile: {
      roleId: 'adminset',
      role: 'adminset',
      permissions: ADMIN_PERMISSIONS,
      isActive: false,
      isDisabled: true,
    },
  },
  // An old profile: a role name, no permissions array, no admin claim. The
  // portal admits it (as the Flutter portal does) but the rules refuse its
  // writes, so the portal shows a warning banner.
  legacyAdmin: {
    uid: 'seed-legacy',
    email: 'legacy@qauto.test',
    displayName: 'Layla Legacy',
    profile: { role: 'Admin' },
  },
  // Accounts the people-and-access tests change, so the ones above stay as
  // the access tests expect them.
  roleTarget: {
    uid: 'seed-role-target',
    email: 'rana@qauto.test',
    displayName: 'Rana RoleTarget',
    profile: { roleId: 'opset', role: 'opset', permissions: OPERATOR_PERMISSIONS },
  },
  disableTarget: {
    uid: 'seed-disable-target',
    email: 'dalia@qauto.test',
    displayName: 'Dalia DisableTarget',
    profile: { roleId: 'opset', role: 'opset', permissions: OPERATOR_PERMISSIONS },
  },
  passwordTarget: {
    uid: 'seed-password-target',
    email: 'karim@qauto.test',
    displayName: 'Karim PasswordTarget',
    profile: { roleId: 'opset', role: 'opset', permissions: OPERATOR_PERMISSIONS },
  },
  viewer: {
    uid: 'seed-viewer',
    email: 'viewer@qauto.test',
    displayName: 'Vera Viewer',
    profile: { roleId: 'viewerset', role: 'viewerset', permissions: VIEWER_PERMISSIONS },
  },
  // A bare Firebase Auth account nobody provisioned.
  noProfile: {
    uid: 'seed-noprofile',
    email: 'noprofile@qauto.test',
    displayName: 'Nadia NoProfile',
    profile: null,
  },
}

export const departments = {
  'dept-workshop': { name: 'Workshop', nameLower: 'workshop', isActive: true },
  'dept-fleet': { name: 'Fleet', nameLower: 'fleet', isActive: true },
  'dept-finance': { name: 'Finance', nameLower: 'finance', isActive: true },
  'dept-it': {
    name: 'IT',
    nameLower: 'it',
    description: 'Closed in 2024',
    isActive: false,
  },
}

export const categories = {
  'cat-vehicles': { name: 'Vehicles', isActive: true },
  'cat-equipment': { name: 'Equipment', isActive: true },
  'cat-electronics': {
    name: 'Electronics',
    description: 'Laptops, tablets, scanners',
    isActive: true,
  },
}

export const locations = {
  'loc-main': { name: 'Main yard', address: 'Industrial Area, Doha', isPrimary: true },
  'loc-b': { name: 'Warehouse B', notes: 'Gate 2', isPrimary: false },
}

export const staff = {
  'staff-ahmed': {
    displayName: 'Ahmed Khan',
    email: 'ahmed@qauto.test',
    departmentId: 'dept-fleet',
    isActive: true,
  },
  'staff-sara': {
    displayName: 'Sara Ali',
    email: 'sara@qauto.test',
    departmentId: 'dept-workshop',
    isActive: true,
  },
  'staff-yusuf': {
    displayName: 'Yusuf Noor',
    email: 'yusuf@qauto.test',
    departmentId: 'dept-finance',
    isActive: false,
  },
}

const pad = (value, width) => String(value).padStart(width, '0')

const KINDS = [
  { label: 'Hydraulic lift', categoryId: 'cat-equipment', departmentId: 'dept-workshop' },
  {
    label: 'Diagnostic scanner',
    categoryId: 'cat-electronics',
    departmentId: 'dept-workshop',
  },
  { label: 'Laptop', categoryId: 'cat-electronics', departmentId: 'dept-finance' },
  { label: 'Pickup truck', categoryId: 'cat-vehicles', departmentId: 'dept-fleet' },
]
const STATUS_CYCLE = [
  'active',
  'active',
  'active',
  'inactive',
  'maintenance',
  'retired',
  'rejected',
]
const STAFF_IDS = Object.keys(staff)

/** @returns {Record<string, Record<string, unknown>>} items keyed by document id */
function buildItems() {
  const items = {}

  // 40 assets as the apps write them today.
  for (let i = 1; i <= 40; i++) {
    const kind = KINDS[i % KINDS.length]
    const item = {
      assetId: `QA-2025-${pad(i, 4)}`,
      name: `${kind.label} ${i}`,
      categoryId: kind.categoryId,
      departmentId: kind.departmentId,
      status: i <= 5 ? 'pending' : STATUS_CYCLE[i % STATUS_CYCLE.length],
      locationId: i % 2 === 0 ? 'loc-main' : 'loc-b',
      quantity: 1,
      isAvailable: true,
      isTagged: false,
      isWrittenOff: false,
      purchasePrice: 1000 + i * 250,
      purchaseDate: new Date(Date.UTC(2023, i % 12, 1 + (i % 27))),
    }
    if (i % 3 === 0) item.assignedTo = STAFF_IDS[i % STAFF_IDS.length]
    if (i % 4 === 0)
      item.qrCodeUrl = `https://example.test/items/qr_codes/item-${pad(i, 3)}/1.png`
    items[`item-${pad(i, 3)}`] = item
  }

  // 6 vehicles as the old Excel import wrote them: names where ids belong,
  // a status that is not one, the value in customFields.
  for (let i = 1; i <= 6; i++) {
    items[`import-${pad(i, 3)}`] = {
      assetId: `${100000 + i}`,
      name: `Toyota Hilux ${i}`,
      categoryId: 'vehicles',
      departmentId: 'fleet',
      status: 'In Use',
      description: 'Hilux 2.7 DC',
      assignedTo: 'Ahmed',
      customFields: { currentValue: 80000 + i * 1000 },
      tags: [`${100000 + i}`],
      isAvailable: true,
      isTagged: false,
      isWrittenOff: false,
    }
  }

  // Older rows: status "available", legacy field names.
  for (let i = 1; i <= 2; i++) {
    items[`legacy-${pad(i, 3)}`] = {
      qrCodeId: `OLD-${pad(i, 3)}`,
      name: `Legacy forklift ${i}`,
      category: 'Equipment',
      department: 'Workshop',
      status: 'available',
      isTagged: true,
    }
  }

  // No name at all: must still be listed (the Flutter list drops it).
  items['nameless-001'] = {
    assetId: 'NO-NAME-1',
    categoryId: 'cat-equipment',
    departmentId: 'dept-workshop',
    status: 'active',
  }

  // A name stored as a map.
  items['mapname-001'] = {
    assetId: 'MAP-NAME-1',
    name: { name: 'Mapped compressor' },
    categoryId: 'cat-equipment',
    departmentId: { id: 'dept-workshop', name: 'Workshop' },
    status: 'active',
  }

  return items
}

export const items = buildItems()

const itemList = Object.values(items)
const normalizedStatus = (item) => {
  const value = typeof item.status === 'string' ? item.status.trim().toLowerCase() : ''
  return value === 'available' ? 'active' : value
}
const KNOWN_STATUSES = [
  'active',
  'pending',
  'inactive',
  'maintenance',
  'retired',
  'rejected',
]

/** What the dashboard should show for this seed. */
export const expected = {
  totalAssets: itemList.length,
  assigned: itemList.filter(
    (item) => typeof item.assignedTo === 'string' && item.assignedTo.trim() !== '',
  ).length,
  tagged: itemList.filter((item) => Boolean(item.qrCodeUrl) || item.isTagged === true)
    .length,
  pending: itemList.filter((item) => normalizedStatus(item) === 'pending').length,
  active: itemList.filter((item) => normalizedStatus(item) === 'active').length,
  unrecognisedStatus: itemList.filter(
    (item) => !KNOWN_STATUSES.includes(normalizedStatus(item)),
  ).length,
  staff: Object.keys(staff).length,
  departments: Object.keys(departments).length,
}
