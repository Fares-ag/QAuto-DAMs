import { formatCount } from '@/lib/format'

import type { Tally } from './compute'

interface BarListProps {
  /** What the list ranks, for screen readers: "Assets by department". */
  label: string
  items: readonly Tally[]
  /** How to print each value. Defaults to a plain count. */
  format?: (value: number) => string
  /** Shown when there is nothing to rank. */
  empty?: string
}

/** A ranking as labelled horizontal bars, longest first. */
export function BarList({
  label,
  items,
  format = formatCount,
  empty = 'Nothing to show yet.',
}: BarListProps) {
  if (items.length === 0) {
    return <p className="text-muted-foreground text-sm">{empty}</p>
  }
  const largest = Math.max(...items.map((item) => item.value), 0)

  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {items.map((item) => (
        <li key={item.key} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={item.label}>
              {item.label}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {format(item.value)}
            </span>
          </div>
          <div className="bg-muted h-1.5 overflow-hidden rounded-full" aria-hidden>
            <div
              className="bg-primary h-full rounded-full"
              style={{ width: `${largest === 0 ? 0 : (item.value / largest) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
