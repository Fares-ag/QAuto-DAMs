/**
 * Writes for assets (`items`) and their history.
 *
 * Shapes match CatalogService and HistoryService in
 * lib/services/firebase_services.dart, with two deliberate differences from
 * the Flutter code:
 *  - an asset change and its history row are written together (one batch or
 *    transaction), so there is never a change with no record of it;
 *  - failures are thrown to the caller instead of being swallowed.
 */
import {
  collection,
  deleteField,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type FieldValue,
} from 'firebase/firestore'
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage'

import {
  assetChanges,
  assetCreateData,
  type AssetFormValues,
} from '@/features/assets/fields'
import { prefixesMatch, tryParseAssetId } from '@/lib/asset-id'
import { auth, db, storage } from '@/lib/firebase'

import type { InventoryItem } from './schema/item'
import { DEFAULT_ASSET_PREFIX } from './schema/system'

/** A problem the user can fix (duplicate ID, already checked out). */
export class AssetError extends Error {}

function currentUid(): string {
  const uid = auth.currentUser?.uid
  if (!uid) throw new AssetError('Your session has ended. Sign in again.')
  return uid
}

interface HistoryRow {
  itemId: string
  action: string
  notes?: string
  metadata?: Record<string, unknown>
  signatureUrl?: string
}

/** A history document. The actor is always the signed-in user (the rules insist). */
function historyData(row: HistoryRow): Record<string, unknown> {
  return {
    itemId: row.itemId,
    action: row.action,
    actorId: currentUid(),
    ...(row.notes ? { notes: row.notes } : {}),
    ...(row.metadata && Object.keys(row.metadata).length > 0
      ? { metadata: row.metadata }
      : {}),
    timestamp: Timestamp.now(),
    ...(row.signatureUrl ? { signatureUrl: row.signatureUrl } : {}),
  }
}

const newHistoryRef = () => doc(collection(db, 'history'))

// ── create ───────────────────────────────────────────────────────────────────

/**
 * True when another asset already uses this ID. Checked against the server,
 * not only the loaded list, right before saving. (Two people saving the same
 * new ID in the same second can still both pass: closing that needs every
 * app to reserve IDs the same way. See the plan's follow-ups.)
 */
export async function assetIdInUse(
  assetId: string,
  exceptItemId?: string,
): Promise<boolean> {
  const snapshot = await getDocs(
    query(collection(db, 'items'), where('assetId', '==', assetId.trim()), limit(2)),
  )
  return snapshot.docs.some((document) => document.id !== exceptItemId)
}

/**
 * Raises the saved counter to the number just used, so the next suggestion
 * continues from it (CatalogService.advanceCounterFloor). Best effort: the
 * asset is already saved.
 */
export async function advanceAssetCounter(assetIds: readonly string[]): Promise<void> {
  const counterRef = doc(db, 'assetCounter', 'default')
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(counterRef)
    const data = snapshot.data()
    const prefix =
      typeof data?.prefix === 'string' && data.prefix !== ''
        ? data.prefix
        : DEFAULT_ASSET_PREFIX
    const current = typeof data?.currentValue === 'number' ? data.currentValue : 0

    let highest = current
    for (const assetId of assetIds) {
      const parsed = tryParseAssetId(assetId)
      if (parsed && prefixesMatch(parsed.prefix, prefix)) {
        highest = Math.max(highest, parsed.numericValue)
      }
    }
    if (!snapshot.exists() || highest > current) {
      transaction.set(counterRef, { prefix, currentValue: highest }, { merge: true })
    }
  })
}

/** Creates an asset and its "created" history row. Returns the new document id. */
export async function createAsset(values: AssetFormValues): Promise<string> {
  const data = assetCreateData(values)
  const assetId = typeof data.assetId === 'string' ? data.assetId : ''
  if (await assetIdInUse(assetId)) {
    throw new AssetError(`Asset ID “${assetId}” is already in use.`)
  }

  const itemRef = doc(collection(db, 'items'))
  const batch = writeBatch(db)
  batch.set(itemRef, {
    ...data,
    id: itemRef.id,
    isAvailable: true,
    isTagged: false,
    isWrittenOff: data.isWrittenOff === true,
    createdAt: serverTimestamp(),
  })
  batch.set(
    newHistoryRef(),
    historyData({
      itemId: itemRef.id,
      action: 'create',
      metadata: { assetId, name: data.name },
    }),
  )
  await batch.commit()

  advanceAssetCounter([assetId]).catch((error: unknown) =>
    console.warn('Could not advance the asset counter', error),
  )
  return itemRef.id
}

// ── update ───────────────────────────────────────────────────────────────────

/** "customFields.currentValue" → "current Value": readable in the history list. */
function fieldList(keys: readonly string[]): string {
  return keys.map((key) => key.replace(/^customFields\./, '')).join(', ')
}

/**
 * Saves an edit: only the changed fields, plus an "updated" history row.
 * When a finance field changed, a signature is required and a second
 * `finance_edit` row carries it, as the Flutter finance form writes.
 * Returns false when nothing changed.
 */
export async function updateAsset(
  item: InventoryItem,
  values: AssetFormValues,
  financeSignatureUrl?: string,
): Promise<boolean> {
  const changes = assetChanges(item, values)
  if (changes.changed.length === 0) return false

  if (changes.updates.assetId !== undefined) {
    const next = typeof values.assetId === 'string' ? values.assetId.trim() : ''
    if (await assetIdInUse(next, item.id)) {
      throw new AssetError(`Asset ID “${next}” is already in use.`)
    }
  }
  if (changes.finance && !financeSignatureUrl) {
    throw new AssetError('A signature is required to change financial fields.')
  }

  const batch = writeBatch(db)
  batch.update(doc(db, 'items', item.id), {
    ...changes.updates,
    updatedAt: serverTimestamp(),
  })
  batch.set(
    newHistoryRef(),
    historyData({
      itemId: item.id,
      action: 'update',
      notes: `Updated: ${fieldList(changes.changed)}`,
      metadata: { fields: changes.changed },
    }),
  )
  if (changes.finance) {
    batch.set(
      newHistoryRef(),
      historyData({
        itemId: item.id,
        action: 'finance_edit',
        notes: 'Finance edit',
        metadata: { updatedFields: changes.changed },
        signatureUrl: financeSignatureUrl,
      }),
    )
  }
  await batch.commit()
  return true
}

/** Sets one field outside the form (photo, QR image), with a history row. */
export async function setAssetField(
  itemId: string,
  field: 'thumbnailUrl' | 'qrCodeUrl',
  value: string,
): Promise<void> {
  const batch = writeBatch(db)
  batch.update(doc(db, 'items', itemId), { [field]: value, updatedAt: serverTimestamp() })
  batch.set(
    newHistoryRef(),
    historyData({
      itemId,
      action: 'update',
      notes: `Updated: ${field}`,
      metadata: { fields: [field] },
    }),
  )
  await batch.commit()
}

/** Changes status (approve, reject, retire…) with a "status changed" row. */
export async function setAssetStatus(
  itemIds: readonly string[],
  status: string,
  reason?: string,
): Promise<void> {
  const notes = reason?.trim() ?? ''
  for (let start = 0; start < itemIds.length; start += 200) {
    const batch = writeBatch(db)
    for (const itemId of itemIds.slice(start, start + 200)) {
      batch.update(doc(db, 'items', itemId), { status, updatedAt: serverTimestamp() })
      batch.set(
        newHistoryRef(),
        historyData({
          itemId,
          action: 'status_update',
          metadata: { status },
          ...(notes === '' ? {} : { notes }),
        }),
      )
    }
    await batch.commit()
  }
}

/**
 * Assigns many assets at once. `undefined` leaves a field alone; `null`
 * clears it. Every asset gets its own history row.
 */
export async function bulkAssign(
  itemIds: readonly string[],
  change: { departmentId?: string; assignedTo?: string | null },
): Promise<void> {
  const updates: Record<string, string | FieldValue> = {}
  if (change.departmentId !== undefined) updates.departmentId = change.departmentId
  if (change.assignedTo !== undefined) {
    updates.assignedTo = change.assignedTo ?? deleteField()
    // The reader falls back to the old key, so unassigning clears it too.
    if (change.assignedTo === null) updates.assignedStaff = deleteField()
  }
  const fields = Object.keys(updates).filter((field) => field !== 'assignedStaff')
  if (fields.length === 0 || itemIds.length === 0) return

  for (let start = 0; start < itemIds.length; start += 200) {
    const batch = writeBatch(db)
    for (const itemId of itemIds.slice(start, start + 200)) {
      batch.update(doc(db, 'items', itemId), { ...updates, updatedAt: serverTimestamp() })
      batch.set(
        newHistoryRef(),
        historyData({
          itemId,
          action: 'update',
          notes: `Updated: ${fields.join(', ')}`,
          metadata: { fields },
        }),
      )
    }
    await batch.commit()
  }
}

/**
 * Points assets at a department, category or location by its id. Used before
 * a rename, for the rows that stored the old *name* where the id belongs.
 */
export async function repointAssets(
  itemIds: readonly string[],
  field: 'departmentId' | 'categoryId' | 'locationId',
  targetId: string,
): Promise<void> {
  for (let start = 0; start < itemIds.length; start += 200) {
    const batch = writeBatch(db)
    for (const itemId of itemIds.slice(start, start + 200)) {
      batch.update(doc(db, 'items', itemId), {
        [field]: targetId,
        updatedAt: serverTimestamp(),
      })
      batch.set(
        newHistoryRef(),
        historyData({
          itemId,
          action: 'update',
          notes: `Updated: ${field}`,
          metadata: { fields: [field] },
        }),
      )
    }
    await batch.commit()
  }
}

/** Deletes an asset, leaving a "removed" row that still names it. */
export async function deleteAsset(item: InventoryItem): Promise<void> {
  const batch = writeBatch(db)
  batch.delete(doc(db, 'items', item.id))
  batch.set(
    newHistoryRef(),
    historyData({
      itemId: item.id,
      action: 'delete',
      metadata: { assetId: item.assetId, name: item.name },
    }),
  )
  await batch.commit()
}

// ── check-out / check-in ─────────────────────────────────────────────────────

export interface CheckOutInput {
  /** The `staff` record the asset is handed to, when it is one. */
  staffId: string | null
  /** Their name (a staff member's, or typed for someone not on the roster). */
  name: string
  /** The day it is expected back, or null for open-ended. */
  dueBack: Date | null
  notes: string
  signatureUrl?: string
}

/** The end of that day, which is when a due date falls (DueDate.endOfDay). */
export function endOfDay(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
}

/**
 * Hands an asset to someone. Refused, inside the transaction, when it is
 * already checked out (HistoryService._recordCheckInOut).
 */
export async function checkOutAsset(itemId: string, input: CheckOutInput): Promise<void> {
  const uid = currentUid()
  const itemRef = doc(db, 'items', itemId)
  const toName = input.name.trim()
  const due = input.dueBack === null ? null : Timestamp.fromDate(endOfDay(input.dueBack))

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(itemRef)
    if (!snapshot.exists()) {
      throw new AssetError('This asset no longer exists. It may have been deleted.')
    }
    const data = snapshot.data()
    if (typeof data.checkedOutBy === 'string' && data.checkedOutBy !== '') {
      const holder =
        typeof data.checkedOutToName === 'string' ? data.checkedOutToName.trim() : ''
      throw new AssetError(
        holder === ''
          ? 'This asset is already checked out. Check it in first.'
          : `This asset is already checked out to ${holder}. Check it in first.`,
      )
    }

    transaction.update(itemRef, {
      checkedOutBy: uid,
      checkedOutAt: serverTimestamp(),
      checkedOutToId: input.staffId ?? deleteField(),
      checkedOutToName: toName === '' ? deleteField() : toName,
      dueBackAt: due ?? deleteField(),
      isAvailable: false,
      updatedAt: serverTimestamp(),
    })
    transaction.set(
      newHistoryRef(),
      historyData({
        itemId,
        action: 'check_out',
        notes: input.notes.trim(),
        metadata: {
          ...(input.staffId ? { staffId: input.staffId } : {}),
          ...(toName === '' ? {} : { staffName: toName }),
          ...(due ? { dueBackAt: due } : {}),
        },
        signatureUrl: input.signatureUrl,
      }),
    )
  })
}

/** Takes an asset back. The return row keeps who had it and whether it was late. */
export async function checkInAsset(
  itemId: string,
  input: { returnedByName: string; notes: string; signatureUrl?: string },
): Promise<void> {
  currentUid()
  const itemRef = doc(db, 'items', itemId)
  const returnedBy = input.returnedByName.trim()
  const now = new Date()

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(itemRef)
    if (!snapshot.exists()) {
      throw new AssetError('This asset no longer exists. It may have been deleted.')
    }
    const data = snapshot.data()
    if (typeof data.checkedOutBy !== 'string' || data.checkedOutBy === '') {
      throw new AssetError('This asset is not checked out. It may already be back.')
    }
    const previousId: unknown = data.checkedOutToId
    const previousName: unknown = data.checkedOutToName
    const previousDue: unknown = data.dueBackAt

    const metadata: Record<string, unknown> = {}
    if (typeof previousId === 'string' && previousId !== '') metadata.staffId = previousId
    if (typeof previousName === 'string' && previousName !== '') {
      metadata.staffName = previousName
    }
    if (returnedBy !== '' && returnedBy !== previousName)
      metadata.returnedByName = returnedBy
    if (previousDue instanceof Timestamp) metadata.wasOverdue = previousDue.toDate() < now

    transaction.update(itemRef, {
      checkedOutBy: deleteField(),
      checkedOutAt: deleteField(),
      checkedOutToId: deleteField(),
      checkedOutToName: deleteField(),
      dueBackAt: deleteField(),
      isAvailable: true,
      updatedAt: serverTimestamp(),
    })
    transaction.set(
      newHistoryRef(),
      historyData({
        itemId,
        action: 'check_in',
        notes: input.notes.trim(),
        metadata,
        signatureUrl: input.signatureUrl,
      }),
    )
  })
}

// ── files ────────────────────────────────────────────────────────────────────

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

async function upload(path: string, blob: Blob, contentType: string): Promise<string> {
  const target = ref(storage, path)
  await uploadBytes(target, blob, { contentType })
  return getDownloadURL(target)
}

/** Uploads an asset photo (the Storage rules accept PNG, JPEG or WebP under 10 MB). */
export async function uploadAssetPhoto(itemId: string, file: File): Promise<string> {
  const extension = IMAGE_TYPES[file.type]
  if (!extension) throw new AssetError('Choose a PNG, JPEG or WebP image.')
  if (file.size >= MAX_IMAGE_BYTES)
    throw new AssetError('The image must be smaller than 10 MB.')
  return upload(`items/${itemId}/${Date.now()}.${extension}`, file, file.type)
}

/** Uploads the asset's QR image, where the Flutter apps keep it. */
export function uploadQrImage(itemId: string, png: Blob): Promise<string> {
  return upload(`items/qr_codes/${itemId}/${Date.now()}.png`, png, 'image/png')
}

/**
 * Uploads a signature. Signatures are evidence: the rules allow them to be
 * created but never changed or deleted.
 */
export function uploadSignature(
  itemId: string,
  kind: 'signature' | 'finance_edit',
  png: Blob,
): Promise<string> {
  return upload(`signatures/${itemId}/${kind}_${Date.now()}.png`, png, 'image/png')
}
