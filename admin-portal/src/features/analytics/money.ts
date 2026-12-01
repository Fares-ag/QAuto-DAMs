/** Money is shown in Qatari riyals everywhere in the portal. */

const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** "QAR 12,500" */
export function formatQar(amount: number): string {
  return `QAR ${WHOLE.format(amount)}`
}

/**
 * A short form for tiles and chart labels, matching the quarterly report:
 * "QAR 950", "QAR 12.5K", "QAR 3.2M".
 */
export function formatQarCompact(amount: number): string {
  const size = Math.abs(amount)
  if (size >= 1_000_000) return `QAR ${(amount / 1_000_000).toFixed(1)}M`
  if (size >= 1_000) return `QAR ${(amount / 1_000).toFixed(1)}K`
  return `QAR ${amount.toFixed(0)}`
}
