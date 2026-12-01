/**
 * Colours, fonts and shared styles for the PDF reports. The palette is the
 * one in lib/services/quarterly_report_service.dart.
 */
import { Font, StyleSheet } from '@react-pdf/renderer'

export const color = {
  // Cover and closing pages: black and white.
  brandPrimary: '#000000',
  brandPrimaryLight: '#1A1A1A',
  brandAccent: '#404040',
  brandAccentLight: '#737373',
  coverCircle: '#565656',
  coverCircleSmall: '#505050',
  coverRule: '#2D3A4F',
  white: '#FFFFFF',

  // Content pages.
  primary: '#0F172A',
  accent: '#0EA5E9',
  teal: '#14B8A6',
  green: '#10B981',
  amber: '#F59E0B',
  purple: '#8B5CF6',
  orange: '#F97316',
  red: '#EF4444',
  cyan: '#06B6D4',

  grey50: '#FAFAFA',
  grey100: '#F5F5F5',
  grey200: '#E5E5E5',
  grey300: '#D4D4D4',
  grey400: '#A3A3A3',
  grey500: '#737373',
  grey600: '#475569',
  grey700: '#334155',
  grey900: '#0F172A',
} as const

export const CHART_PALETTE = [
  '#0EA5E9',
  '#14B8A6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#F97316',
  '#06B6D4',
  '#EF4444',
  '#3B82F6',
  '#EC4899',
] as const

/** Dot / badge colour per status (lower-case key). */
const STATUS_COLORS: Record<string, string> = {
  active: color.green,
  available: color.green,
  assigned: color.accent,
  maintenance: color.amber,
  pending: color.orange,
  retired: color.grey500,
  inactive: color.grey400,
  'written off': color.red,
}

export function statusColor(status: string, fallback: string = color.grey400): string {
  return STATUS_COLORS[status.toLowerCase()] ?? fallback
}

/** A pale wash of a hex colour, for badge backgrounds. */
export function tint(hex: string, amount = 0.85): string {
  const value = Number.parseInt(hex.slice(1), 16)
  const mix = (channel: number) => Math.round(channel + (255 - channel) * amount)
  const r = mix((value >> 16) & 0xff)
  const g = mix((value >> 8) & 0xff)
  const b = mix(value & 0xff)
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

const LATIN = 'Noto Sans'
const ARABIC = 'Noto Sans Arabic'

/**
 * Latin first, Arabic as the fallback, so asset and department names in
 * either script render (the Flutter report strips everything non-ASCII).
 */
export const FONT_FAMILY = [LATIN, ARABIC]

let registeredFrom: string | null = null

/**
 * Registers the report fonts. `base` is where the TTF files live: the
 * `/fonts` folder of the site in the browser, a directory path in tests.
 */
export function registerReportFonts(base = '/fonts'): void {
  if (registeredFrom === base) return
  registeredFrom = base

  Font.register({
    family: LATIN,
    fonts: [
      { src: `${base}/NotoSans-Regular.ttf`, fontWeight: 400 },
      { src: `${base}/NotoSans-Bold.ttf`, fontWeight: 700 },
    ],
  })
  Font.register({
    family: ARABIC,
    fonts: [
      { src: `${base}/NotoSansArabic-Regular.ttf`, fontWeight: 400 },
      { src: `${base}/NotoSansArabic-Bold.ttf`, fontWeight: 700 },
    ],
  })
  // Asset IDs and names must not be split with hyphens.
  Font.registerHyphenationCallback((word) => [word])
}

export const shared = StyleSheet.create({
  page: {
    padding: 40,
    fontFamily: FONT_FAMILY,
    fontSize: 9,
    lineHeight: 1.25,
    color: color.grey900,
    flexDirection: 'column',
  },
  fullBleedPage: {
    fontFamily: FONT_FAMILY,
    backgroundColor: color.brandPrimary,
    color: color.white,
    lineHeight: 1.25,
  },
  bold: { fontWeight: 700 },
  spacer: { flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
})
