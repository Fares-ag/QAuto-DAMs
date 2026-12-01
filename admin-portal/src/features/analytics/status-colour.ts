import { isKnownStatus } from '@/lib/item-status'

/**
 * The colour for a status group in a chart: the status chip's own colour for
 * a real status (the `--status-*` tokens in index.css), a neutral otherwise.
 */
export function statusColour(key: string): string {
  return isKnownStatus(key) ? `var(--status-${key})` : 'var(--chart-4)'
}
