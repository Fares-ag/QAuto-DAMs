/**
 * The values stored in an item's `status` field.
 *
 * Port of lib/models/item_status.dart. Keep the two in step: the Flutter apps
 * read and write the same field. "Assigned" is not a status; it is derived
 * from the item having an assignee.
 */
export const ItemStatus = {
  pending: 'pending',
  active: 'active',
  inactive: 'inactive',
  maintenance: 'maintenance',
  retired: 'retired',
  rejected: 'rejected',
} as const

export type ItemStatusValue = (typeof ItemStatus)[keyof typeof ItemStatus]

/** Statuses a user may pick when creating an item. */
export const CREATABLE_STATUSES: readonly ItemStatusValue[] = [
  ItemStatus.pending,
  ItemStatus.active,
  ItemStatus.inactive,
]

/** Every status, in display order. */
export const ALL_STATUSES: readonly ItemStatusValue[] = [
  ItemStatus.active,
  ItemStatus.pending,
  ItemStatus.inactive,
  ItemStatus.maintenance,
  ItemStatus.retired,
  ItemStatus.rejected,
]

/** Lower-cased, trimmed status; legacy "available" maps to "active". */
export function normalizeStatus(raw: string | null | undefined): string {
  const value = (raw ?? '').trim().toLowerCase()
  return value === 'available' ? ItemStatus.active : value
}

export function isKnownStatus(value: string): value is ItemStatusValue {
  return (ALL_STATUSES as readonly string[]).includes(value)
}

/** Human-readable label, e.g. "Pending". Unknown values are shown as they are. */
export function statusLabel(raw: string | null | undefined): string {
  const value = (raw ?? '').trim()
  if (value === '') return 'Unknown'
  const lower = value.toLowerCase()
  if (isKnownStatus(lower)) return lower.charAt(0).toUpperCase() + lower.slice(1)
  return value
}

/** In service and usable. */
export function isActiveStatus(raw: string | null | undefined): boolean {
  return normalizeStatus(raw) === ItemStatus.active
}
