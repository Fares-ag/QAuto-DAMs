// @vitest-environment node
// The next-asset-ID suggestion (port of lib/utils/asset_id_suggestion.dart)
// and the conversion between the asset form and Firestore data.
import { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'

import { parseItem } from '@/data/schema/item'
import {
  ASSET_FIELDS,
  assetChanges,
  assetCreateData,
  assetFormIssue,
  assetFormProblem,
  initialAssetValues,
} from '@/features/assets/fields'
import { suggestNextAssetId, tryParseAssetId } from '@/lib/asset-id'
import { localDay, localIso } from '@/lib/format'

const at = new Date(2026, 5, 1)

describe('tryParseAssetId', () => {
  it('reads prefix, separator and number', () => {
    expect(tryParseAssetId('QA-2025-0041')).toEqual({
      prefix: 'QA-2025',
      numericValue: 41,
      digitWidth: 4,
      separator: '-',
    })
    expect(tryParseAssetId('ASSET_7')).toMatchObject({ prefix: 'ASSET', separator: '_' })
    // With no separator the prefix is greedy, as in the Dart: only the last
    // digit is read as the number.
    expect(tryParseAssetId('VEH007')).toMatchObject({
      prefix: 'VEH00',
      numericValue: 7,
      digitWidth: 1,
      separator: '',
    })
  })

  it('gives up on IDs with no number at the end', () => {
    expect(tryParseAssetId('LAPTOP')).toBeNull()
    expect(tryParseAssetId('123456')).toBeNull()
    expect(tryParseAssetId('  ')).toBeNull()
  })
})

describe('suggestNextAssetId', () => {
  it('continues the sequence, keeping the zero-padding', () => {
    const suggestion = suggestNextAssetId({
      assetIds: ['QA-0007', 'QA-0012', 'OTHER-3'],
      counterPrefix: 'QA',
      counterCurrentValue: 0,
      referenceDate: at,
    })
    expect(suggestion.id).toBe('QA-0013')
    expect(suggestion.matchedAssets).toBe(2)
  })

  it('never goes below the saved counter', () => {
    expect(
      suggestNextAssetId({
        assetIds: ['QA-0005'],
        counterPrefix: 'QA',
        counterCurrentValue: 40,
        referenceDate: at,
      }).id,
    ).toBe('QA-0041')
  })

  it('starts at 1 with the default prefix when there is nothing to go on', () => {
    expect(
      suggestNextAssetId({
        assetIds: [],
        counterPrefix: '',
        counterCurrentValue: 0,
        referenceDate: at,
      }).id,
    ).toBe('ASSET-1')
  })

  it('keeps an underscore when that is what the IDs use', () => {
    expect(
      suggestNextAssetId({
        assetIds: ['IT_01', 'IT_02'],
        counterPrefix: 'IT',
        counterCurrentValue: 0,
        referenceDate: at,
      }).id,
    ).toBe('IT_03')
  })

  it('borrows the prefix most assets use when the counter prefix matches none', () => {
    const suggestion = suggestNextAssetId({
      assetIds: ['VEH-001', 'VEH-002', 'PC-9'],
      counterPrefix: 'ASSET',
      counterCurrentValue: 0,
      referenceDate: at,
    })
    expect(suggestion.id).toBe('VEH-003')
    expect(suggestion.patternNote).toMatch(/existing assets/)
  })

  it('rolls a past year prefix over to the current year', () => {
    const suggestion = suggestNextAssetId({
      assetIds: ['2025-0001', '2025-0002'],
      counterPrefix: '2025',
      counterCurrentValue: 0,
      referenceDate: at,
    })
    expect(suggestion.id).toBe('2026-0001')
  })

  it('continues the current year once it has assets', () => {
    expect(
      suggestNextAssetId({
        assetIds: ['2025-0009', '2026-0001'],
        counterPrefix: '2025',
        counterCurrentValue: 0,
        referenceDate: at,
      }).id,
    ).toBe('2026-0002')
  })
})

const valuesFor = (overrides: Record<string, string | boolean>) => ({
  ...initialAssetValues(null),
  assetId: 'A-1',
  name: 'Lift',
  categoryId: 'cat-1',
  departmentId: 'dept-1',
  ...overrides,
})

describe('asset form', () => {
  it('has one field per key and per stored path', () => {
    const keys = ASSET_FIELDS.map((field) => field.key)
    const stored = ASSET_FIELDS.map((field) => field.stored)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(stored).size).toBe(stored.length)
  })

  it('starts a new asset as pending', () => {
    expect(initialAssetValues(null).status).toBe('pending')
  })

  it('requires the basics and rejects bad numbers', () => {
    expect(assetFormProblem(valuesFor({ name: ' ' }))).toBe('Name is required.')
    expect(assetFormProblem(valuesFor({ quantity: 'lots' }))).toBe(
      'Quantity must be a number.',
    )
    expect(assetFormProblem(valuesFor({ purchasePrice: '-5' }))).toMatch(
      /cannot be negative/,
    )
    expect(assetFormProblem(valuesFor({}))).toBeNull()
  })

  it('names the field at fault, so the form can point at it', () => {
    expect(assetFormIssue(valuesFor({ name: ' ' }))).toEqual({
      key: 'name',
      message: 'Name is required.',
    })
    expect(assetFormIssue(valuesFor({ purchasePrice: 'lots' }))?.key).toBe(
      'purchasePrice',
    )
    expect(assetFormIssue(valuesFor({}))).toBeNull()
  })

  it('reads a day from a date input as that day here', () => {
    const day = localDay('2031-03-09')
    expect(day?.getFullYear()).toBe(2031)
    expect(day?.getMonth()).toBe(2)
    expect(day?.getDate()).toBe(9)
    expect(day?.getHours()).toBe(0)
    expect(localDay('')).toBeNull()
    expect(localDay('09/03/2031')).toBeNull()
  })

  it('writes a local time with no zone, as the Flutter apps do', () => {
    expect(localIso(new Date(2031, 2, 9))).toBe('2031-03-09T00:00:00.000')
    expect(localIso(new Date(2026, 11, 31, 23, 5, 7, 42))).toBe('2026-12-31T23:05:07.042')
    // Read back, it is the same moment.
    const moment = new Date(2031, 2, 9, 14, 30)
    expect(new Date(localIso(moment)).getTime()).toBe(moment.getTime())
  })
})

describe('assetCreateData', () => {
  it('uses the stored keys the Flutter apps use and leaves empty fields out', () => {
    const data = assetCreateData(
      valuesFor({
        apcAccount: '160100',
        licensePlate: '123',
        plant: 'Q1',
        vehicleId: 'VIN',
        supplier: 'ACME',
        quantity: '3',
        purchasePrice: '1,250.5',
        currentValue: '900',
        condition: 'Good',
      }),
    )
    expect(data).toMatchObject({
      assetId: 'A-1',
      name: 'Lift',
      status: 'pending',
      apcAcct: '160100',
      licPlate: '123',
      plnt: 'Q1',
      vehicleIdNumber: 'VIN',
      supplier: 'ACME',
      vendor: 'ACME',
      quantity: 3,
      purchasePrice: 1250.5,
      customFields: { currentValue: 900, condition: 'Good' },
    })
    expect('description' in data).toBe(false)
    expect('apcAccount' in data).toBe(false)
  })

  it('stores dates as Timestamps, and customFields dates as ISO text', () => {
    const data = assetCreateData(
      valuesFor({ purchaseDate: '2024-03-05', nextMaintenance: '2026-01-15' }),
    )
    expect(data.purchaseDate).toBeInstanceOf(Timestamp)
    expect((data.purchaseDate as Timestamp).toDate()).toEqual(new Date(2024, 2, 5))
    const custom = data.customFields as Record<string, unknown>
    expect(custom.nextMaintenance).toBe(new Date(2026, 0, 15).toISOString())
  })
})

describe('assetChanges', () => {
  const item = parseItem('doc', {
    assetId: 'A-1',
    name: 'Lift',
    categoryId: 'cat-1',
    departmentId: 'dept-1',
    status: 'active',
    description: 'Old text',
    purchasePrice: 100,
    supplier: 'ACME',
    customFields: { condition: 'Good' },
  })
  const edit = (overrides: Record<string, string | boolean>) =>
    assetChanges(item, { ...initialAssetValues(item), ...overrides })

  it('finds nothing when nothing was edited', () => {
    expect(edit({})).toEqual({ updates: {}, changed: [], finance: false })
  })

  it('writes only what changed', () => {
    const changes = edit({ name: 'Two-post lift' })
    expect(changes.updates).toEqual({ name: 'Two-post lift' })
    expect(changes.changed).toEqual(['name'])
    expect(changes.finance).toBe(false)
  })

  it('deletes a cleared field instead of leaving the old value', () => {
    const changes = edit({ description: '' })
    expect(changes.changed).toEqual(['description'])
    expect(changes.updates.description).toMatchObject({ _methodName: 'deleteField' })
  })

  it('clears the old spelling of a field along with it', () => {
    // The reader falls back to assignedStaff and location; deleting only the
    // current key would leave the old value showing.
    const legacy = parseItem('doc', {
      assetId: 'A-2',
      name: 'Forklift',
      categoryId: 'cat-1',
      departmentId: 'dept-1',
      status: 'active',
      assignedStaff: 'Ahmed',
      location: 'Main yard',
    })
    const changes = assetChanges(legacy, {
      ...initialAssetValues(legacy),
      assignedTo: '',
      locationId: '',
    })
    expect(changes.changed).toEqual(['assignedTo', 'locationId'])
    for (const key of ['assignedTo', 'assignedStaff', 'locationId', 'location']) {
      expect(changes.updates[key]).toMatchObject({ _methodName: 'deleteField' })
    }
  })

  it('does not touch the old spelling when a field is only changed', () => {
    expect(Object.keys(edit({ assignedTo: 'staff-sara' }).updates)).toEqual([
      'assignedTo',
    ])
  })

  it('flags a change to a finance field', () => {
    expect(edit({ purchasePrice: '250' }).finance).toBe(true)
    expect(edit({ purchasePrice: '100' }).finance).toBe(false)
  })

  it('keeps supplier and vendor in step', () => {
    expect(edit({ supplier: 'Beta' }).updates).toEqual({
      supplier: 'Beta',
      vendor: 'Beta',
    })
  })

  it('addresses customFields by path, so other custom fields survive', () => {
    expect(edit({ condition: 'Fair' }).updates).toEqual({
      'customFields.condition': 'Fair',
    })
  })
})
