// Port of test/models/item_status_test.dart.
import { describe, expect, it } from 'vitest'

import {
  ALL_STATUSES,
  CREATABLE_STATUSES,
  isActiveStatus,
  isKnownStatus,
  ItemStatus,
  normalizeStatus,
  statusLabel,
} from '@/lib/item-status'

describe('item status', () => {
  it('creatable statuses are a subset of all statuses', () => {
    for (const status of CREATABLE_STATUSES) expect(ALL_STATUSES).toContain(status)
  })

  it('the approval flow statuses are selectable', () => {
    // The approval queue writes these two values.
    expect(ALL_STATUSES).toContain(ItemStatus.active)
    expect(ALL_STATUSES).toContain(ItemStatus.rejected)
  })

  it('normalize lower-cases and maps legacy "available" to active', () => {
    expect(normalizeStatus(' Active ')).toBe(ItemStatus.active)
    expect(normalizeStatus('available')).toBe(ItemStatus.active)
    expect(normalizeStatus('AVAILABLE')).toBe(ItemStatus.active)
    expect(normalizeStatus(null)).toBe('')
    expect(normalizeStatus(undefined)).toBe('')
  })

  it('label is readable and keeps unknown values', () => {
    expect(statusLabel('pending')).toBe('Pending')
    expect(statusLabel('MAINTENANCE')).toBe('Maintenance')
    expect(statusLabel('In Use')).toBe('In Use')
    expect(statusLabel(null)).toBe('Unknown')
    expect(statusLabel('  ')).toBe('Unknown')
  })

  it('only real statuses are known', () => {
    expect(isKnownStatus('active')).toBe(true)
    expect(isKnownStatus('in use')).toBe(false)
    // "available" is legacy data, not a status of its own.
    expect(isKnownStatus('available')).toBe(false)
  })

  it('isActive follows the normalised value', () => {
    expect(isActiveStatus('available')).toBe(true)
    expect(isActiveStatus('Active')).toBe(true)
    expect(isActiveStatus('pending')).toBe(false)
    expect(isActiveStatus(null)).toBe(false)
  })
})
