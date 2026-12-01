import { cn } from 'cn'

import { isKnownStatus, normalizeStatus, statusLabel } from '@/lib/item-status'

/**
 * An item's status as a chip. Legacy "available" shows as Active; a value
 * that is not a real status (e.g. the old Excel import's "In Use") is shown
 * as stored, in a neutral chip, so bad data stays visible.
 */
export function StatusBadge({
  status,
  className,
}: {
  status: string | null | undefined
  className?: string
}) {
  const normalized = normalizeStatus(status)
  const known = isKnownStatus(normalized)
  const label = known ? statusLabel(normalized) : statusLabel(status)

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
        !known && 'border-border text-muted-foreground border border-dashed',
        className,
      )}
      style={
        known
          ? {
              color: `var(--status-${normalized})`,
              backgroundColor: `var(--status-${normalized}-bg)`,
            }
          : undefined
      }
      title={known ? undefined : 'Not a recognised status'}
    >
      {label}
    </span>
  )
}
