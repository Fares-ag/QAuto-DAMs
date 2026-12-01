/**
 * Per-item activity: history rows, issues and comments. Mirrors of the
 * same-named classes in lib/models/firestore_models.dart.
 */
import {
  mapFromUnknown,
  parseTimestamp,
  plainString,
  stringFromUnknown,
  type DocData,
} from './lenient'

/** The `action` values the apps write to `history`. */
export const HISTORY_ACTIONS = [
  'create',
  'update',
  'upsert',
  'delete',
  'status_update',
  'check_in',
  'check_out',
  'finance_edit',
] as const

export type HistoryAction = (typeof HISTORY_ACTIONS)[number]

export interface HistoryEntry {
  id: string
  itemId: string
  /** One of HISTORY_ACTIONS for rows the apps wrote; older rows may differ. */
  action: string
  actorId: string
  notes: string | null
  metadata: Record<string, unknown> | null
  timestamp: Date | null
  signatureUrl: string | null
}

export function parseHistoryEntry(id: string, json: DocData): HistoryEntry {
  return {
    id,
    itemId: plainString(json.itemId) ?? '',
    action: plainString(json.action) ?? 'update',
    actorId: plainString(json.actorId) ?? '',
    notes: plainString(json.notes),
    metadata: mapFromUnknown(json.metadata),
    timestamp: parseTimestamp(json.timestamp),
    signatureUrl: stringFromUnknown(json.signatureUrl),
  }
}

const HISTORY_TITLES: Record<string, string> = {
  create: 'Item created',
  update: 'Item updated',
  upsert: 'Item saved',
  delete: 'Item removed',
  status_update: 'Status changed',
  check_in: 'Checked in',
  check_out: 'Checked out',
  finance_edit: 'Finance edit',
}

/**
 * The person an item was handed to (check-out) or who returned it
 * (check-in), when the entry recorded one.
 */
export function historyStaffName(entry: HistoryEntry): string | null {
  const metadata = entry.metadata
  if (metadata === null) return null
  for (const key of ['returnedByName', 'staffName']) {
    const name = scalarText(metadata[key]).trim()
    if (name !== '') return name
  }
  return null
}

/** The due-back date recorded with a check-out, if any. */
export function historyDueBackAt(entry: HistoryEntry): Date | null {
  return parseTimestamp(entry.metadata?.dueBackAt)
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/** "5 Dec 2026", the form the Flutter apps use in history lines. */
function shortDate(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

/** A readable title instead of a raw code such as "status_update". */
export function historyTitle(entry: HistoryEntry): string {
  const action = entry.action.toLowerCase().trim()

  if (action === 'check_in' || action === 'check_out') {
    const who = historyStaffName(entry)
    if (who !== null)
      return action === 'check_in' ? `Returned by ${who}` : `Checked out to ${who}`
  }

  const known = HISTORY_TITLES[action]
  if (known !== undefined) return known
  if (action === '') return 'Activity'
  const spaced = action.replaceAll('_', ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function changedFieldKeys(metadata: Record<string, unknown> | null): string[] | null {
  if (metadata === null) return null
  for (const key of ['fields', 'updatedFields']) {
    const list = metadata[key]
    if (Array.isArray(list) && list.length > 0) return list.map((entry) => String(entry))
  }
  const updates = mapFromUnknown(metadata.updates)
  if (updates !== null) {
    const keys = Object.keys(updates).filter((key) => key !== 'updatedAt')
    if (keys.length > 0) return keys
  }
  return null
}

function scalarText(value: unknown): string {
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
    ? String(value)
    : ''
}

/** The second line for a history row: notes, changed fields, or the asset. */
export function historySubtitle(entry: HistoryEntry): string | null {
  const action = entry.action.toLowerCase().trim()
  const notes = entry.notes?.trim() ?? ''

  if (action === 'check_out' || action === 'check_in') {
    const parts: string[] = []
    const due = historyDueBackAt(entry)
    if (action === 'check_out' && due !== null) parts.push(`Due back ${shortDate(due)}`)
    if (action === 'check_in' && entry.metadata?.wasOverdue === true)
      parts.push('Returned late')
    if (notes !== '') parts.push(notes)
    return parts.length === 0 ? null : parts.join(' · ')
  }

  if (notes !== '') return notes

  const keys = changedFieldKeys(entry.metadata)
  if (keys !== null) {
    return keys
      .map((key) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' '))
      .join(', ')
  }

  const metadata = entry.metadata
  if (metadata !== null) {
    const status = scalarText(metadata.status)
    if (status !== '') return `Status: ${status}`
    const parts = [scalarText(metadata.name), scalarText(metadata.assetId)].filter(
      (part) => part !== '',
    )
    if (parts.length > 0) return parts.join(' · ')
  }
  return null
}

export interface Issue {
  id: string
  itemId: string
  title: string
  status: string
  description: string | null
  priority: string | null
  reportedBy: string | null
  assignedTo: string | null
  createdAt: Date | null
  updatedAt: Date | null
  closedAt: Date | null
}

export function parseIssue(id: string, json: DocData): Issue {
  return {
    id,
    itemId: plainString(json.itemId) ?? '',
    title: plainString(json.title) ?? 'Issue',
    status: plainString(json.status) ?? 'open',
    description: plainString(json.description),
    priority: plainString(json.priority),
    reportedBy: plainString(json.reportedBy),
    assignedTo: plainString(json.assignedTo),
    createdAt: parseTimestamp(json.createdAt),
    updatedAt: parseTimestamp(json.updatedAt),
    closedAt: parseTimestamp(json.closedAt),
  }
}

export interface Comment {
  id: string
  entityId: string
  entityType: string
  authorId: string
  content: string
  createdAt: Date | null
  updatedAt: Date | null
}

export function parseComment(id: string, json: DocData): Comment {
  return {
    id,
    entityId: plainString(json.entityId) ?? '',
    entityType: plainString(json.entityType) ?? 'item',
    authorId: plainString(json.authorId) ?? '',
    content: plainString(json.content) ?? '',
    createdAt: parseTimestamp(json.createdAt),
    updatedAt: parseTimestamp(json.updatedAt),
  }
}
