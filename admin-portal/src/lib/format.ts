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

/** The day picked in a date input ("2026-12-31"), at the start of that day here. */
export function localDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * A date and time as text with no time zone ("2026-12-31T00:00:00.000"), the
 * form Dart's toIso8601String gives a local time. The Flutter apps read the
 * day from such text as written.
 */
export function localIso(date: Date): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `.${pad(date.getMilliseconds(), 3)}`
  )
}
