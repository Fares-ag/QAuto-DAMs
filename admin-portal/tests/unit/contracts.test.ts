// @vitest-environment node
// Shared read contract with the Flutter apps.
//
// contracts/fixtures/models.json (repo root) lists raw Firestore documents
// and the fields a reader must produce from each. This file runs them through
// the portal's readers; test/contracts/contracts_test.dart runs the same file
// through the Flutter models. A change in how either side reads a document
// fails one of the two until the fixture and the other side are updated.
import { readFileSync } from 'node:fs'

import { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'

import { parseComment, parseHistoryEntry, parseIssue } from '@/data/schema/activity'
import { parseItem } from '@/data/schema/item'
import { isPlainObject, type DocData } from '@/data/schema/lenient'
import {
  parseAppUser,
  parseCategory,
  parseDepartment,
  parseLocation,
  parsePermissionSet,
  parseStaffMember,
} from '@/data/schema/lookups'
import { parseAssetCounter, parseSystemSettings } from '@/data/schema/system'

interface ContractCase {
  model: string
  name: string
  id: string
  raw: DocData
  expected: Record<string, unknown>
}

const fixture = JSON.parse(
  readFileSync(
    new URL('../../../contracts/fixtures/models.json', import.meta.url),
    'utf8',
  ),
) as { cases: ContractCase[] }

const readers: Record<string, (id: string, raw: DocData) => object> = {
  InventoryItem: parseItem,
  Category: parseCategory,
  Department: parseDepartment,
  Location: parseLocation,
  PermissionSet: parsePermissionSet,
  StaffMember: parseStaffMember,
  AppUser: parseAppUser,
  HistoryEntry: parseHistoryEntry,
  Issue: parseIssue,
  Comment: parseComment,
  SystemSettings: parseSystemSettings,
  AssetCounter: parseAssetCounter,
}

/** Turns `{"$timestamp": "<ISO>"}` markers into Firestore Timestamps. */
function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive)
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
    if (keys.length === 1 && typeof value.$timestamp === 'string') {
      return Timestamp.fromDate(new Date(value.$timestamp))
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, revive(entry)]),
    )
  }
  return value
}

/** The comparison form: dates as ISO-8601 UTC, empty strings as null. */
function canonical(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(canonical)
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, canonical(entry)]),
    )
  }
  return value
}

describe('shared read contract (contracts/fixtures/models.json)', () => {
  it('has cases', () => {
    expect(fixture.cases.length).toBeGreaterThan(0)
  })

  it.each(fixture.cases.map((c) => [`${c.model}: ${c.name}`, c] as const))(
    '%s',
    (_, c) => {
      const read = readers[c.model]
      if (read === undefined)
        throw new Error(`Unknown model "${c.model}" in contract fixture`)

      const actual = read(c.id, revive(c.raw) as DocData) as Record<string, unknown>

      for (const [field, expected] of Object.entries(c.expected)) {
        expect(field in actual, `"${field}" is not a field of ${c.model}`).toBe(true)
        expect(canonical(actual[field]), `field "${field}"`).toEqual(canonical(expected))
      }
    },
  )
})
