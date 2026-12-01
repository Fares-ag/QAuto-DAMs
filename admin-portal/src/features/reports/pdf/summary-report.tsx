/**
 * The "Inventory Summary" report: three totals and a five-column table of
 * every item. Used for the complete-assets report and, filtered to one
 * department, the department report. Port of
 * lib/services/asset_report_service.dart.
 */
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import { paginate, type SummaryReport, type SummaryRow } from '../period'
import { color, FONT_FAMILY, shared } from './theme'

export interface SummaryReportData {
  /** "Inventory Summary", or "Inventory Summary: Fleet" for one department. */
  title: string
  companyName: string
  report: SummaryReport
}

// Rows are one line high, so the page breaks are known up front (which also
// keeps a 10,000-row register fast to lay out).
const ROWS_FIRST_PAGE = 30
const ROWS_NEXT_PAGES = 36

const COLUMNS: { title: string; flex: number; key: keyof SummaryRow }[] = [
  { title: 'Asset ID', flex: 2, key: 'assetId' },
  { title: 'Name', flex: 3.4, key: 'name' },
  { title: 'Department', flex: 2.4, key: 'department' },
  { title: 'Assigned To', flex: 2.4, key: 'assignedTo' },
  { title: 'Status', flex: 1.4, key: 'status' },
]

const s = StyleSheet.create({
  page: {
    padding: 24,
    fontFamily: FONT_FAMILY,
    fontSize: 9,
    lineHeight: 1.25,
    color: color.grey900,
  },
  title: { fontSize: 20, fontWeight: 700, lineHeight: 1.4, marginBottom: 8 },
  bullet: { fontSize: 11, marginBottom: 3 },
  heading: {
    fontSize: 16,
    fontWeight: 700,
    lineHeight: 1.4,
    marginTop: 16,
    marginBottom: 8,
  },
  head: {
    flexDirection: 'row',
    backgroundColor: color.grey300,
    borderWidth: 0.5,
    borderColor: color.grey400,
  },
  row: {
    flexDirection: 'row',
    borderLeftWidth: 0.5,
    borderRightWidth: 0.5,
    borderBottomWidth: 0.5,
    borderColor: color.grey400,
  },
  cell: {
    paddingHorizontal: 5,
    paddingVertical: 4,
    maxLines: 1,
    textOverflow: 'ellipsis',
  },
  footer: {
    flexDirection: 'row',
    paddingTop: 8,
    fontSize: 8,
    color: color.grey500,
  },
})

export function SummaryReportDocument({ data }: { data: SummaryReportData }) {
  const { report } = data
  const pages = paginate(report.rows, ROWS_FIRST_PAGE, ROWS_NEXT_PAGES)
  if (pages.length === 0) pages.push([])

  return (
    <Document title={data.title} author={data.companyName} creator={data.companyName}>
      {pages.map((rows, page) => (
        <Page key={page} size="A4" style={s.page}>
          {page === 0 ? (
            <View>
              <Text style={s.title}>{data.title}</Text>
              <Text style={s.bullet}>• Total items: {report.total}</Text>
              <Text style={s.bullet}>• Active: {report.active}</Text>
              <Text style={s.bullet}>• Assigned: {report.assigned}</Text>
              <Text style={s.heading}>Items</Text>
            </View>
          ) : null}

          <View style={s.head}>
            {COLUMNS.map((column) => (
              <Text key={column.key} style={[s.cell, shared.bold, { flex: column.flex }]}>
                {column.title}
              </Text>
            ))}
          </View>
          {rows.map((row, index) => (
            <View key={index} style={s.row}>
              {COLUMNS.map((column) => (
                <Text key={column.key} style={[s.cell, { flex: column.flex }]}>
                  {row[column.key]}
                </Text>
              ))}
            </View>
          ))}

          <View style={shared.spacer} />
          <View style={s.footer}>
            <Text>{data.companyName}</Text>
            <View style={shared.spacer} />
            <Text>
              Page {page + 1} of {pages.length}
            </Text>
          </View>
        </Page>
      ))}
    </Document>
  )
}
