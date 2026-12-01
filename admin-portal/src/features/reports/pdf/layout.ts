/**
 * Which rows go on which page of the quarterly report. Worked out up front
 * (rows per page are fixed, as in the Flutter report) so every page can print
 * "Page N of M" without a second layout pass.
 */
import { paginate, sortedEntries, type RegisterRow, type ReportStats } from '../period'

// Rows per page, as in lib/services/quarterly_report_service.dart.
export const DEPARTMENTS_FIRST_PAGE = 16
export const DEPARTMENTS_NEXT_PAGES = 22
export const REGISTER_FIRST_PAGE = 20
export const REGISTER_NEXT_PAGES = 25

/**
 * A continuation page this full has no room left for the "End of Asset
 * Register" box if its rows run to two lines, so the box gets its own page.
 */
const REGISTER_ROWS_LEAVING_ROOM = 23

export interface QuarterlyLayout {
  /** Department rows per page; always at least one (possibly empty) page. */
  departmentPages: [string, number][][]
  hasCategoryPage: boolean
  /** Register rows per page; empty when there are no assets. */
  registerPages: RegisterRow[][]
  /** Page numbers, counting the cover as page 1. */
  summaryPage: number
  firstDepartmentPage: number
  categoryPage: number
  firstRegisterPage: number
  totalPages: number
}

export function quarterlyLayout(
  stats: ReportStats,
  register: readonly RegisterRow[],
): QuarterlyLayout {
  const departmentPages = paginate(
    sortedEntries(stats.departmentBreakdown),
    DEPARTMENTS_FIRST_PAGE,
    DEPARTMENTS_NEXT_PAGES,
  )
  if (departmentPages.length === 0) departmentPages.push([])

  const registerPages = paginate(register, REGISTER_FIRST_PAGE, REGISTER_NEXT_PAGES)
  const last = registerPages.at(-1)
  if (registerPages.length > 1 && last && last.length > REGISTER_ROWS_LEAVING_ROOM) {
    registerPages.push([])
  }

  const hasCategoryPage = stats.categoryBreakdown.size > 0
  const summaryPage = 2
  const firstDepartmentPage = summaryPage + 1
  const categoryPage = firstDepartmentPage + departmentPages.length
  const firstRegisterPage = categoryPage + (hasCategoryPage ? 1 : 0)

  return {
    departmentPages,
    hasCategoryPage,
    registerPages,
    summaryPage,
    firstDepartmentPage,
    categoryPage,
    firstRegisterPage,
    // ...plus the closing page.
    totalPages: firstRegisterPage + registerPages.length,
  }
}
