/**
 * The Recharts-based charts. Kept in one module so the charting library is
 * loaded only by the pages that draw a chart (the dashboard loads this file
 * lazily, after its numbers are on screen).
 */
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { SeriesPoint, Tally } from './compute'
import { statusColour } from './status-colour'

const AXIS = { fontSize: 11, fill: 'var(--muted-foreground)' }

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--popover)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  color: 'var(--popover-foreground)',
  fontSize: 12,
}

interface SeriesChartProps {
  /** What the chart shows, for screen readers. */
  label: string
  data: readonly SeriesPoint[]
  /** Name of the measured thing in the tooltip, e.g. "Actions". */
  seriesName?: string
  height?: number
}

/** Activity over time as a line. */
export function ActivityLineChart({
  label,
  data,
  seriesName = 'Actions',
  height = 240,
}: SeriesChartProps) {
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={[...data]} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: 'var(--border)' }} />
          <Line
            type="monotone"
            dataKey="count"
            name={seriesName}
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={data.length <= 31 ? { r: 2.5, fill: 'var(--chart-1)' } : false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Activity per period as bars. */
export function ActivityBarChart({
  label,
  data,
  seriesName = 'Actions',
  height = 240,
}: SeriesChartProps) {
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={[...data]} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            minTickGap={16}
          />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--muted)' }} />
          <Bar
            dataKey="count"
            name={seriesName}
            fill="var(--chart-2)"
            radius={[4, 4, 0, 0]}
            maxBarSize={48}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/**
 * Shares of the inventory by status, as a ring. It carries no text of its
 * own: the list beside it names each status and gives the counts.
 */
export function StatusDonut({
  data,
  size = 168,
}: {
  /** One slice per status; `key` is the normalised status. */
  data: readonly Tally[]
  size?: number
}) {
  return (
    <div aria-hidden style={{ width: size, height: size }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={[...data]}
            dataKey="value"
            nameKey="label"
            innerRadius="58%"
            outerRadius="100%"
            paddingAngle={data.length > 1 ? 2 : 0}
            stroke="none"
            isAnimationActive={false}
          >
            {data.map((slice) => (
              <Cell key={slice.key} fill={statusColour(slice.key)} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
