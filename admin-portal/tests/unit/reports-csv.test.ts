// Port of test/services/csv_export_service_test.dart, plus the custom-export
// filter.
import { describe, expect, it } from 'vitest'

import { parseItem } from '@/data/schema/item'
import {
  buildCsv,
  CSV_HEADERS,
  escapeCsvField,
  filterItems,
  localIso,
} from '@/features/reports/csv'

describe('escapeCsvField', () => {
  it('leaves plain text untouched', () => {
    expect(escapeCsvField('Laptop')).toBe('Laptop')
    expect(escapeCsvField('')).toBe('')
  })

  it('quotes commas, quotes and line breaks', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"')
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""')
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"')
    expect(escapeCsvField('line1\rline2')).toBe('"line1\rline2"')
  })

  it('neutralises formula injection', () => {
    expect(escapeCsvField('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)")
    expect(escapeCsvField('+cmd')).toBe("'+cmd")
    expect(escapeCsvField('-cmd')).toBe("'-cmd")
    expect(escapeCsvField('@import')).toBe("'@import")
    expect(escapeCsvField('\tx')).toBe("'\tx")
    // Needs both the apostrophe and quoting.
    expect(escapeCsvField('=HYPERLINK("http://x","y")')).toBe(
      '"\'=HYPERLINK(""http://x"",""y"")"',
    )
  })

  it('does not mangle plain numbers', () => {
    expect(escapeCsvField('-5')).toBe('-5')
    expect(escapeCsvField('+3.5')).toBe('+3.5')
    expect(escapeCsvField('-1e3')).toBe('-1e3')
  })

  it('still guards text that only starts like a number', () => {
    expect(escapeCsvField('-5+cmd')).toBe("'-5+cmd")
    expect(escapeCsvField('+1 (555) 0100')).toBe("'+1 (555) 0100")
  })
})

describe('buildCsv', () => {
  const item = parseItem('doc1', {
    assetId: 'QA-0001',
    name: 'سيارة, تويوتا',
    categoryId: 'cat1',
    departmentId: 'dep1',
    tags: ['=evil', 'fleet'],
  })

  it('has the 13 columns the Flutter export has', () => {
    expect(CSV_HEADERS).toHaveLength(13)
    expect(buildCsv([]).slice(1)).toBe(
      'Asset ID,Name,Category,Department,Status,Quantity,Description,Location,' +
        'Assigned To,Purchase Date,Warranty Expiry,Last Serviced,Tags\r\n',
    )
  })

  it('starts with a UTF-8 BOM and uses CRLF rows', () => {
    const csv = buildCsv([item])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toMatch(/^Asset ID,Name,Category,Department/)
    // header + 1 row + the empty string after the final CRLF
    expect(lines).toHaveLength(3)
  })

  it('keeps Arabic text, quotes commas and escapes tags', () => {
    const csv = buildCsv([item])
    expect(csv).toContain('"سيارة, تويوتا"')
    expect(csv).toContain("'=evil;fleet")
  })

  it('maps category and department ids to names', () => {
    const csv = buildCsv([item], {
      categories: [{ id: 'cat1', name: 'Vehicles' }],
      departments: [{ id: 'dep1', name: 'Fleet' }],
    })
    expect(csv).toContain('QA-0001,"سيارة, تويوتا",Vehicles,Fleet,')
  })

  it('falls back to the raw id when no name is known', () => {
    expect(buildCsv([item])).toContain(',cat1,dep1,')
  })

  it('shows the proper name for a reference stored as a name', () => {
    const imported = parseItem('x', {
      assetId: 'A-1',
      name: 'Hilux',
      categoryId: 'vehicles',
      departmentId: 'fleet',
    })
    const csv = buildCsv([imported], {
      categories: [{ id: 'cat1', name: 'Vehicles' }],
      departments: [{ id: 'dep1', name: 'Fleet' }],
    })
    expect(csv).toContain('A-1,Hilux,Vehicles,Fleet,')
  })

  it('writes every column in order', () => {
    const full = parseItem('x', {
      assetId: 'A-2',
      name: 'Lift',
      categoryId: 'c',
      departmentId: 'd',
      status: 'active',
      quantity: 3,
      description: 'Bay 3',
      locationId: 'loc-main',
      assignedTo: 'staff-1',
      purchaseDate: new Date(2024, 2, 5, 12, 30, 0, 0),
      tags: ['a', 'b'],
    })
    const row = buildCsv([full]).slice(1).split('\r\n')[1]
    expect(row).toBe(
      'A-2,Lift,c,d,active,3,Bay 3,loc-main,staff-1,2024-03-05T12:30:00.000,,,a;b',
    )
  })

  it('writes the location and the assignee by name, as the PDFs do', () => {
    const assigned = parseItem('x', {
      assetId: 'A-3',
      name: 'Lift',
      locationId: 'loc-main',
      assignedTo: 'staff-1',
    })
    const row = buildCsv([assigned], {
      locations: [{ id: 'loc-main', name: 'Main yard' }],
      staff: [{ id: 'staff-1', name: 'Ahmed Khan' }],
    })
      .slice(1)
      .split('\r\n')[1]
    expect(row).toContain(',Main yard,Ahmed Khan,')
  })

  it('keeps a location or assignee that matches no record as stored', () => {
    const loose = parseItem('x', {
      assetId: 'A-4',
      name: 'Hilux',
      locationId: 'Old depot',
      assignedTo: 'Ahmed',
    })
    const row = buildCsv([loose], {
      locations: [{ id: 'loc-main', name: 'Main yard' }],
      staff: [{ id: 'staff-1', name: 'Ahmed Khan' }],
    })
      .slice(1)
      .split('\r\n')[1]
    expect(row).toContain(',Old depot,Ahmed,')
  })

  it('still guards a staff name that starts like a formula', () => {
    const assigned = parseItem('x', { assetId: 'A-5', name: 'Van', assignedTo: 's1' })
    const csv = buildCsv([assigned], { staff: [{ id: 's1', name: '=cmd' }] })
    expect(csv).toContain(",'=cmd,")
  })
})

describe('localIso', () => {
  it('is local time without an offset, as Dart prints a local DateTime', () => {
    expect(localIso(new Date(2024, 0, 9, 8, 5, 3, 7))).toBe('2024-01-09T08:05:03.007')
    expect(localIso(null)).toBe('')
  })
})

describe('filterItems (custom export)', () => {
  const departments = [
    { id: 'dept-fleet', name: 'Fleet' },
    { id: 'dept-workshop', name: 'Workshop' },
  ]
  const items = [
    parseItem('a', { assetId: 'A', departmentId: 'dept-fleet', status: 'active' }),
    // The old Excel import stored the department name, lower case.
    parseItem('b', { assetId: 'B', departmentId: 'fleet', status: 'In Use' }),
    parseItem('c', { assetId: 'C', departmentId: 'dept-workshop', status: 'available' }),
    parseItem('d', { assetId: 'D', departmentId: 'dept-workshop', status: 'Pending' }),
  ]
  const ids = (departmentId: string | null, status: string | null) =>
    filterItems(items, { departmentId, status }, departments).map((item) => item.assetId)

  it('returns everything with no filter', () => {
    expect(ids(null, null)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('matches a department by id or by name', () => {
    expect(ids('dept-fleet', null)).toEqual(['A', 'B'])
  })

  it('treats legacy "available" as active, whatever the case', () => {
    expect(ids(null, 'active')).toEqual(['A', 'C'])
    expect(ids(null, 'pending')).toEqual(['D'])
  })

  it('combines both filters', () => {
    expect(ids('dept-workshop', 'active')).toEqual(['C'])
    expect(ids('dept-fleet', 'pending')).toEqual([])
  })
})
