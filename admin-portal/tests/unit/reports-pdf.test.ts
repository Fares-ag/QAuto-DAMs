// @vitest-environment node
// The PDFs really get built: fonts load, every page lays out, and a register
// far longer than one page works (the Dart suite has the same check for
// AssetReportService). Set REPORTS_PDF_OUT to a folder to keep the files and
// look at them.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseItem } from '@/data/schema/item'
import {
  buildQuarterlyPdf,
  buildSummaryPdf,
  quarterlyReportData,
} from '@/features/reports/pdf'
import { quarterlyLayout } from '@/features/reports/pdf/layout'

const FONTS = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/fonts')
const OUT = process.env.REPORTS_PDF_OUT

const lookups = {
  departments: [
    { id: 'dept-fleet', name: 'Fleet' },
    { id: 'dept-workshop', name: 'الورشة' },
  ],
  categories: [
    { id: 'cat-vehicles', name: 'Vehicles' },
    { id: 'cat-tools', name: 'Tools' },
  ],
  staff: [{ id: 'staff-ahmed', name: 'Ahmed Khan' }],
}

const STATUSES = ['active', 'pending', 'available', 'maintenance', 'retired', 'In Use']

function inventory(count: number) {
  return Array.from({ length: count }, (_, index) =>
    parseItem(`doc-${index}`, {
      assetId: `QA-${String(index).padStart(5, '0')}`,
      name: index % 7 === 0 ? `سيارة تويوتا ${index}` : `Hydraulic lift number ${index}`,
      departmentId:
        index % 3 === 0 ? 'dept-workshop' : index % 3 === 1 ? 'dept-fleet' : 'fleet',
      categoryId: index % 2 === 0 ? 'cat-vehicles' : 'cat-tools',
      status: STATUSES[index % STATUSES.length],
      assignedTo: index % 4 === 0 ? 'staff-ahmed' : undefined,
      purchasePrice: index % 5 === 0 ? undefined : 1000 + index * 37,
      purchaseDate: new Date(2024, index % 12, 1 + (index % 27)),
      assetType: index % 9 === 0 ? 'n/a' : index % 2 === 0 ? 'Vehicle' : 'Tool',
      assetNumber: index % 6 === 0 ? `${100000 + index}` : undefined,
    }),
  )
}

async function bytesOf(blob: Blob, name: string): Promise<Buffer> {
  const bytes = Buffer.from(await blob.arrayBuffer())
  if (OUT) {
    mkdirSync(OUT, { recursive: true })
    writeFileSync(join(OUT, name), bytes)
  }
  return bytes
}

describe('quarterly report PDF', () => {
  it('builds every section, with Arabic text', async () => {
    const blob = await buildQuarterlyPdf(
      {
        items: inventory(60),
        lookups,
        quarter: 4,
        year: 2026,
        companyName: 'Q-Auto Inventory',
        generatedAt: new Date(2026, 11, 2),
      },
      FONTS,
    )
    const bytes = await bytesOf(blob, 'quarterly.pdf')
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(10_000)
    // Both fonts were embedded (the Arabic one only if Arabic was drawn).
    const text = bytes.toString('latin1')
    expect(text).toContain('NotoSans')
    expect(text).toContain('NotoSansArabic')
    // Exactly the planned pages: nothing overflowed onto an extra one.
    expect((text.match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(8)
  }, 60_000)

  const dataFor = (count: number) =>
    quarterlyReportData({
      items: inventory(count),
      lookups,
      quarter: 4,
      year: 2026,
      companyName: 'Q-Auto Inventory',
      generatedAt: new Date(2026, 11, 2),
    })

  it('lays out the pages the Flutter report has', () => {
    const data = dataFor(60)
    expect(data.generatedDate).toBe('December 2, 2026')
    expect(data.stats.total).toBe(60)
    expect(data.register).toHaveLength(60)

    // Cover, summary, one department page, category page, register, closing.
    const layout = quarterlyLayout(data.stats, data.register)
    expect(layout.registerPages.map((rows) => rows.length)).toEqual([20, 25, 15])
    expect(layout).toMatchObject({
      summaryPage: 2,
      firstDepartmentPage: 3,
      categoryPage: 4,
      firstRegisterPage: 5,
      totalPages: 8,
    })
  })

  it('gives the closing box its own page when the last register page is full', () => {
    const data = dataFor(45)
    const layout = quarterlyLayout(data.stats, data.register)
    expect(layout.registerPages.map((rows) => rows.length)).toEqual([20, 25, 0])
    expect(layout.totalPages).toBe(8)
  })

  it('has no register pages when there are no assets', () => {
    const data = dataFor(0)
    const layout = quarterlyLayout(data.stats, data.register)
    expect(layout.registerPages).toEqual([])
    expect(layout.hasCategoryPage).toBe(false)
    // Cover, summary, an empty department page, closing.
    expect(layout.totalPages).toBe(4)
  })

  it('continues a long department list at 16 then 22 rows a page', () => {
    const stats = dataFor(1).stats
    stats.departmentBreakdown = new Map(
      Array.from({ length: 40 }, (_, index) => [`Department ${index}`, 40 - index]),
    )
    const layout = quarterlyLayout(stats, [])
    expect(layout.departmentPages.map((rows) => rows.length)).toEqual([16, 22, 2])
    expect(layout.departmentPages[0]?.[0]).toEqual(['Department 0', 40])
    expect(layout.categoryPage).toBe(6)
  })

  it('reports only what was owned by the end of the quarter', () => {
    const data = quarterlyReportData({
      items: inventory(60),
      lookups,
      quarter: 1,
      year: 2024,
      companyName: 'Q-Auto Inventory',
    })
    // Purchases dated January to March 2024.
    expect(data.stats.total).toBe(15)
  })
})

describe('inventory summary PDF', () => {
  it('renders a register far longer than one page', async () => {
    const blob = await buildSummaryPdf(
      {
        items: inventory(1200),
        lookups,
        title: 'Inventory Summary',
        companyName: 'Q-Auto Inventory',
      },
      FONTS,
    )
    const bytes = await bytesOf(blob, 'summary.pdf')
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(10_000)
    // 30 rows on the first page, 36 on each of the rest.
    const pages = (bytes.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length
    expect(pages).toBe(1 + Math.ceil((1200 - 30) / 36))
  }, 120_000)

  it('builds with no rows at all', async () => {
    const blob = await buildSummaryPdf(
      { items: [], lookups, title: 'Inventory Summary', companyName: 'Q-Auto Inventory' },
      FONTS,
    )
    expect(blob.size).toBeGreaterThan(500)
  }, 60_000)
})
