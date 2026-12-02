/**
 * Reads the spreadsheet and writes the planned import to Firestore.
 */
import {
  collection,
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore'

import { describeError } from '@/data/functions'
import { db } from '@/lib/firebase'

import type { ParsedVehicle } from './parse'
import { buildItemData, type ImportMapping, type SkippedRow } from './plan'

/** The first sheet of an .xlsx file as rows of cell values (row 0 is the header). */
export async function readFirstSheet(file: File): Promise<unknown[][]> {
  // Loaded on demand: the spreadsheet reader is only needed on this page.
  const { readSheet } = await import('read-excel-file/browser')
  return readSheet(file)
}

/**
 * Items per batch. Each item is two writes (the item and its history row),
 * and a Firestore batch holds at most 500.
 */
export const IMPORT_BATCH_SIZE = 200

export interface ImportProgress {
  /** Rows dealt with so far, written or failed. */
  done: number
  total: number
}

export interface ImportResult {
  imported: ParsedVehicle[]
  /** Rows whose batch was refused, with why. */
  failed: SkippedRow[]
  /**
   * True when the assets were written but the follow-up work afterwards
   * (moving the asset-ID counter on) failed. The import itself stands.
   */
  followUpFailed: boolean
}

interface WriteImportInput {
  rows: readonly ParsedVehicle[]
  mapping: ImportMapping
  /** The signed-in administrator; history rows must carry the caller's uid. */
  actorId: string
  onProgress?: (progress: ImportProgress) => void
  /**
   * Called once after the import with the asset IDs that were written, for
   * follow-up work such as moving the asset-ID counter on.
   */
  onImported?: (assetIds: string[]) => Promise<void>
}

/**
 * Creates one asset per row, each with its "create" history entry.
 *
 * An item and its history row go in the same batch, so an asset can never
 * exist without its history (the Flutter import writes them separately and
 * ignores a failed history write). A batch that is refused fails as a whole;
 * the import carries on with the next one and reports the rows that failed.
 */
export async function writeImport({
  rows,
  mapping,
  actorId,
  onProgress,
  onImported,
}: WriteImportInput): Promise<ImportResult> {
  const imported: ParsedVehicle[] = []
  const failed: SkippedRow[] = []
  const items = collection(db, 'items')
  const history = collection(db, 'history')

  for (let start = 0; start < rows.length; start += IMPORT_BATCH_SIZE) {
    const chunk = rows.slice(start, start + IMPORT_BATCH_SIZE)
    const batch = writeBatch(db)

    for (const row of chunk) {
      const itemRef = doc(items)
      batch.set(itemRef, {
        ...buildItemData(row, mapping),
        // As the asset form writes it: the document id, mirrored into the
        // document for the apps that read it from there.
        id: itemRef.id,
        createdAt: serverTimestamp(),
      })
      batch.set(doc(history), {
        itemId: itemRef.id,
        action: 'create',
        actorId,
        metadata: { assetId: row.assetId, name: row.name },
        timestamp: Timestamp.now(),
      })
    }

    try {
      await batch.commit()
      imported.push(...chunk)
    } catch (error) {
      console.error('Import batch failed', error)
      const reason = describeError(error, 'The server refused these rows.')
      for (const row of chunk) {
        failed.push({
          sheetRow: row.sheetRow,
          assetId: row.assetId,
          name: row.name,
          reason: 'failed',
          message: `Row ${row.sheetRow}: not imported. ${reason}`,
        })
      }
    }

    onProgress?.({
      done: Math.min(start + chunk.length, rows.length),
      total: rows.length,
    })
  }

  // The rows are saved by now. A failure here must not be reported as a
  // failed import, or the admin would import the same file again.
  let followUpFailed = false
  if (imported.length > 0 && onImported) {
    try {
      await onImported(imported.map((row) => row.assetId))
    } catch (error) {
      console.warn('Import follow-up failed', error)
      followUpFailed = true
    }
  }

  return { imported, failed, followUpFailed }
}
