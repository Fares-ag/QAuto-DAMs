/**
 * The label sheet's measurements, taken from the Flutter bulk print
 * (lib/services/bulk_qr_pdf_service.dart, called with a 33 × 106.68 mm page
 * from lib/screens/qr/bulk_qr_print_screen.dart). The label stock and the
 * printers are set up for these numbers; do not change one without
 * re-testing a print.
 */

/** PDF points per millimetre. */
export const MM = 72 / 25.4

export const LABEL_SHEET = {
  /** One strip of label stock. */
  pageWidthMm: 33,
  pageHeightMm: 106.68,
  /** Padding inside the page edge. */
  paddingHorizontalMm: 1,
  paddingVerticalMm: 2,
  /** Labels on each page, stacked top to bottom and spread evenly. */
  labelsPerPage: 3,
  /** The square frame around each code: clamp(pageWidth − 4, 14, 22). */
  frameMm: 22,
  /** Frame outline, in points. */
  frameBorderPt: 1,
  frameRadiusPt: 4,
  /** Space between the frame's edge and the code. */
  framePaddingMm: 1.5,
  /** Gap between the frame and the asset's name. */
  gapAfterFrameMm: 1.2,
  nameFontPt: 5.5,
  /** Gap between the name and the asset ID. */
  gapAfterNameMm: 0.6,
  idFontPt: 4.5,
  /** Gap under every label but the last on a page. */
  gapBetweenLabelsMm: 3,
} as const

/**
 * The printed size of the code itself: the frame minus its padding on both
 * sides. (The Flutter code asks for 20 mm, but the frame only has 19 mm of
 * room, so 19 mm is what it prints.)
 */
export const LABEL_QR_MM = LABEL_SHEET.frameMm - 2 * LABEL_SHEET.framePaddingMm

/** Width available to a line of text under the code. */
export const LABEL_TEXT_WIDTH_MM =
  LABEL_SHEET.pageWidthMm - 2 * LABEL_SHEET.paddingHorizontalMm
