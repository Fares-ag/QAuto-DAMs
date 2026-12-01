import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'

interface MetricTileProps {
  label: string
  /** Already formatted ("QAR 1.2M", "48"). Null while it is loading. */
  value: string | null
  icon: LucideIcon
  /** A short line under the figure. */
  hint?: ReactNode
}

/** One headline figure. Like StatTile, but for values that are not plain counts. */
export function MetricTile({ label, value, icon: Icon, hint }: MetricTileProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="bg-card flex flex-col gap-2 rounded-xl border p-4 shadow-(--shadow-card)"
    >
      <div className="text-muted-foreground flex items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide uppercase">{label}</p>
        <Icon className="size-4 shrink-0" aria-hidden />
      </div>
      {value === null ? (
        <Skeleton className="h-8 w-24" />
      ) : (
        <p data-value className="text-2xl leading-8 font-extrabold tracking-tight">
          {value}
        </p>
      )}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  )
}
