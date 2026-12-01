// References on items are document ids, but legacy and imported rows hold
// names instead ("fleet", "vehicles"). Every lookup must handle both.
import { describe, expect, it } from 'vitest'

import { isLooseRef, refLabel, refMatches, resolveRef } from '@/data/resolve'
import { safeRedirectTarget } from '@/lib/safe-redirect'

const departments = [
  { id: 'dept-1', name: 'Fleet' },
  { id: 'dept-2', name: 'Workshop' },
  { id: 'dept-3', name: 'fleet' },
]

describe('resolveRef', () => {
  it('matches a document id', () => {
    expect(resolveRef(departments, 'dept-2')).toEqual({ id: 'dept-2', name: 'Workshop' })
  })

  it('falls back to a case-insensitive name match', () => {
    expect(resolveRef(departments, 'WORKSHOP')?.id).toBe('dept-2')
    expect(resolveRef(departments, '  workshop ')?.id).toBe('dept-2')
  })

  it('picks the first entry when two share a name', () => {
    expect(resolveRef(departments, 'fleet')?.id).toBe('dept-1')
  })

  it('prefers an id match over a name match', () => {
    const tricky = [
      { id: 'a', name: 'b' },
      { id: 'b', name: 'Other' },
    ]
    expect(resolveRef(tricky, 'b')?.id).toBe('b')
  })

  it('returns null for blank or unknown references', () => {
    expect(resolveRef(departments, null)).toBeNull()
    expect(resolveRef(departments, '   ')).toBeNull()
    expect(resolveRef(departments, 'Marketing')).toBeNull()
  })
})

describe('refLabel', () => {
  it('shows the name for an id or a name reference', () => {
    expect(refLabel(departments, 'dept-2')).toBe('Workshop')
    expect(refLabel(departments, 'workshop')).toBe('Workshop')
  })

  it('shows the stored value when nothing matches, so it is not hidden', () => {
    expect(refLabel(departments, 'Deleted dept')).toBe('Deleted dept')
  })

  it('shows a dash for an empty reference', () => {
    expect(refLabel(departments, null)).toBe('—')
    expect(refLabel(departments, '', 'Unassigned')).toBe('Unassigned')
  })
})

describe('isLooseRef', () => {
  it('flags references that are not document ids', () => {
    expect(isLooseRef(departments, 'workshop')).toBe(true)
    expect(isLooseRef(departments, 'Marketing')).toBe(true)
    expect(isLooseRef(departments, 'dept-2')).toBe(false)
    expect(isLooseRef(departments, '')).toBe(false)
  })
})

describe('refMatches', () => {
  const workshop = { id: 'dept-2', name: 'Workshop' }

  it('is true for the id and for the name', () => {
    expect(refMatches(departments, 'dept-2', workshop)).toBe(true)
    expect(refMatches(departments, 'Workshop', workshop)).toBe(true)
    expect(refMatches(departments, 'dept-1', workshop)).toBe(false)
    expect(refMatches(departments, null, workshop)).toBe(false)
  })
})

describe('safeRedirectTarget', () => {
  it('keeps same-site paths', () => {
    expect(safeRedirectTarget('/assets')).toBe('/assets')
    expect(safeRedirectTarget('/assets?q=QA-1&status=pending')).toBe(
      '/assets?q=QA-1&status=pending',
    )
  })

  it('defaults to the dashboard', () => {
    expect(safeRedirectTarget(undefined)).toBe('/')
    expect(safeRedirectTarget('')).toBe('/')
  })

  it('refuses anything that could leave the site', () => {
    expect(safeRedirectTarget('https://evil.example')).toBe('/')
    expect(safeRedirectTarget('//evil.example')).toBe('/')
    expect(safeRedirectTarget('/\\evil.example')).toBe('/')
    expect(safeRedirectTarget('/ok\\..\\evil')).toBe('/')
    expect(safeRedirectTarget('javascript:alert(1)')).toBe('/')
    expect(safeRedirectTarget('assets')).toBe('/')
    expect(safeRedirectTarget('/assets\n//evil.example')).toBe('/')
  })

  it('never sends someone back to the sign-in screens', () => {
    expect(safeRedirectTarget('/login')).toBe('/')
    expect(safeRedirectTarget('/login?redirect=/assets')).toBe('/')
    expect(safeRedirectTarget('/no-access')).toBe('/')
    // A real page whose path merely starts with the same letters is fine.
    expect(safeRedirectTarget('/login-history')).toBe('/login-history')
  })
})
