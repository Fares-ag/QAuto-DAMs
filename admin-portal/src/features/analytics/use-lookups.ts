import { useMemo } from 'react'

import {
  useCategories,
  useDepartments,
  useLocations,
  useStaff,
  useUsers,
} from '@/data/collections'
import type { Named } from '@/data/resolve'

import type { InventoryLookups } from './compute'

/**
 * The reference collections the analytics need, in the id + name shape the
 * calculations use. Staff and users expose `displayName`, so they are mapped.
 */
export function useInventoryLookups(): {
  lookups: InventoryLookups
  /** Login profiles as id + name, for naming history actors. */
  users: readonly Named[]
} {
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()
  const staff = useStaff()
  const users = useUsers()

  const staffNames = useMemo(
    () => staff.data.map((member) => ({ id: member.id, name: member.displayName })),
    [staff.data],
  )
  const userNames = useMemo(
    () => users.data.map((user) => ({ id: user.id, name: user.displayName })),
    [users.data],
  )

  const lookups = useMemo<InventoryLookups>(
    () => ({
      departments: departments.data,
      categories: categories.data,
      locations: locations.data,
      staff: staffNames,
    }),
    [departments.data, categories.data, locations.data, staffNames],
  )

  return { lookups, users: userNames }
}
