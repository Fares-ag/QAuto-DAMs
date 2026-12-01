import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { formatCount } from '@/lib/format'

interface StatTileProps {
  label: string
  /** Null while the number is still loading. */
  value: number | null
  icon: LucideIcon
  /** A short line under the number, e.g. "12% of all assets". */
  hint?: ReactNode
}

/** One headline number on a dashboard. */
export function StatTile({ label, value, icon: Icon, hint }: StatTileProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="bg-card flex flex-col gap-3 rounded-xl border p-5 shadow-(--shadow-card)"
    >
      <div className="text-muted-foreground flex items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide uppercase">{label}</p>
        <Icon className="size-4 shrink-0" aria-hidden />
      </div>
      {value === null ? (
        <Skeleton className="h-9 w-20" />
      ) : (
        <p data-value className="text-3xl leading-9 font-extrabold tracking-tight">
          {formatCount(value)}
        </p>
      )}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  )
}
