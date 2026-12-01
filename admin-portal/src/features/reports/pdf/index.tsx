/**
 * Builds the PDF reports. This module pulls in @react-pdf/renderer (large),
 * so the Reports page loads it with a dynamic import only when a PDF is
 * actually requested.
 */
import { pdf } from '@react-pdf/renderer'

import type { InventoryItem } from '@/data/schema/item'

import {
  computeStats,
  itemsAsOfQuarterEnd,
  registerRows,
  summaryReport,
  type Quarter,
  type ReportLookups,
} from '../period'
import { QuarterlyReport, type QuarterlyReportData } from './quarterly-report'
import { SummaryReportDocument, type SummaryReportData } from './summary-report'
import { registerReportFonts } from './theme'

const GENERATED_DATE = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
})

export interface QuarterlyReportInput {
  /** Every item; the report keeps those acquired by the end of the quarter. */
  items: readonly InventoryItem[]
  lookups: ReportLookups
  quarter: Quarter
  year: number
  companyName: string
  /** Defaults to now. */
  generatedAt?: Date
}

/** The figures and rows of a quarterly report, ready to lay out. */
export function quarterlyReportData(input: QuarterlyReportInput): QuarterlyReportData {
  const items = itemsAsOfQuarterEnd(input.items, input.quarter, input.year)
  return {
    companyName: input.companyName,
    quarter: input.quarter,
    year: input.year,
    generatedDate: GENERATED_DATE.format(input.generatedAt ?? new Date()),
    stats: computeStats(items, input.lookups),
    register: registerRows(items, input.lookups),
  }
}

export async function buildQuarterlyPdf(
  input: QuarterlyReportInput,
  fontsBase?: string,
): Promise<Blob> {
  registerReportFonts(fontsBase)
  return pdf(<QuarterlyReport data={quarterlyReportData(input)} />).toBlob()
}

export interface SummaryReportInput {
  /** The items to list, already filtered (e.g. to one department). */
  items: readonly InventoryItem[]
  lookups: ReportLookups
  title: string
  companyName: string
}

export function summaryReportData(input: SummaryReportInput): SummaryReportData {
  return {
    title: input.title,
    companyName: input.companyName,
    report: summaryReport(input.items, input.lookups),
  }
}

export async function buildSummaryPdf(
  input: SummaryReportInput,
  fontsBase?: string,
): Promise<Blob> {
  registerReportFonts(fontsBase)
  return pdf(<SummaryReportDocument data={summaryReportData(input)} />).toBlob()
}
