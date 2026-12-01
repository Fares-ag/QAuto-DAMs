/** Display formats, matching lib/utils/date_formatter.dart ("Mar 05, 2024"). */

const DATE = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric',
})

const DATE_TIME = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
})

const INTEGER = new Intl.NumberFormat('en-US')

export function formatDate(date: Date | null | undefined, empty = '—'): string {
  return date ? DATE.format(date) : empty
}

export function formatDateTime(date: Date | null | undefined, empty = '—'): string {
  return date ? DATE_TIME.format(date) : empty
}

/** 12345 → "12,345" */
export function formatCount(value: number): string {
  return INTEGER.format(value)
}

/** "12 assets", "1 user": a count with its noun. */
export function plural(count: number, one: string, many: string): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`
}
