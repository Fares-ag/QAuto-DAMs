/**
 * Suggesting the next asset ID. Port of lib/utils/asset_id_suggestion.dart,
 * so the portal proposes the same ID the Operator app would.
 *
 * An ID is read as prefix + separator + number ("QA-2025-0041", "ASSET_12",
 * "VEH007"). The next number continues the highest one in use for the
 * counter's prefix, keeping the zero-padding and separator already in use.
 */

export interface ParsedAssetId {
  prefix: string
  numericValue: number
  digitWidth: number
  separator: string
}

export function tryParseAssetId(raw: string): ParsedAssetId | null {
  const text = raw.trim()
  if (text === '') return null

  const separated = /^(.+?)([-_])(\d+)$/.exec(text)
  if (separated) {
    const prefix = (separated[1] ?? '').trim()
    const digits = separated[3] ?? ''
    if (prefix === '') return null
    return {
      prefix,
      numericValue: Number.parseInt(digits, 10) || 0,
      digitWidth: digits.length,
      separator: separated[2] ?? '-',
    }
  }

  const joined = /^([A-Za-z][A-Za-z0-9]{0,19})(\d+)$/.exec(text)
  if (joined) {
    const digits = joined[2] ?? ''
    return {
      prefix: joined[1] ?? '',
      numericValue: Number.parseInt(digits, 10) || 0,
      digitWidth: digits.length,
      separator: '',
    }
  }
  return null
}

export function prefixesMatch(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase()
}

/** The year, when the prefix is a 4-digit calendar year from 2000 to 2099. */
export function yearFromPrefix(prefix: string): number | null {
  const text = prefix.trim()
  if (!/^\d{4}$/.test(text)) return null
  const year = Number.parseInt(text, 10)
  return year < 2000 || year > 2099 ? null : year
}

export interface AssetIdSuggestion {
  id: string
  prefix: string
  nextNumber: number
  /** A sentence explaining where the suggestion came from. */
  patternNote: string
  matchedAssets: number
}

/** The prefix most assets use (upper-cased), or null when none can be parsed. */
export function dominantPrefixAmong(assetIds: Iterable<string>): string | null {
  const counts = new Map<string, number>()
  for (const raw of assetIds) {
    const parsed = tryParseAssetId(raw)
    if (parsed === null) continue
    const key = parsed.prefix.toUpperCase()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let best: string | null = null
  let bestCount = 0
  // Dart's reduce keeps the earlier entry on a tie.
  for (const [prefix, count] of counts) {
    if (count > bestCount) {
      best = prefix
      bestCount = count
    }
  }
  return best
}

function buildSuggestionForPrefix(input: {
  assetIds: readonly string[]
  prefix: string
  counterFloor: number
  minNumericWidthWhenNoMatches?: number | null
}): AssetIdSuggestion {
  const { assetIds, prefix, counterFloor } = input
  const minWidth = input.minNumericWidthWhenNoMatches ?? null

  let maxNumber = Math.max(0, counterFloor)
  let maxWidth = 1
  let matched = 0
  let hyphens = 0
  let underscores = 0

  for (const raw of assetIds) {
    const parsed = tryParseAssetId(raw)
    if (parsed === null || !prefixesMatch(parsed.prefix, prefix)) continue
    matched++
    if (parsed.numericValue > maxNumber) maxNumber = parsed.numericValue
    maxWidth = Math.max(maxWidth, parsed.digitWidth)
    if (parsed.separator === '-') hyphens++
    if (parsed.separator === '_') underscores++
  }

  const padFromYearHint = matched === 0 && minWidth !== null && minWidth > 1
  if (padFromYearHint) maxWidth = Math.max(maxWidth, minWidth)

  const next = maxNumber + 1
  const separator = underscores > hyphens ? '_' : '-'
  const usePad = maxWidth > 1 && (matched > 0 || padFromYearHint)
  const body = usePad ? String(next).padStart(maxWidth, '0') : String(next)

  const patternNote =
    matched === 0
      ? counterFloor > 0
        ? `Next after the saved counter for ${prefix} (no existing IDs use it).`
        : `Starting the sequence for ${prefix}.`
      : `Next in sequence for ${prefix} (${matched} assets matched).`

  return {
    id: `${prefix}${separator}${body}`,
    prefix,
    nextNumber: next,
    patternNote,
    matchedAssets: matched,
  }
}

/**
 * A prefix that is a past calendar year (2025) rolls over to the current
 * year, keeping the separator and number width of the other year-style IDs.
 */
function rollYearPrefixToCurrentYear(
  candidate: AssetIdSuggestion,
  assetIds: readonly string[],
  currentYear: number,
): AssetIdSuggestion {
  const prefixYear = yearFromPrefix(candidate.prefix)
  if (prefixYear === null || prefixYear >= currentYear) return candidate

  const separator = tryParseAssetId(candidate.id)?.separator
  if (separator === undefined || separator === '') return candidate

  let inheritedWidth = 1
  for (const raw of assetIds) {
    const parsed = tryParseAssetId(raw)
    if (parsed === null || parsed.separator !== separator) continue
    if (yearFromPrefix(parsed.prefix) === null) continue
    inheritedWidth = Math.max(inheritedWidth, parsed.digitWidth)
  }

  const rolled = buildSuggestionForPrefix({
    assetIds,
    prefix: String(currentYear),
    counterFloor: 0,
    minNumericWidthWhenNoMatches: inheritedWidth > 1 ? inheritedWidth : null,
  })
  const suffix =
    rolled.matchedAssets === 0
      ? ` New assets use ${currentYear} (same width as the ${prefixYear} IDs).`
      : ''
  return { ...rolled, patternNote: `${rolled.patternNote}${suffix}` }
}

/** The next asset ID, from the IDs in use and the saved counter. */
export function suggestNextAssetId(input: {
  assetIds: Iterable<string>
  counterPrefix: string
  counterCurrentValue: number
  referenceDate?: Date
}): AssetIdSuggestion {
  const list = [...input.assetIds].map((id) => id.trim()).filter((id) => id !== '')
  const currentYear = (input.referenceDate ?? new Date()).getFullYear()
  const base = input.counterPrefix.trim() === '' ? 'ASSET' : input.counterPrefix.trim()

  const primaryBuilt = buildSuggestionForPrefix({
    assetIds: list,
    prefix: base,
    counterFloor: input.counterCurrentValue,
  })
  const primary = rollYearPrefixToCurrentYear(primaryBuilt, list, currentYear)
  if (primaryBuilt.matchedAssets > 0) return primary

  const dominant = dominantPrefixAmong(list)
  if (dominant !== null && !prefixesMatch(dominant, base)) {
    const alternative = buildSuggestionForPrefix({
      assetIds: list,
      prefix: dominant,
      counterFloor: 0,
    })
    if (alternative.matchedAssets > 0) {
      const rolled = rollYearPrefixToCurrentYear(alternative, list, currentYear)
      return {
        ...rolled,
        patternNote: `${rolled.patternNote} Prefix taken from the existing assets.`,
      }
    }
  }
  return primary
}
