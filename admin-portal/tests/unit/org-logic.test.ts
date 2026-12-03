// Guards for renaming and deleting organisation records, and the Data Audit
// quality checks.
import { describe, expect, it } from 'vitest'

import {
  assetQualityFindings,
  countPeople,
  countReferences,
  looseReferenceIds,
  nameTaken,
  usageStatus,
} from '@/data/org-logic'
import { parseItem } from '@/data/schema/item'

const departments = [
  { id: 'dept-fleet', name: 'Fleet' },
  { id: 'dept-workshop', name: 'Workshop' },
]
const categories = [{ id: 'cat-vehicles', name: 'Vehicles' }]
const locations = [{ id: 'loc-main', name: 'Main yard' }]

describe('nameTaken', () => {
  it('finds a clash whatever the case or spacing', () => {
    expect(nameTaken(departments, '  fleet ', null)?.id).toBe('dept-fleet')
  })

  it('lets a record keep its own name', () => {
    expect(nameTaken(departments, 'Fleet', 'dept-fleet')).toBeNull()
  })

  it('is free for a new or blank name', () => {
    expect(nameTaken(departments, 'Paint shop', null)).toBeNull()
    expect(nameTaken(departments, '   ', null)).toBeNull()
  })
})

describe('countReferences', () => {
  const items = [
    parseItem('a', { departmentId: 'dept-fleet' }),
    parseItem('b', { departmentId: 'fleet' }),
    parseItem('c', { department: 'FLEET' }),
    parseItem('d', { departmentId: 'dept-workshop' }),
    parseItem('e', {}),
  ]

  it('counts references by id and by name', () => {
    const fleet = departments[0]!
    expect(countReferences(items, (item) => item.departmentId, departments, fleet)).toBe(
      3,
    )
  })

  it('does not count other records or empty references', () => {
    const workshop = departments[1]!
    expect(
      countReferences(items, (item) => item.departmentId, departments, workshop),
    ).toBe(1)
  })
})

describe('looseReferenceIds', () => {
  const items = [
    parseItem('a', { departmentId: 'dept-fleet' }),
    parseItem('b', { departmentId: 'fleet' }),
    parseItem('c', { department: 'FLEET' }),
    parseItem('d', { departmentId: 'Workshop' }),
    parseItem('e', { departmentId: 'Paint shop' }),
  ]

  it('finds the records that name the department instead of pointing at it', () => {
    const fleet = departments[0]!
    expect(
      looseReferenceIds(items, (item) => item.departmentId, departments, fleet),
    ).toEqual(['b', 'c'])
  })

  it('leaves alone references by id, to other records, and to nothing', () => {
    const workshop = departments[1]!
    expect(
      looseReferenceIds(items, (item) => item.departmentId, departments, workshop),
    ).toEqual(['d'])
  })
})

describe('countPeople', () => {
  const fleet = departments[0]!
  const users = [
    { id: 'u1', departmentId: 'dept-fleet' },
    { id: 'u2', departmentId: 'dept-workshop' },
  ]
  const staff = [
    // The same person as u1: a staff record that also has a sign-in account.
    { id: 'u1', departmentId: 'Fleet' },
    { id: 's2', departmentId: 'dept-fleet' },
    { id: 's3', departmentId: null },
  ]

  it('counts a person with both an account and a staff record once', () => {
    expect(
      countPeople([users, staff], (person) => person.departmentId, departments, fleet),
    ).toBe(2)
  })
})

describe('usageStatus', () => {
  const ready = { status: 'ready' as const }

  it('is ready only when everything has loaded', () => {
    expect(usageStatus(ready, ready)).toBe('ready')
    expect(usageStatus(ready, { status: 'loading' })).toBe('loading')
    expect(usageStatus(ready, { status: 'idle' })).toBe('loading')
  })

  it('reports an error over a load still in progress', () => {
    expect(usageStatus({ status: 'loading' }, { status: 'error' }, ready)).toBe('error')
  })
})

describe('assetQualityFindings', () => {
  const find = (items: ReturnType<typeof parseItem>[]) =>
    assetQualityFindings({ items, departments, categories, locations })
  const ids = (items: ReturnType<typeof parseItem>[]) =>
    find(items).map((finding) => finding.id)

  const clean = parseItem('ok', {
    assetId: 'A-1',
    name: 'Clean asset',
    departmentId: 'dept-fleet',
    categoryId: 'cat-vehicles',
    locationId: 'loc-main',
    status: 'active',
  })

  it('finds nothing in tidy data', () => {
    expect(find([clean])).toEqual([])
  })

  it('accepts legacy "available" as a real status', () => {
    expect(ids([{ ...clean, status: 'available' }])).toEqual([])
  })

  it('flags asset IDs used more than once, ignoring case', () => {
    const twin = { ...clean, id: 'ok2', assetId: 'a-1' }
    const findings = find([clean, twin])
    expect(findings.map((finding) => finding.id)).toEqual(['duplicate-asset-id'])
    // One ID shared by two assets is one problem, named once (AUDIT-04).
    expect(findings[0]?.count).toBe(1)
    expect(findings[0]?.examples).toEqual([clean.assetId])
  })

  it('flags missing names and asset IDs', () => {
    expect(ids([parseItem('doc-1', { ...raw(), name: undefined })])).toContain(
      'missing-name',
    )
    expect(ids([parseItem('doc-1', { ...raw(), assetId: undefined })])).toContain(
      'missing-asset-id',
    )
  })

  it('flags statuses that are not statuses, including a missing one', () => {
    expect(ids([{ ...clean, status: 'In Use' }])).toEqual(['unrecognised-status'])
    expect(ids([{ ...clean, status: null }])).toEqual(['unrecognised-status'])
  })

  it('tells a reference by name from one that points nowhere', () => {
    expect(ids([{ ...clean, departmentId: 'fleet' }])).toEqual(['department-by-name'])
    expect(ids([{ ...clean, departmentId: 'Marketing' }])).toEqual(['unknown-department'])
    expect(ids([{ ...clean, departmentId: '' }])).toEqual(['missing-department'])
    expect(ids([{ ...clean, categoryId: 'vehicles' }])).toEqual(['category-by-name'])
    expect(ids([{ ...clean, categoryId: 'boats' }])).toEqual(['unknown-category'])
    expect(ids([{ ...clean, locationId: 'Old depot' }])).toEqual(['unknown-location'])
  })

  it('gives a few example asset IDs, not all of them', () => {
    const many = Array.from({ length: 8 }, (_, index) => ({
      ...clean,
      id: `i${index}`,
      assetId: `A-${index}`,
      status: 'In Use',
    }))
    const [finding] = find(many)
    expect(finding?.count).toBe(8)
    expect(finding?.examples).toHaveLength(5)
  })
})

function raw(): Record<string, unknown> {
  return {
    assetId: 'A-9',
    name: 'Named',
    departmentId: 'dept-fleet',
    categoryId: 'cat-vehicles',
    status: 'active',
  }
}
