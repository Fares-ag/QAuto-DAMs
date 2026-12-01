/**
 * The collections the portal keeps live for the session, and hooks to read
 * them.
 */
import { createLiveCollection, useLiveCollection } from './live-collection'
import { parseItem } from './schema/item'
import {
  parseAppUser,
  parseCategory,
  parseDepartment,
  parseLocation,
  parsePermissionSet,
  parseStaffMember,
} from './schema/lookups'

export const itemsCollection = createLiveCollection('items', parseItem)
export const departmentsCollection = createLiveCollection('departments', parseDepartment)
export const categoriesCollection = createLiveCollection('categories', parseCategory)
export const locationsCollection = createLiveCollection('locations', parseLocation)
export const staffCollection = createLiveCollection('staff', parseStaffMember)
export const usersCollection = createLiveCollection('users', parseAppUser)
export const permissionSetsCollection = createLiveCollection(
  'permissionSets',
  parsePermissionSet,
)

export const useItems = () => useLiveCollection(itemsCollection)
export const useDepartments = () => useLiveCollection(departmentsCollection)
export const useCategories = () => useLiveCollection(categoriesCollection)
export const useLocations = () => useLiveCollection(locationsCollection)
export const useStaff = () => useLiveCollection(staffCollection)
export const useUsers = () => useLiveCollection(usersCollection)
export const usePermissionSets = () => useLiveCollection(permissionSetsCollection)
