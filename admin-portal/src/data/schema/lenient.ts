/**
 * Tolerant readers for Firestore values.
 *
 * The collections hold years of hand-entered and imported data: strings
 * stored as maps, dates stored as ISO text or epoch numbers, several names
 * for the same field. These helpers mirror the private ones at the top of
 * lib/models/firestore_models.dart so both apps read a document the same
 * way. They never throw: one malformed document must not break a list.
 */

export type DocData = Record<string, unknown>

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function primitiveToString(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value)
  }
  return null
}

/**
 * A display string from a value of unknown shape (`_stringFromUnknown`).
 * Empty strings become null. A map yields its `name`, `id`, `displayName`
 * or `email`, whichever key is present first.
 */
export function stringFromUnknown(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === 'string') return value === '' ? null : value
  if (isPlainObject(value)) {
    for (const key of ['name', 'id', 'displayName', 'email']) {
      if (key in value) {
        const text = primitiveToString(value[key])
        return text === null || text === '' ? null : text
      }
    }
    return null
  }
  return primitiveToString(value)
}

/** The first candidate that reads as a non-empty string. */
export function firstString(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const text = stringFromUnknown(candidate)
    if (text !== null) return text
  }
  return null
}

/** A plain string field; anything that is not a non-empty string is null. */
export function plainString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

interface TimestampLike {
  toDate(): Date
}

function isTimestampLike(value: unknown): value is TimestampLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  )
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * A date from a Firestore Timestamp, a Date, ISO text or epoch milliseconds
 * (`_parseTimestamp`). Date-only text ("2024-03-01") is read as local
 * midnight, as Dart's DateTime.parse does; JavaScript would read it as UTC.
 */
export function parseTimestamp(value: unknown): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (isTimestampLike(value)) {
    const date = value.toDate()
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (typeof value === 'string') {
    const text = value.trim()
    if (text === '') return null
    const dateOnly = DATE_ONLY.exec(text)
    const date = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(text)
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Math.trunc(value))
  }
  return null
}

/**
 * A list of strings from a list, a `{permission: true}` map, or a single
 * string (`_stringListFromUnknown`).
 */
export function stringListFromUnknown(value: unknown): string[] {
  if (value == null) return []
  if (Array.isArray(value)) {
    return value
      .map((entry) => primitiveToString(entry) ?? '')
      .filter((entry) => entry !== '')
  }
  if (isPlainObject(value)) {
    const keys: string[] = []
    for (const [key, entry] of Object.entries(value)) {
      if (key === '') continue
      if (typeof entry === 'boolean') {
        if (entry) keys.push(key)
      } else {
        keys.push(key)
      }
    }
    return keys
  }
  if (typeof value === 'string') return value === '' ? [] : [value]
  return []
}

/** A finite number, also accepting numeric text such as "1,250.50". */
export function numberFromUnknown(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const text = value.replaceAll(',', '').trim()
    if (text === '') return null
    const parsed = Number(text)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** A whole number (Dart's `num.toInt()` truncates toward zero). */
export function intFromUnknown(value: unknown): number | null {
  const parsed = numberFromUnknown(value)
  return parsed === null ? null : Math.trunc(parsed)
}

export function boolFromUnknown(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

/** A nested map field such as `customFields`; anything else is null. */
export function mapFromUnknown(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? value : null
}
