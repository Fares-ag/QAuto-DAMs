/**
 * The one rule for which purchase prices count towards a value total, shared
 * by the Analytics page and the PDF reports so the two always show the same
 * total and the same average for the same assets.
 */

/**
 * The amount an asset adds to "total value", or null when it has no price.
 *
 * Every stored price counts, including zero, because that is the rule the
 * Flutter quarterly report uses (quarterly_report_service.dart) and the
 * Operator and Finance apps keep producing that report: the same assets
 * must give the same total and average whichever app prints them.
 */
export function pricedAmount(item: { purchasePrice: number | null }): number | null {
  return item.purchasePrice
}

export interface ValueTotals {
  /** Sum of the purchase prices that count. */
  total: number
  /** How many assets have a price that counts. */
  count: number
  /** total ÷ count; 0 when nothing is priced. */
  average: number
}

/** Total, count and average purchase value over `items`. */
export function purchaseValueTotals(
  items: readonly { purchasePrice: number | null }[],
): ValueTotals {
  let total = 0
  let count = 0
  for (const item of items) {
    const amount = pricedAmount(item)
    if (amount === null) continue
    total += amount
    count++
  }
  return { total, count, average: count === 0 ? 0 : total / count }
}
