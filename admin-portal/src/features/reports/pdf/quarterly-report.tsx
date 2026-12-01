/**
 * The Quarterly Asset Report: cover, executive summary, department and
 * category distribution, the detailed asset register, and a closing page.
 * Port of lib/services/quarterly_report_service.dart: same pages, figures,
 * columns and rows per page.
 */
import {
  Defs,
  Document,
  LinearGradient,
  Page,
  Rect,
  Stop,
  StyleSheet,
  Svg,
  Text,
  View,
} from '@react-pdf/renderer'

import {
  formatQar,
  mergeSmallCategories,
  quarterDateRange,
  sortedEntries,
  truncate,
  type Breakdown,
  type Quarter,
  type RegisterRow,
  type ReportStats,
} from '../period'
import {
  DEPARTMENTS_FIRST_PAGE,
  DEPARTMENTS_NEXT_PAGES,
  quarterlyLayout,
  type QuarterlyLayout,
} from './layout'
import { CHART_PALETTE, color, shared, statusColor, tint } from './theme'

export interface QuarterlyReportData {
  companyName: string
  quarter: Quarter
  year: number
  /** "December 2, 2026" */
  generatedDate: string
  stats: ReportStats
  register: RegisterRow[]
}

/** A4 width minus the 40pt margins. */
const CONTENT_WIDTH = 515.28

const s = StyleSheet.create({
  // Cover and closing pages
  cover: {
    paddingHorizontal: 60,
    paddingVertical: 50,
    height: '100%',
    flexDirection: 'column',
  },
  circle: { position: 'absolute' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 6,
    backgroundColor: color.brandAccent,
  },
  logoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 2,
    borderColor: color.brandAccent,
    marginTop: 40,
  },
  logoMark: {
    width: 32,
    height: 32,
    backgroundColor: color.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  quarterBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: color.brandAccent,
    borderRadius: 24,
    fontSize: 16,
    fontWeight: 700,
    letterSpacing: 1,
  },
  coverTitle: { fontSize: 52, fontWeight: 700, lineHeight: 1.1, marginTop: 20 },
  coverRule: {
    width: 80,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.brandAccent,
    marginTop: 16,
    marginBottom: 20,
  },
  coverInfo: {
    flexDirection: 'row',
    padding: 20,
    backgroundColor: color.brandPrimaryLight,
    borderWidth: 1,
    borderColor: color.coverRule,
    marginBottom: 16,
  },
  coverInfoLabel: {
    fontSize: 9,
    color: color.grey500,
    letterSpacing: 1.5,
    fontWeight: 700,
    marginBottom: 4,
  },
  coverInfoValue: { fontSize: 13, fontWeight: 700 },

  // Content pages
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  headerTitle: {
    flexGrow: 1,
    fontSize: 22,
    fontWeight: 700,
    lineHeight: 1.4,
    color: color.primary,
  },
  headerBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: color.accent,
    borderRadius: 14,
    fontSize: 9,
    fontWeight: 700,
    color: color.white,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: color.grey200,
    fontSize: 8,
    color: color.grey500,
  },
  confidential: {
    fontSize: 7,
    color: color.grey400,
    letterSpacing: 1.5,
    fontWeight: 700,
    marginRight: 16,
  },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  sectionBar: {
    width: 4,
    height: 18,
    borderRadius: 2,
    backgroundColor: color.accent,
    marginRight: 8,
  },
  sectionText: { fontSize: 14, fontWeight: 700, color: color.primary },

  kpiRow: { flexDirection: 'row', gap: 10 },
  kpi: {
    flexGrow: 1,
    flexBasis: 0,
    padding: 14,
    backgroundColor: color.grey50,
    borderLeftWidth: 3,
  },
  kpiLabel: {
    fontSize: 7,
    fontWeight: 700,
    color: color.grey500,
    letterSpacing: 1,
    marginBottom: 6,
  },
  kpiValue: { fontSize: 18, fontWeight: 700, lineHeight: 1.3, maxLines: 1 },

  box: { borderWidth: 1, borderColor: color.grey200 },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  tableHead: { fontSize: 9, fontWeight: 700 },
  track: { height: 10, borderRadius: 5, backgroundColor: color.grey100 },
  fill: { position: 'absolute', top: 0, left: 0, height: 10, borderRadius: 5 },

  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  barLabel: {
    width: 100,
    fontSize: 8,
    color: color.grey700,
    maxLines: 1,
    textOverflow: 'ellipsis',
  },
  barTrack: { flexGrow: 1, height: 14, borderRadius: 4, backgroundColor: color.grey100 },
  barFill: { position: 'absolute', top: 0, left: 0, height: 14, borderRadius: 4 },
  barCount: {
    width: 58,
    marginLeft: 8,
    fontSize: 8,
    fontWeight: 700,
    color: color.grey700,
    textAlign: 'right',
  },

  registerHead: { flexDirection: 'row', backgroundColor: color.primary },
  registerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 20,
    borderTopWidth: 0.5,
    borderTopColor: color.grey200,
  },
  registerHeadCell: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    fontSize: 8,
    fontWeight: 700,
    color: color.white,
    maxLines: 1,
  },
  // A long name or department may take a second line, never a third: 25
  // two-line rows still fit the page.
  registerCell: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    fontSize: 8,
    lineHeight: 1.2,
    maxLines: 2,
    textOverflow: 'ellipsis',
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    fontSize: 7,
    fontWeight: 700,
    maxLines: 1,
  },
  registerEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    marginTop: 12,
    backgroundColor: color.grey50,
    borderWidth: 1,
    borderColor: color.grey200,
  },
})

function Circle({
  size,
  fill,
  ...position
}: {
  size: number
  fill: string
  top?: number
  bottom?: number
  left?: number
  right?: number
}) {
  return (
    <View
      style={[
        s.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: fill },
        position,
      ]}
    />
  )
}

function CoverInfo({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ marginRight: 40 }}>
      <Text style={s.coverInfoLabel}>{label}</Text>
      <Text style={s.coverInfoValue}>{value}</Text>
    </View>
  )
}

function CoverPage({ data }: { data: QuarterlyReportData }) {
  return (
    <Page size="A4" style={shared.fullBleedPage} wrap={false}>
      <Circle size={400} fill={color.coverCircle} top={-120} right={-80} />
      <Circle size={300} fill={color.brandPrimaryLight} bottom={-60} left={-100} />
      <Circle size={80} fill={color.coverCircleSmall} top={300} left={60} />
      <View style={s.topBar} />

      <View style={s.cover}>
        <View style={s.logoBox}>
          <View style={s.logoMark}>
            <Text style={{ fontSize: 20, fontWeight: 700 }}>Q</Text>
          </View>
          <Text style={{ fontSize: 14, fontWeight: 700, letterSpacing: 2 }}>
            {data.companyName.toUpperCase()}
          </Text>
        </View>

        <View style={shared.spacer} />

        <Text style={s.quarterBadge}>
          Q{data.quarter} {data.year}
        </Text>
        <Text style={s.coverTitle}>{'Quarterly\nAsset Report'}</Text>
        <View style={s.coverRule} />
        <Text style={{ fontSize: 16, color: color.grey400 }}>
          Comprehensive inventory analysis and asset tracking overview
        </Text>
        <Text
          style={{
            fontSize: 14,
            color: color.brandAccentLight,
            letterSpacing: 0.5,
            marginTop: 8,
          }}
        >
          {quarterDateRange(data.quarter, data.year)}
        </Text>

        <View style={shared.spacer} />

        <View style={s.coverInfo}>
          <CoverInfo label="TOTAL ASSETS" value={String(data.stats.total)} />
          <CoverInfo label="GENERATED" value={data.generatedDate} />
          <CoverInfo label="CLASSIFICATION" value="CONFIDENTIAL" />
        </View>
      </View>
    </Page>
  )
}

function PageHeader({ title, data }: { title: string; data: QuarterlyReportData }) {
  return (
    <View>
      <View style={s.headerRow}>
        <Text style={s.headerTitle}>{title}</Text>
        <Text style={s.headerBadge}>
          Q{data.quarter} {data.year}
        </Text>
      </View>
      <Svg width={CONTENT_WIDTH} height={2}>
        <Defs>
          <LinearGradient id="rule" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={color.accent} />
            <Stop offset="1" stopColor={color.teal} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={CONTENT_WIDTH} height={2} fill="url(#rule)" />
      </Svg>
    </View>
  )
}

interface PageProps {
  data: QuarterlyReportData
  layout: QuarterlyLayout
}

function PageFooter({ data, layout, page }: PageProps & { page: number }) {
  return (
    <View style={s.footer}>
      <Text>
        {data.companyName} | Q{data.quarter} {data.year} Quarterly Report
      </Text>
      <View style={shared.spacer} />
      <Text style={s.confidential}>CONFIDENTIAL</Text>
      <Text>
        Page {page} of {layout.totalPages}
      </Text>
    </View>
  )
}

function SectionTitle({ children }: { children: string }) {
  return (
    <View style={s.sectionTitle}>
      <View style={s.sectionBar} />
      <Text style={s.sectionText}>{children}</Text>
    </View>
  )
}

function Kpi({
  label,
  value,
  tone,
  valueColor = tone,
}: {
  label: string
  value: string
  /** The accent bar on the left. */
  tone: string
  valueColor?: string
}) {
  return (
    <View style={[s.kpi, { borderLeftColor: tone }]}>
      <Text style={s.kpiLabel}>{label.toUpperCase()}</Text>
      {/* A money figure ("QAR 101.3K") is too wide for the card at full size. */}
      <Text
        style={[s.kpiValue, { color: valueColor, fontSize: value.length > 7 ? 13 : 18 }]}
      >
        {value}
      </Text>
    </View>
  )
}

function percent(count: number, total: number): number {
  return total > 0 ? (count / total) * 100 : 0
}

function StatusTable({ stats }: { stats: ReportStats }) {
  const entries = sortedEntries(stats.statusBreakdown).slice(0, 8)
  return (
    <View style={s.box}>
      <View style={[s.tableRow, { backgroundColor: color.grey100, paddingVertical: 8 }]}>
        <Text style={[s.tableHead, { flex: 3, color: color.grey700 }]}>Status</Text>
        <Text style={[s.tableHead, { flex: 2, color: color.grey700 }]}>Count</Text>
        <Text style={[s.tableHead, { flex: 5, color: color.grey700 }]}>Distribution</Text>
      </View>
      {entries.map(([status, count], index) => {
        const pct = percent(count, stats.total)
        const tone = statusColor(status)
        return (
          <View
            key={status}
            style={[
              s.tableRow,
              { backgroundColor: index % 2 === 0 ? color.white : color.grey50 },
            ]}
          >
            <View style={[shared.row, { flex: 3 }]}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: tone,
                  marginRight: 8,
                }}
              />
              <Text>{status}</Text>
            </View>
            <Text style={[shared.bold, { flex: 2 }]}>{count}</Text>
            <View style={[shared.row, { flex: 5 }]}>
              <View style={[s.track, { flexGrow: 1 }]}>
                <View style={[s.fill, { width: `${pct}%`, backgroundColor: tone }]} />
              </View>
              <Text
                style={{ fontSize: 8, color: color.grey600, marginLeft: 8, width: 34 }}
              >
                {pct.toFixed(1)}%
              </Text>
            </View>
          </View>
        )
      })}
    </View>
  )
}

function BarChart({ data, total }: { data: Breakdown; total: number }) {
  const entries = sortedEntries(data).slice(0, 10)
  const max = entries[0]?.[1] ?? 1
  return (
    <View style={[s.box, { padding: 14 }]}>
      {entries.map(([label, count], index) => {
        const ratio = max > 0 ? count / max : 0
        const pct = percent(count, total)
        const pctText = pct >= 1 ? `${pct.toFixed(0)}%` : pct > 0 ? '<1%' : '0%'
        return (
          <View key={label} style={s.barRow}>
            <Text style={s.barLabel}>{truncate(label, 16)}</Text>
            <View style={s.barTrack}>
              <View
                style={[
                  s.barFill,
                  {
                    width: `${Math.min(Math.max(ratio, 0.02), 1) * 100}%`,
                    backgroundColor: CHART_PALETTE[index % CHART_PALETTE.length],
                  },
                ]}
              />
            </View>
            <Text style={s.barCount}>
              {count} ({pctText})
            </Text>
          </View>
        )
      })}
    </View>
  )
}

function SummaryPage({ data, layout }: PageProps) {
  const { stats } = data
  return (
    <Page size="A4" style={shared.page}>
      <PageHeader title="Executive Summary" data={data} />
      <Text
        style={{ fontSize: 11, color: color.grey600, marginTop: 8, marginBottom: 24 }}
      >
        A high-level overview of asset portfolio for{' '}
        {quarterDateRange(data.quarter, data.year)}.
      </Text>

      <View style={s.kpiRow}>
        <Kpi
          label="Total Assets"
          value={String(stats.total)}
          tone={color.accent}
          valueColor={color.primary}
        />
        <Kpi label="Active" value={String(stats.active)} tone={color.green} />
        <Kpi label="Assigned" value={String(stats.assigned)} tone={color.accent} />
        <Kpi label="Written Off" value={String(stats.writtenOff)} tone={color.red} />
      </View>
      <View style={[s.kpiRow, { marginTop: 16, marginBottom: 28 }]}>
        <Kpi
          label="Departments"
          value={String(stats.departmentCount)}
          tone={color.purple}
        />
        <Kpi label="Categories" value={String(stats.categoryCount)} tone={color.orange} />
        <Kpi label="Total Value" value={formatQar(stats.totalValue)} tone={color.teal} />
        <Kpi label="Avg. Value" value={formatQar(stats.avgValue)} tone={color.cyan} />
      </View>

      <SectionTitle>Asset Status Breakdown</SectionTitle>
      <StatusTable stats={stats} />

      {stats.assetTypeBreakdown.size > 0 ? (
        <View style={{ marginTop: 28 }}>
          <SectionTitle>Asset Type Distribution</SectionTitle>
          <BarChart
            data={mergeSmallCategories(stats.assetTypeBreakdown, stats.total)}
            total={stats.total}
          />
        </View>
      ) : null}

      <View style={shared.spacer} />
      <PageFooter data={data} layout={layout} page={layout.summaryPage} />
    </Page>
  )
}

function DepartmentPages({ data, layout }: PageProps) {
  const { stats } = data

  return layout.departmentPages.map((entries, page) => {
    const first = page === 0
    const colourOffset = first
      ? 0
      : DEPARTMENTS_FIRST_PAGE + (page - 1) * DEPARTMENTS_NEXT_PAGES
    return (
      <Page key={page} size="A4" style={shared.page}>
        <PageHeader
          title={first ? 'Asset Distribution' : 'Asset Distribution (cont.)'}
          data={data}
        />
        <View style={{ height: first ? 24 : 12 }} />
        {first ? <SectionTitle>By Department</SectionTitle> : null}

        <View style={s.box}>
          <View
            style={[s.tableRow, { backgroundColor: color.primary, paddingVertical: 8 }]}
          >
            <Text style={[s.tableHead, { flex: 4, color: color.white }]}>Department</Text>
            <Text style={[s.tableHead, { flex: 2, color: color.white }]}>Assets</Text>
            <Text style={[s.tableHead, { flex: 2, color: color.white }]}>% of Total</Text>
            <Text style={[s.tableHead, { flex: 4, color: color.white }]}>
              Distribution
            </Text>
          </View>
          {entries.map(([department, count], index) => {
            const pct = percent(count, stats.total)
            const tone = CHART_PALETTE[(index + colourOffset) % CHART_PALETTE.length]
            return (
              <View
                key={department}
                style={[
                  s.tableRow,
                  { backgroundColor: index % 2 === 0 ? color.white : color.grey50 },
                ]}
              >
                <View style={[shared.row, { flex: 4 }]}>
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 2,
                      backgroundColor: tone,
                      marginRight: 8,
                    }}
                  />
                  <Text style={{ flex: 1, maxLines: 1, textOverflow: 'ellipsis' }}>
                    {department}
                  </Text>
                </View>
                <Text style={[shared.bold, { flex: 2 }]}>{count}</Text>
                <Text style={{ flex: 2, color: color.grey600 }}>{pct.toFixed(1)}%</Text>
                <View style={[s.track, { flex: 4 }]}>
                  <View style={[s.fill, { width: `${pct}%`, backgroundColor: tone }]} />
                </View>
              </View>
            )
          })}
        </View>

        <View style={shared.spacer} />
        <PageFooter
          data={data}
          layout={layout}
          page={layout.firstDepartmentPage + page}
        />
      </Page>
    )
  })
}

function CategoryPage({ data, layout }: PageProps) {
  const { stats } = data
  if (!layout.hasCategoryPage) return null
  return (
    <Page size="A4" style={shared.page}>
      <PageHeader title="Category Distribution" data={data} />
      <View style={{ height: 24 }} />
      <SectionTitle>By Category</SectionTitle>
      <BarChart
        data={mergeSmallCategories(stats.categoryBreakdown, stats.total)}
        total={stats.total}
      />
      <View style={shared.spacer} />
      <PageFooter data={data} layout={layout} page={layout.categoryPage} />
    </Page>
  )
}

const REGISTER_COLUMNS: { title: string; flex: number; key: keyof RegisterRow }[] = [
  { title: 'Asset ID', flex: 2, key: 'assetId' },
  { title: 'SAP ID', flex: 1.8, key: 'sapId' },
  { title: 'Name', flex: 3, key: 'name' },
  { title: 'Department', flex: 2.8, key: 'department' },
  { title: 'Status', flex: 1.6, key: 'status' },
  { title: 'Assigned To', flex: 2.2, key: 'assignedTo' },
  { title: 'Value (QAR)', flex: 1.8, key: 'value' },
]

function StatusBadge({ status }: { status: string }) {
  const tone = statusColor(status, color.grey500)
  return (
    <Text style={[s.badge, { color: tone, backgroundColor: tint(tone) }]}>{status}</Text>
  )
}

function RegisterPages({ data, layout }: PageProps) {
  const pages = layout.registerPages
  const total = data.register.length

  return pages.map((rows, page) => {
    const first = page === 0
    const last = page === pages.length - 1
    return (
      <Page key={page} size="A4" style={shared.page}>
        <PageHeader
          title={first ? 'Detailed Asset Register' : 'Asset Register (cont.)'}
          data={data}
        />
        <View style={{ height: first ? 16 : 10 }} />
        {first ? (
          <Text style={{ fontSize: 10, color: color.grey600, marginBottom: 12 }}>
            Complete listing of all {total} assets sorted by department.
          </Text>
        ) : null}

        {/* The last page can be the closing box alone (see quarterlyLayout). */}
        {rows.length > 0 ? (
          <View style={s.registerHead}>
            {REGISTER_COLUMNS.map((column) => (
              <Text key={column.key} style={[s.registerHeadCell, { flex: column.flex }]}>
                {column.title}
              </Text>
            ))}
          </View>
        ) : null}
        {rows.map((row, index) => (
          <View
            key={index}
            style={[
              s.registerRow,
              { backgroundColor: index % 2 === 0 ? color.white : color.grey50 },
            ]}
          >
            {REGISTER_COLUMNS.map((column) =>
              column.key === 'status' ? (
                <View key={column.key} style={[s.registerCell, { flex: column.flex }]}>
                  <StatusBadge status={row.status} />
                </View>
              ) : (
                <Text key={column.key} style={[s.registerCell, { flex: column.flex }]}>
                  {row[column.key]}
                </Text>
              ),
            )}
          </View>
        ))}

        {last ? (
          <View style={s.registerEnd}>
            <Text style={{ fontSize: 10, fontWeight: 700, color: color.brandPrimary }}>
              Total Assets: {total}
            </Text>
            <View style={shared.spacer} />
            <Text style={{ fontSize: 9, color: color.grey500 }}>
              End of Asset Register
            </Text>
          </View>
        ) : null}

        <View style={shared.spacer} />
        <PageFooter data={data} layout={layout} page={layout.firstRegisterPage + page} />
      </Page>
    )
  })
}

function ClosingRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={[shared.row, { marginBottom: 14 }]}>
      <Text
        style={{
          width: 120,
          fontSize: 10,
          color: color.grey500,
          fontWeight: 700,
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
      <Text style={{ fontSize: 12 }}>{value}</Text>
    </View>
  )
}

function ClosingPage({ data }: { data: QuarterlyReportData }) {
  return (
    <Page size="A4" style={shared.fullBleedPage} wrap={false}>
      <Circle size={350} fill={color.brandPrimaryLight} bottom={-80} right={-60} />
      <Circle size={220} fill={color.coverCircle} top={-40} left={-80} />
      <View style={s.topBar} />

      <View style={s.cover}>
        <View style={{ flexGrow: 2 }} />
        <View
          style={{
            width: 60,
            height: 4,
            borderRadius: 2,
            backgroundColor: color.brandAccent,
          }}
        />
        <Text style={{ fontSize: 36, fontWeight: 700, lineHeight: 1.4, marginTop: 20 }}>
          End of Report
        </Text>
        <Text style={{ fontSize: 16, color: color.brandAccentLight, marginTop: 12 }}>
          Q{data.quarter} {data.year} Quarterly Asset Report
        </Text>
        <View
          style={{ height: 1, backgroundColor: color.coverRule, marginVertical: 30 }}
        />

        <ClosingRow label="Prepared By" value={data.companyName} />
        <ClosingRow label="Report Date" value={data.generatedDate} />
        <ClosingRow label="Period" value={quarterDateRange(data.quarter, data.year)} />
        <ClosingRow label="Classification" value="Confidential" />

        <View style={{ flexGrow: 2 }} />
        <Text
          style={{
            padding: 16,
            borderWidth: 1,
            borderColor: color.coverRule,
            fontSize: 9,
            color: color.grey500,
            lineHeight: 1.5,
            marginBottom: 20,
          }}
        >
          This document contains confidential information. Distribution is limited to
          authorized personnel only. Do not reproduce without written consent.
        </Text>
      </View>
    </Page>
  )
}

export function QuarterlyReport({ data }: { data: QuarterlyReportData }) {
  const layout = quarterlyLayout(data.stats, data.register)
  return (
    <Document
      title={`Q${data.quarter} ${data.year} Asset Report`}
      author={data.companyName}
      creator={data.companyName}
    >
      <CoverPage data={data} />
      <SummaryPage data={data} layout={layout} />
      <DepartmentPages data={data} layout={layout} />
      <CategoryPage data={data} layout={layout} />
      <RegisterPages data={data} layout={layout} />
      <ClosingPage data={data} />
    </Document>
  )
}
