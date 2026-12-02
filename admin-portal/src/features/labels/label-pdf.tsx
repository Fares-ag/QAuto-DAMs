/**
 * The bulk QR label PDF: three labels to a 33 × 106.68 mm strip, laid out as
 * the Flutter apps print them (see label-layout.ts for the measurements).
 *
 * Unlike the Flutter version, the codes are drawn as vector shapes, not as a
 * small bitmap, so they stay sharp on a label printer.
 *
 * @react-pdf/renderer is loaded on demand: it is large and only needed when
 * someone actually prints.
 */
import { LABEL_QR_MM, LABEL_SHEET, LABEL_TEXT_WIDTH_MM, MM } from './label-layout'
import {
  labelFileName,
  qrMatrix,
  qrPayload,
  qrSvgPath,
  splitIntoFiles,
  type LabelItem,
} from './qr'

export interface LabelFile {
  fileName: string
  blob: Blob
}

/** Latin and Arabic text, with the Arabic face used where Noto Sans has no glyph. */
const FONT_STACK = ['Noto Sans', 'Noto Sans Arabic']

let fontsRegistered = false

function pagesOf<T>(items: readonly T[], perPage: number): T[][] {
  const pages: T[][] = []
  for (let start = 0; start < items.length; start += perPage) {
    pages.push(items.slice(start, start + perPage))
  }
  return pages
}

/**
 * Builds the label PDFs for `items`, in the order given: one file per 500
 * labels. `onProgress` is called after each file with the labels done so far.
 */
export async function generateLabelPdfs(
  items: readonly LabelItem[],
  onProgress?: (done: number, total: number) => void,
): Promise<LabelFile[]> {
  const { Document, Font, Page, Path, Svg, Text, View, pdf } =
    await import('@react-pdf/renderer')

  // One timestamp for the whole job, so its files sort together.
  const startedAt = Date.now()

  if (!fontsRegistered) {
    const base = `${import.meta.env.BASE_URL}fonts/`
    Font.register({
      family: 'Noto Sans',
      fonts: [
        { src: `${base}NotoSans-Regular.ttf` },
        { src: `${base}NotoSans-Bold.ttf`, fontWeight: 700 },
      ],
    })
    Font.register({
      family: 'Noto Sans Arabic',
      fonts: [
        { src: `${base}NotoSansArabic-Regular.ttf` },
        { src: `${base}NotoSansArabic-Bold.ttf`, fontWeight: 700 },
      ],
    })
    // Asset names and IDs must never be split with a hyphen.
    Font.registerHyphenationCallback((word) => [word])
    fontsRegistered = true
  }

  const sheet = LABEL_SHEET
  const pageSize: [number, number] = [sheet.pageWidthMm * MM, sheet.pageHeightMm * MM]
  const qrSize = LABEL_QR_MM * MM
  const textWidth = LABEL_TEXT_WIDTH_MM * MM

  const renderLabel = (item: LabelItem, isLastOnPage: boolean) => {
    const matrix = qrMatrix(qrPayload(item))
    return (
      <View key={item.id} style={{ alignItems: 'center' }}>
        <View
          style={{
            width: sheet.frameMm * MM,
            height: sheet.frameMm * MM,
            borderWidth: sheet.frameBorderPt,
            borderColor: '#000000',
            borderRadius: sheet.frameRadiusPt,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Svg
            width={qrSize}
            height={qrSize}
            viewBox={`0 0 ${matrix.length} ${matrix.length}`}
          >
            <Path d={qrSvgPath(matrix)} fill="#000000" />
          </Svg>
        </View>
        <Text
          style={{
            width: textWidth,
            marginTop: sheet.gapAfterFrameMm * MM,
            fontFamily: FONT_STACK,
            fontWeight: 700,
            fontSize: sheet.nameFontPt,
            lineHeight: 1.2,
            textAlign: 'center',
            // Two lines at most, so three labels always fit on the strip.
            maxLines: 2,
            textOverflow: 'ellipsis',
          }}
        >
          {item.name}
        </Text>
        <Text
          style={{
            width: textWidth,
            marginTop: sheet.gapAfterNameMm * MM,
            marginBottom: isLastOnPage ? 0 : sheet.gapBetweenLabelsMm * MM,
            fontFamily: FONT_STACK,
            fontWeight: 700,
            fontSize: sheet.idFontPt,
            lineHeight: 1.2,
            textAlign: 'center',
            color: '#000000',
            maxLines: 1,
            textOverflow: 'ellipsis',
          }}
        >
          {item.assetId}
        </Text>
      </View>
    )
  }

  const groups = splitIntoFiles(items)
  const files: LabelFile[] = []
  let done = 0

  for (const [index, group] of groups.entries()) {
    const document = (
      <Document title="QR labels" creator="Q-Auto Admin portal">
        {pagesOf(group, sheet.labelsPerPage).map((page, pageIndex) => (
          <Page key={pageIndex} size={pageSize} wrap={false}>
            <View
              style={{
                width: '100%',
                height: '100%',
                paddingHorizontal: sheet.paddingHorizontalMm * MM,
                paddingVertical: sheet.paddingVerticalMm * MM,
                flexDirection: 'column',
                justifyContent: 'space-evenly',
                alignItems: 'center',
              }}
            >
              {page.map((item, position) =>
                renderLabel(item, position === page.length - 1),
              )}
            </View>
          </Page>
        ))}
      </Document>
    )

    const blob = await pdf(document).toBlob()
    files.push({ fileName: labelFileName(index + 1, groups.length, startedAt), blob })
    done += group.length
    onProgress?.(done, items.length)
  }

  return files
}
