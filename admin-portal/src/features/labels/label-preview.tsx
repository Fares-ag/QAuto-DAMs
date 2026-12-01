import { useMemo } from 'react'

import { LABEL_QR_MM, LABEL_SHEET, LABEL_TEXT_WIDTH_MM } from './label-layout'
import { qrMatrix, qrPayload, qrSvgPath, type LabelItem } from './qr'

/** Screen pixels per millimetre: the preview is drawn four times life size. */
const SCALE = 4
/** Points to screen pixels at that scale (1 pt = 25.4 / 72 mm). */
const PT = (25.4 / 72) * SCALE

/**
 * One label as it will print, enlarged. The code is the real one: scanning it
 * off the screen with the Operator app opens the asset.
 */
export function LabelPreview({ item }: { item: LabelItem }) {
  const matrix = useMemo(() => qrMatrix(qrPayload(item)), [item])
  const path = useMemo(() => qrSvgPath(matrix), [matrix])
  const sheet = LABEL_SHEET

  return (
    <div
      aria-label={`Label preview for ${item.assetId}`}
      className="flex flex-col items-center bg-white text-black"
      style={{
        width: sheet.pageWidthMm * SCALE,
        padding: `${sheet.paddingVerticalMm * SCALE}px ${sheet.paddingHorizontalMm * SCALE}px`,
      }}
    >
      <div
        className="flex items-center justify-center border-black"
        style={{
          width: sheet.frameMm * SCALE,
          height: sheet.frameMm * SCALE,
          borderWidth: sheet.frameBorderPt * PT,
          borderRadius: sheet.frameRadiusPt * PT,
        }}
      >
        <svg
          role="img"
          aria-label={`QR code for ${item.assetId}`}
          width={LABEL_QR_MM * SCALE}
          height={LABEL_QR_MM * SCALE}
          viewBox={`0 0 ${matrix.length} ${matrix.length}`}
          shapeRendering="crispEdges"
        >
          <path d={path} fill="#000000" />
        </svg>
      </div>
      <p
        className="line-clamp-2 text-center font-bold break-words"
        style={{
          width: LABEL_TEXT_WIDTH_MM * SCALE,
          marginTop: sheet.gapAfterFrameMm * SCALE,
          fontSize: sheet.nameFontPt * PT,
          lineHeight: 1.2,
        }}
      >
        {item.name}
      </p>
      <p
        className="truncate text-center font-bold"
        style={{
          width: LABEL_TEXT_WIDTH_MM * SCALE,
          marginTop: sheet.gapAfterNameMm * SCALE,
          fontSize: sheet.idFontPt * PT,
          lineHeight: 1.2,
        }}
      >
        {item.assetId}
      </p>
    </div>
  )
}
