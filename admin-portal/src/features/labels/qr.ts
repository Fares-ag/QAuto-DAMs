/**
 * QR codes for asset labels.
 *
 * The payload has to be exactly what the Flutter apps encode
 * (QrGenerationService.generateQrCodeData), because the Operator app's
 * scanner (lib/utils/qr_payload.dart) reads labels printed from here.
 */
import QRCode from 'qrcode'

/** The fields of an asset a label needs. */
export interface LabelItem {
  /** The Firestore document id. */
  id: string
  assetId: string
  name: string
}

/** Labels per PDF file. Larger jobs are split so each file stays printable. */
export const LABELS_PER_FILE = 500

/**
 * The text a label's QR code holds: compact JSON with the keys in the order
 * the scanner's envelope was first written in.
 *
 * `JSON.stringify` and Dart's `jsonEncode` escape strings the same way
 * (quote, backslash and control characters only; `/` and non-ASCII text are
 * left as they are), so the two apps produce the same bytes.
 */
export function qrPayload(item: LabelItem): string {
  return JSON.stringify({ itemId: item.id, assetId: item.assetId, name: item.name })
}

/** The QR symbol for `text` as rows of modules, true = dark. Error correction M. */
export function qrMatrix(text: string): boolean[][] {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const rows: boolean[][] = []
  for (let row = 0; row < modules.size; row++) {
    const cells: boolean[] = []
    for (let column = 0; column < modules.size; column++) {
      cells.push(modules.get(row, column) === 1)
    }
    rows.push(cells)
  }
  return rows
}

/**
 * One SVG path covering the dark modules, in module units (the symbol is
 * `matrix.length` units square). Each horizontal run of dark modules becomes
 * a single rectangle, which keeps the path short and the print crisp at any
 * size.
 */
export function qrSvgPath(matrix: readonly (readonly boolean[])[]): string {
  const parts: string[] = []
  matrix.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) {
        x++
        continue
      }
      let end = x
      while (end < row.length && row[end]) end++
      const length = end - x
      parts.push(`M${x} ${y}h${length}v1h-${length}z`)
      x = end
    }
  })
  return parts.join('')
}

/**
 * A PNG of the QR code as a data URL, for downloading one asset's code.
 * Black on white and edge to edge, like the 512 px image the Flutter apps
 * save. Browser only (it draws on a canvas).
 */
export function qrPngDataUrl(text: string, size = 512): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    width: size,
    margin: 0,
    color: { dark: '#000000', light: '#ffffff' },
  })
}

/** The file name the Flutter apps use for a single downloaded code. */
export function qrPngFileName(assetId: string): string {
  return `qr_${assetId.replace(/[^A-Za-z0-9._-]/g, '_')}.png`
}

/** Splits a label job into the groups that each become one PDF file. */
export function splitIntoFiles<T>(items: readonly T[], perFile = LABELS_PER_FILE): T[][] {
  const files: T[][] = []
  for (let start = 0; start < items.length; start += perFile) {
    files.push(items.slice(start, start + perFile))
  }
  return files
}

/**
 * The name of one PDF in a label job: `part` counts from 1.
 * Same pattern as the Flutter bulk print screen.
 */
export function labelFileName(part: number, total: number, timestamp: number): string {
  return `qr_labels_part_${part}_of_${total}_${timestamp}.pdf`
}
