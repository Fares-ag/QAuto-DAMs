// @vitest-environment node
// QR labels: the payload the Operator app's scanner reads, the vector code,
// and how a print job is split into files.
import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'

import { parseItem } from '@/data/schema/item'
import {
  LABEL_QR_MM,
  LABEL_SHEET,
  LABEL_TEXT_WIDTH_MM,
} from '@/features/labels/label-layout'
import {
  labelFileName,
  LABELS_PER_FILE,
  qrMatrix,
  qrPayload,
  qrPngFileName,
  qrSvgPath,
  splitIntoFiles,
} from '@/features/labels/qr'
import { labelCandidates, parseIdList } from '@/features/labels/selection'

describe('qrPayload', () => {
  it('is the compact JSON envelope the Flutter apps encode, keys in their order', () => {
    expect(
      qrPayload({ id: 'item-001', assetId: 'QA-2025-0001', name: 'Hydraulic lift 1' }),
    ).toBe('{"itemId":"item-001","assetId":"QA-2025-0001","name":"Hydraulic lift 1"}')
  })

  it('takes only the three fields, whatever else the asset carries', () => {
    const item = parseItem('doc-9', { assetId: 'A-9', name: 'Scanner', status: 'active' })
    expect(qrPayload(item)).toBe('{"itemId":"doc-9","assetId":"A-9","name":"Scanner"}')
  })

  it('escapes quotes, backslashes and control characters as Dart jsonEncode does', () => {
    expect(qrPayload({ id: 'a"b', assetId: 'A\\1', name: 'Line 1\nLine\t2' })).toBe(
      '{"itemId":"a\\"b","assetId":"A\\\\1","name":"Line 1\\nLine\\t2"}',
    )
    expect(qrPayload({ id: 'x', assetId: 'y', name: '\u0001' })).toBe(
      '{"itemId":"x","assetId":"y","name":"\\u0001"}',
    )
  })

  it('leaves slashes and non-ASCII text as they are', () => {
    expect(qrPayload({ id: 'x', assetId: 'A/1', name: 'رافعة هيدروليكية — é' })).toBe(
      '{"itemId":"x","assetId":"A/1","name":"رافعة هيدروليكية — é"}',
    )
  })

  it('round-trips through the scanner’s parse', () => {
    const parsed = JSON.parse(
      qrPayload({ id: 'doc-1', assetId: 'A-1', name: 'Lift' }),
    ) as {
      itemId: string
      assetId: string
    }
    expect(parsed.itemId).toBe('doc-1')
    expect(parsed.assetId).toBe('A-1')
  })
})

describe('qrMatrix', () => {
  const payload = qrPayload({
    id: 'item-001',
    assetId: 'QA-2025-0001',
    name: 'Hydraulic lift 1',
  })
  const matrix = qrMatrix(payload)

  it('is square, and its size is the one for its QR version', () => {
    const { version } = QRCode.create(payload, { errorCorrectionLevel: 'M' })
    expect(matrix).toHaveLength(17 + 4 * version)
    for (const row of matrix) expect(row).toHaveLength(matrix.length)
  })

  it('uses error correction M', () => {
    // The level is written into the symbol itself, so a different level
    // always gives a different pattern.
    const modulesAt = (level: 'L' | 'M' | 'Q') => {
      const { modules } = QRCode.create(payload, { errorCorrectionLevel: level })
      return Array.from({ length: modules.size }, (_, row) =>
        Array.from(
          { length: modules.size },
          (_, column) => modules.get(row, column) === 1,
        ),
      )
    }
    expect(matrix).toEqual(modulesAt('M'))
    expect(matrix).not.toEqual(modulesAt('L'))
    expect(matrix).not.toEqual(modulesAt('Q'))
  })

  it('has the three finder patterns in its corners', () => {
    const last = matrix.length - 1
    const finderAt = (top: number, left: number) => {
      // Outer ring dark, next ring light, 3 × 3 centre dark.
      expect(matrix[top]?.[left]).toBe(true)
      expect(matrix[top + 6]?.[left + 6]).toBe(true)
      expect(matrix[top + 1]?.[left + 1]).toBe(false)
      expect(matrix[top + 3]?.[left + 3]).toBe(true)
    }
    finderAt(0, 0)
    finderAt(0, last - 6)
    finderAt(last - 6, 0)
  })

  it('grows with the text', () => {
    const long = qrPayload({
      id: 'x'.repeat(40),
      assetId: 'y'.repeat(40),
      name: 'z'.repeat(120),
    })
    expect(qrMatrix(long).length).toBeGreaterThan(matrix.length)
  })
})

/** Redraws a path made by qrSvgPath back into a grid, to compare with the matrix. */
function rasterise(path: string, size: number): boolean[][] {
  const grid = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  )
  const run = /M(\d+) (\d+)h(\d+)v1h-(\d+)z/g
  let consumed = 0
  for (const match of path.matchAll(run)) {
    consumed += match[0].length
    const x = Number(match[1])
    const y = Number(match[2])
    const length = Number(match[3])
    expect(Number(match[4])).toBe(length)
    for (let offset = 0; offset < length; offset++) {
      const row = grid[y]
      if (row === undefined || x + offset >= size)
        throw new Error('run leaves the symbol')
      // Runs never overlap.
      expect(row[x + offset]).toBe(false)
      row[x + offset] = true
    }
  }
  // Nothing in the path besides the runs.
  expect(consumed).toBe(path.length)
  return grid
}

describe('qrSvgPath', () => {
  it('covers exactly the dark modules', () => {
    const matrix = qrMatrix(qrPayload({ id: 'doc-1', assetId: 'A-1', name: 'Lift' }))
    expect(rasterise(qrSvgPath(matrix), matrix.length)).toEqual(matrix)
  })

  it('merges a horizontal run into one rectangle', () => {
    expect(
      qrSvgPath([
        [true, true, true, false],
        [false, true, false, true],
        [false, false, false, false],
      ]),
    ).toBe('M0 0h3v1h-3z' + 'M1 1h1v1h-1z' + 'M3 1h1v1h-1z')
  })

  it('is empty for an empty symbol', () => {
    expect(qrSvgPath([])).toBe('')
    expect(qrSvgPath([[false, false]])).toBe('')
  })
})

describe('splitting a job into files', () => {
  const job = (count: number) => Array.from({ length: count }, (_, index) => index)

  it('puts 500 labels in each file', () => {
    expect(LABELS_PER_FILE).toBe(500)
    expect(splitIntoFiles(job(0))).toEqual([])
    expect(splitIntoFiles(job(1)).map((file) => file.length)).toEqual([1])
    expect(splitIntoFiles(job(500)).map((file) => file.length)).toEqual([500])
    expect(splitIntoFiles(job(501)).map((file) => file.length)).toEqual([500, 1])
    expect(splitIntoFiles(job(1200)).map((file) => file.length)).toEqual([500, 500, 200])
  })

  it('keeps the labels in order across files', () => {
    const files = splitIntoFiles(job(1001))
    expect(files[0]?.[0]).toBe(0)
    expect(files[1]?.[0]).toBe(500)
    expect(files[2]).toEqual([1000])
  })

  it('names the files like the Flutter bulk print', () => {
    expect(labelFileName(1, 1, 1764633600000)).toBe(
      'qr_labels_part_1_of_1_1764633600000.pdf',
    )
    expect(labelFileName(2, 3, 42)).toBe('qr_labels_part_2_of_3_42.pdf')
  })

  it('names a single downloaded code after its asset ID, made file-safe', () => {
    expect(qrPngFileName('QA-2025-0001')).toBe('qr_QA-2025-0001.png')
    expect(qrPngFileName('A/1 (new)')).toBe('qr_A_1__new_.png')
  })
})

describe('label measurements', () => {
  it('match the label stock the Flutter apps print on', () => {
    expect(LABEL_SHEET.pageWidthMm).toBe(33)
    expect(LABEL_SHEET.pageHeightMm).toBe(106.68)
    expect(LABEL_SHEET.labelsPerPage).toBe(3)
    expect(LABEL_SHEET.frameMm).toBe(22)
    // The code fills the frame less its 1.5 mm padding on each side.
    expect(LABEL_QR_MM).toBe(19)
    expect(LABEL_TEXT_WIDTH_MM).toBe(31)
  })

  it('leave room for three labels, each with a two-line name, on one strip', () => {
    const lineMm = (points: number) => (points * 1.2 * 25.4) / 72
    const label =
      LABEL_SHEET.frameMm +
      LABEL_SHEET.gapAfterFrameMm +
      2 * lineMm(LABEL_SHEET.nameFontPt) +
      LABEL_SHEET.gapAfterNameMm +
      lineMm(LABEL_SHEET.idFontPt)
    const used = 3 * label + 2 * LABEL_SHEET.gapBetweenLabelsMm
    expect(used).toBeLessThan(
      LABEL_SHEET.pageHeightMm - 2 * LABEL_SHEET.paddingVerticalMm,
    )
  })
})

describe('choosing the assets to label', () => {
  const departments = [
    { id: 'dept-fleet', name: 'Fleet' },
    { id: 'dept-workshop', name: 'Workshop' },
  ]
  const items = [
    parseItem('b', { assetId: 'QA-10', name: 'Pickup', departmentId: 'dept-fleet' }),
    parseItem('a', { assetId: 'QA-2', name: 'Pickup', departmentId: 'fleet' }),
    parseItem('c', { assetId: 'QA-3', name: 'Lift', departmentId: 'dept-workshop' }),
    parseItem('d', { assetId: 'NO-NAME' }),
  ]
  const all = { ids: [], departmentId: null, query: '' }
  const idsOf = (list: { id: string }[]) => list.map((item) => item.id)

  it('reads the ids parameter, dropping blanks and repeats', () => {
    expect(parseIdList(undefined)).toEqual([])
    expect(parseIdList('')).toEqual([])
    expect(parseIdList('a, b,,a ,c')).toEqual(['a', 'b', 'c'])
  })

  it('lists everything by name, then asset ID in number order', () => {
    expect(idsOf(labelCandidates(items, departments, all))).toEqual(['d', 'c', 'a', 'b'])
  })

  it('filters by department, matching an id or a stored name', () => {
    expect(
      idsOf(labelCandidates(items, departments, { ...all, departmentId: 'dept-fleet' })),
    ).toEqual(['a', 'b'])
  })

  it('searches asset ID and name', () => {
    expect(idsOf(labelCandidates(items, departments, { ...all, query: 'qa-3' }))).toEqual(
      ['c'],
    )
    expect(
      idsOf(labelCandidates(items, departments, { ...all, query: ' PICK ' })),
    ).toEqual(['a', 'b'])
  })

  it('with ids, gives exactly those assets in the order asked, ignoring other filters', () => {
    const picked = labelCandidates(items, departments, {
      ids: ['c', 'gone', 'b'],
      departmentId: 'dept-fleet',
      query: 'nothing',
    })
    expect(idsOf(picked)).toEqual(['c', 'b'])
  })
})
