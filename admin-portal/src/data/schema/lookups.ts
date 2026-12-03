/**
 * The small reference collections: categories, departments, locations,
 * staff, users and permission sets. Mirrors of the same-named classes in
 * lib/models/firestore_models.dart.
 */
import {
  boolFromUnknown,
  intFromUnknown,
  parseTimestamp,
  plainString,
  stringListFromUnknown,
  type DocData,
} from './lenient'

export interface Category {
  id: string
  name: string
  description: string | null
  parentId: string | null
  sortOrder: number | null
  isActive: boolean
}

export function parseCategory(id: string, json: DocData): Category {
  return {
    id,
    name: plainString(json.name) ?? id,
    description: plainString(json.description),
    parentId: plainString(json.parentId),
    sortOrder: intFromUnknown(json.sortOrder),
    isActive: boolFromUnknown(json.isActive) ?? true,
  }
}

export interface Department {
  id: string
  name: string
  code: string | null
  description: string | null
  managerId: string | null
  parentDepartmentId: string | null
  createdAt: Date | null
  updatedAt: Date | null
  isActive: boolean
}

export function parseDepartment(id: string, json: DocData): Department {
  return {
    id,
    name: plainString(json.name) ?? id,
    code: plainString(json.code),
    description: plainString(json.description),
    managerId: plainString(json.managerId),
    parentDepartmentId: plainString(json.parentDepartmentId),
    createdAt: parseTimestamp(json.createdAt),
    updatedAt: parseTimestamp(json.updatedAt),
    isActive: boolFromUnknown(json.isActive) ?? true,
  }
}

export interface Location {
  id: string
  name: string
  address: string | null
  notes: string | null
  parentLocationId: string | null
  isPrimary: boolean
}

export function parseLocation(id: string, json: DocData): Location {
  return {
    id,
    name: plainString(json.name) ?? id,
    address: plainString(json.address),
    notes: plainString(json.notes),
    parentLocationId: plainString(json.parentLocationId),
    isPrimary: boolFromUnknown(json.isPrimary) ?? false,
  }
}

export interface PermissionSet {
  id: string
  name: string
  description: string | null
  permissions: string[]
}

export function parsePermissionSet(id: string, json: DocData): PermissionSet {
  return {
    id,
    name: plainString(json.name) ?? id,
    description: plainString(json.description),
    permissions: stringListFromUnknown(json.permissions),
  }
}

/** A person on the roster. May or may not have a login (`users/{id}`). */
export interface StaffMember {
  id: string
  displayName: string
  email: string
  role: string | null
  phoneNumber: string | null
  departmentId: string | null
  permissionSetId: string | null
  isActive: boolean
  photoUrl: string | null
  createdAt: Date | null
  lastSignIn: Date | null
}

export function parseStaffMember(id: string, json: DocData): StaffMember {
  return {
    id,
    // Records made outside the apps may hold the name under another key.
    // Showing the email beats showing the document id.
    displayName:
      plainString(json.displayName) ??
      plainString(json.name) ??
      plainString(json.fullName) ??
      plainString(json.email) ??
      id,
    email: plainString(json.email) ?? '',
    role: plainString(json.role),
    phoneNumber: plainString(json.phoneNumber) ?? plainString(json.phone),
    departmentId: plainString(json.departmentId) ?? plainString(json.department),
    permissionSetId: plainString(json.permissionSetId),
    isActive: boolFromUnknown(json.isActive) ?? true,
    photoUrl: plainString(json.photoUrl),
    createdAt: parseTimestamp(json.createdAt),
    lastSignIn: parseTimestamp(json.lastSignIn),
  }
}

/** A login profile (`users/{uid}`), created by the createAppUser function. */
export interface AppUser {
  id: string
  email: string
  displayName: string
  phoneNumber: string | null
  departmentId: string | null
  subDepartmentId: string | null
  /** The role: a `permissionSets` id, or (legacy data) a role name. */
  permissionSetId: string | null
  isDisabled: boolean
  photoUrl: string | null
  lastSignIn: Date | null
  createdAt: Date | null
  /** The denormalised list the security rules read. */
  permissions: string[]
}

export function parseAppUser(id: string, json: DocData): AppUser {
  // Both spellings exist in Firestore: name/displayName, department/
  // departmentId, roleId/role/permissionSetId, isActive/isDisabled.
  const isActive = boolFromUnknown(json.isActive)
  return {
    id,
    email: plainString(json.email) ?? '',
    // An account code means nothing to an admin; the email at least names
    // the person.
    displayName:
      plainString(json.name) ??
      plainString(json.displayName) ??
      plainString(json.email) ??
      id,
    phoneNumber: plainString(json.phoneNumber),
    departmentId: plainString(json.department) ?? plainString(json.departmentId),
    subDepartmentId: plainString(json.subDepartmentId),
    permissionSetId:
      plainString(json.roleId) ??
      plainString(json.role) ??
      plainString(json.permissionSetId),
    isDisabled:
      isActive !== null ? !isActive : (boolFromUnknown(json.isDisabled) ?? false),
    photoUrl: plainString(json.photoUrl),
    lastSignIn: parseTimestamp(json.lastSignIn),
    createdAt: parseTimestamp(json.createdAt),
    permissions: stringListFromUnknown(json.permissions),
  }
}
