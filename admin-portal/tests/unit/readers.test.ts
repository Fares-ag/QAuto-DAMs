// How the portal reads Firestore values. Covers the tolerant helpers and the
// places where the portal is deliberately more forgiving than the Flutter
// models (those throw on a wrong-typed field and lose the whole page of
// results; the portal must not). Behaviour both sides share is pinned by
// contracts.test.ts instead.
import { describe, expect, it } from 'vitest'

import { historySubtitle, historyTitle, parseHistoryEntry } from '@/data/schema/activity'
import {
  isAssigned,
  isCheckedOut,
  isOverdue,
  isTagged,
  parseItem,
} from '@/data/schema/item'
import {
  boolFromUnknown,
  firstString,
  intFromUnknown,
  numberFromUnknown,
  parseTimestamp,
  stringFromUnknown,
  stringListFromUnknown,
} from '@/data/schema/lenient'
import {
  parseAppUser,
  parseCategory,
  parseDepartment,
  parseStaffMember,
} from '@/data/schema/lookups'

describe('stringFromUnknown', () => {
  it('returns null for nothing and for an empty string', () => {
    expect(stringFromUnknown(null)).toBeNull()
    expect(stringFromUnknown(undefined)).toBeNull()
    expect(stringFromUnknown('')).toBeNull()
  })

  it('reads a map through name, id, displayName, email, in that order', () => {
    expect(stringFromUnknown({ id: 'x', name: 'Named' })).toBe('Named')
    expect(stringFromUnknown({ id: 'x', email: 'e@x.test' })).toBe('x')
    expect(stringFromUnknown({ displayName: 'D' })).toBe('D')
    expect(stringFromUnknown({ email: 'e@x.test' })).toBe('e@x.test')
    expect(stringFromUnknown({ other: 1 })).toBeNull()
  })

  it('stops at the first key present, even when its value is empty', () => {
    expect(stringFromUnknown({ name: null, id: 'x' })).toBeNull()
  })

  it('turns numbers and booleans into text', () => {
    expect(stringFromUnknown(42)).toBe('42')
    expect(stringFromUnknown(false)).toBe('false')
  })

  it('ignores values with no sensible text form', () => {
    expect(stringFromUnknown(['a', 'b'])).toBeNull()
    expect(stringFromUnknown(new Date(0))).toBeNull()
  })
})

describe('firstString', () => {
  it('skips empty candidates', () => {
    expect(firstString('', null, 'third')).toBe('third')
    expect(firstString(undefined, {})).toBeNull()
  })
})

describe('parseTimestamp', () => {
  it('reads a Firestore Timestamp, a Date, ISO text and epoch milliseconds', () => {
    const date = new Date('2024-03-05T09:30:00.000Z')
    expect(parseTimestamp({ toDate: () => date })).toEqual(date)
    expect(parseTimestamp(date)).toEqual(date)
    expect(parseTimestamp('2024-03-05T09:30:00.000Z')).toEqual(date)
    expect(parseTimestamp(date.getTime())).toEqual(date)
  })

  it('reads date-only text as local midnight, like Dart', () => {
    const parsed = parseTimestamp('2024-03-01')
    expect(parsed).not.toBeNull()
    expect(parsed?.getFullYear()).toBe(2024)
    expect(parsed?.getMonth()).toBe(2)
    expect(parsed?.getDate()).toBe(1)
    expect(parsed?.getHours()).toBe(0)
  })

  it('returns null for anything unreadable', () => {
    expect(parseTimestamp(null)).toBeNull()
    expect(parseTimestamp('')).toBeNull()
    expect(parseTimestamp('soon')).toBeNull()
    expect(parseTimestamp(Number.NaN)).toBeNull()
    expect(parseTimestamp({ seconds: 1 })).toBeNull()
    expect(parseTimestamp(new Date('nope'))).toBeNull()
  })
})

describe('stringListFromUnknown', () => {
  it('reads a list, a map of flags, or a single string', () => {
    expect(stringListFromUnknown(['a', '', 'b'])).toEqual(['a', 'b'])
    expect(stringListFromUnknown({ a: true, b: false, c: 'yes' })).toEqual(['a', 'c'])
    expect(stringListFromUnknown('solo')).toEqual(['solo'])
    expect(stringListFromUnknown('')).toEqual([])
    expect(stringListFromUnknown(null)).toEqual([])
    expect(stringListFromUnknown(7)).toEqual([])
  })
})

describe('numbers and booleans', () => {
  it('accepts numeric text with thousands separators', () => {
    expect(numberFromUnknown('1,250.50')).toBe(1250.5)
    expect(numberFromUnknown(' 42 ')).toBe(42)
  })

  it('rejects non-numbers', () => {
    expect(numberFromUnknown('abc')).toBeNull()
    expect(numberFromUnknown('')).toBeNull()
    expect(numberFromUnknown(Number.POSITIVE_INFINITY)).toBeNull()
    expect(numberFromUnknown(true)).toBeNull()
  })

  it('truncates toward zero like num.toInt()', () => {
    expect(intFromUnknown(7.9)).toBe(7)
    expect(intFromUnknown(-7.9)).toBe(-7)
  })

  it('only takes real booleans', () => {
    expect(boolFromUnknown(true)).toBe(true)
    expect(boolFromUnknown('true')).toBeNull()
    expect(boolFromUnknown(1)).toBeNull()
  })
})

describe('parseItem: more forgiving than the Flutter model', () => {
  it('always uses the document id, not the id stored in the document', () => {
    expect(parseItem('real-id', { id: 'stale-copy' }).id).toBe('real-id')
  })

  it('survives wrong-typed fields that make the Flutter model throw', () => {
    const item = parseItem('x', {
      supplier: { name: 'ACME' },
      variants: 12,
      quantity: '3',
      isAvailable: 'yes',
      tags: 'single-tag',
      customFields: 'not a map',
      purchasePrice: '1,200',
    })
    expect(item.supplier).toBe('ACME')
    expect(item.variants).toBe('12')
    expect(item.quantity).toBe(3)
    expect(item.isAvailable).toBeNull()
    expect(item.tags).toEqual(['single-tag'])
    expect(item.customFields).toBeNull()
    expect(item.purchasePrice).toBe(1200)
  })

  it('falls back to vendor when supplier is blank', () => {
    expect(parseItem('x', { supplier: '', vendor: 'Vendor Co' }).supplier).toBe(
      'Vendor Co',
    )
  })
})

describe('check-out state on an item', () => {
  const at = new Date('2025-02-03T04:05:06.000Z')
  const due = new Date('2025-02-10T20:59:59.000Z')

  it('reads who handed it over, who holds it and when it is due', () => {
    const item = parseItem('x', {
      checkedOutBy: 'uid-1',
      checkedOutAt: at,
      checkedOutToId: 'staff-ahmed',
      checkedOutToName: 'Ahmed Khan',
      dueBackAt: due,
    })
    expect(item.checkedOutBy).toBe('uid-1')
    expect(item.checkedOutAt).toEqual(at)
    expect(item.checkedOutToId).toBe('staff-ahmed')
    expect(item.checkedOutToName).toBe('Ahmed Khan')
    expect(item.dueBackAt).toEqual(due)
    expect(isCheckedOut(item)).toBe(true)
  })

  it('is not checked out once check-in has cleared the holder', () => {
    const item = parseItem('x', { dueBackAt: due })
    expect(isCheckedOut(item)).toBe(false)
    // A stale due date on a returned item does not make it overdue.
    expect(isOverdue(item, new Date('2026-01-01T00:00:00.000Z'))).toBe(false)
  })

  it('is overdue only after the due date, and only with one set', () => {
    const held = parseItem('x', { checkedOutBy: 'uid-1', dueBackAt: due })
    expect(isOverdue(held, new Date('2025-02-10T00:00:00.000Z'))).toBe(false)
    expect(isOverdue(held, new Date('2025-02-11T00:00:00.000Z'))).toBe(true)

    const openEnded = parseItem('x', { checkedOutBy: 'uid-1' })
    expect(isOverdue(openEnded, new Date('2030-01-01T00:00:00.000Z'))).toBe(false)
  })
})

describe('derived item facts', () => {
  it('assigned means a non-blank assignee', () => {
    expect(isAssigned(parseItem('x', { assignedTo: 'staff-1' }))).toBe(true)
    expect(isAssigned(parseItem('x', { assignedTo: '   ' }))).toBe(false)
    expect(isAssigned(parseItem('x', {}))).toBe(false)
  })

  it('tagged means a QR image or the manual flag', () => {
    expect(isTagged(parseItem('x', { qrCodeUrl: 'https://example.test/qr.png' }))).toBe(
      true,
    )
    expect(isTagged(parseItem('x', { isTagged: true }))).toBe(true)
    expect(isTagged(parseItem('x', { isTagged: false }))).toBe(false)
    expect(isTagged(parseItem('x', {}))).toBe(false)
  })
})

describe('lookup readers', () => {
  it('show the document id instead of a blank name', () => {
    expect(parseDepartment('dept-1', { name: '' }).name).toBe('dept-1')
    expect(parseCategory('cat-1', { name: 42 }).name).toBe('cat-1')
  })

  it('find a staff name wherever it was stored, before falling back to the id', () => {
    const named = (data: Record<string, unknown>) =>
      parseStaffMember('staff-1', data).displayName
    expect(named({ displayName: 'Huda Saleh', name: 'Other' })).toBe('Huda Saleh')
    expect(named({ name: 'Huda Saleh' })).toBe('Huda Saleh')
    expect(named({ fullName: 'Huda Saleh' })).toBe('Huda Saleh')
    expect(named({ email: 'huda@qauto.test' })).toBe('huda@qauto.test')
    expect(named({})).toBe('staff-1')
  })

  it('read a staff department stored under the older key', () => {
    expect(parseStaffMember('s', { department: 'Fleet' }).departmentId).toBe('Fleet')
    expect(
      parseStaffMember('s', { departmentId: 'dept-fleet', department: 'Fleet' })
        .departmentId,
    ).toBe('dept-fleet')
  })

  it('expose the permissions array the security rules read', () => {
    expect(parseAppUser('u', { permissions: ['admin', '*'] }).permissions).toEqual([
      'admin',
      '*',
    ])
    expect(parseAppUser('u', {}).permissions).toEqual([])
  })
})

describe('history display', () => {
  const entry = (json: Record<string, unknown>) => parseHistoryEntry('h', json)

  it('titles known actions in plain words', () => {
    expect(historyTitle(entry({ action: 'status_update' }))).toBe('Status changed')
    expect(historyTitle(entry({ action: 'CHECK_OUT' }))).toBe('Checked out')
    expect(historyTitle(entry({ action: 'finance_edit' }))).toBe('Finance edit')
  })

  it('makes unknown actions readable', () => {
    expect(historyTitle(entry({ action: 'bulk_transfer' }))).toBe('Bulk transfer')
    expect(historyTitle(entry({ action: '  ' }))).toBe('Activity')
  })

  it('prefers notes for the subtitle', () => {
    expect(
      historySubtitle(entry({ notes: ' Returned late ', metadata: { status: 'x' } })),
    ).toBe('Returned late')
  })

  it('lists changed fields in words', () => {
    expect(
      historySubtitle(entry({ metadata: { fields: ['purchasePrice', 'asset_number'] } })),
    ).toBe('purchase Price, asset number')
    expect(historySubtitle(entry({ metadata: { updatedFields: ['coCd'] } }))).toBe(
      'co Cd',
    )
    expect(
      historySubtitle(entry({ metadata: { updates: { name: 'x', updatedAt: 1 } } })),
    ).toBe('name')
  })

  it('names the person on a check-out or return', () => {
    expect(
      historyTitle(entry({ action: 'check_out', metadata: { staffName: 'Ahmed Khan' } })),
    ).toBe('Checked out to Ahmed Khan')
    expect(
      historyTitle(
        entry({
          action: 'check_in',
          metadata: { staffName: 'Ahmed Khan', returnedByName: ' Sara Ali ' },
        }),
      ),
    ).toBe('Returned by Sara Ali')
    // Entries from before hand-over was recorded keep the plain wording.
    expect(historyTitle(entry({ action: 'check_in' }))).toBe('Checked in')
    expect(
      historyTitle(entry({ action: 'check_out', metadata: { staffName: ' ' } })),
    ).toBe('Checked out')
  })

  it('shows the due date and lateness under a check-out or return', () => {
    const due = new Date(2026, 11, 5, 23, 59, 59)
    expect(
      historySubtitle(
        entry({ action: 'check_out', notes: 'Site visit', metadata: { dueBackAt: due } }),
      ),
    ).toBe('Due back 5 Dec 2026 · Site visit')
    expect(
      historySubtitle(entry({ action: 'check_in', metadata: { wasOverdue: true } })),
    ).toBe('Returned late')
    expect(historySubtitle(entry({ action: 'check_out' }))).toBeNull()
    // The asset name in metadata is not repeated under a check-in.
    expect(
      historySubtitle(entry({ action: 'check_in', metadata: { name: 'Lift' } })),
    ).toBeNull()
  })

  it('falls back to the status, then the asset', () => {
    expect(historySubtitle(entry({ metadata: { status: 'active' } }))).toBe(
      'Status: active',
    )
    expect(historySubtitle(entry({ metadata: { name: 'Lift', assetId: 'A-1' } }))).toBe(
      'Lift · A-1',
    )
    expect(historySubtitle(entry({}))).toBeNull()
  })
})
