/**
 * Singleton configuration documents. Mirrors of SystemSettings and
 * AssetCounter in lib/models/firestore_models.dart.
 */
import {
  intFromUnknown,
  mapFromUnknown,
  parseTimestamp,
  plainString,
  type DocData,
} from './lenient'

/** `system/config`. Every field is optional. */
export interface SystemSettings {
  id: string
  companyName: string | null
  logoUrl: string | null
  defaultTimezone: string | null
  supportEmail: string | null
  qrPrefix: string | null
  assetIdFormat: string | null
  additional: Record<string, unknown> | null
}

export function parseSystemSettings(id: string, json: DocData): SystemSettings {
  return {
    id,
    companyName: plainString(json.companyName),
    logoUrl: plainString(json.logoUrl),
    defaultTimezone: plainString(json.defaultTimezone),
    supportEmail: plainString(json.supportEmail),
    qrPrefix: plainString(json.qrPrefix),
    assetIdFormat: plainString(json.assetIdFormat),
    additional: mapFromUnknown(json.additional),
  }
}

/** `assetCounter/default`: the prefix and highest number used for asset IDs. */
export interface AssetCounter {
  id: string
  prefix: string
  currentValue: number
  updatedAt: Date | null
  updatedBy: string | null
}

export const DEFAULT_ASSET_PREFIX = 'ASSET'

export function parseAssetCounter(id: string, json: DocData): AssetCounter {
  return {
    id,
    prefix: plainString(json.prefix) ?? DEFAULT_ASSET_PREFIX,
    currentValue: intFromUnknown(json.currentValue) ?? 0,
    updatedAt: parseTimestamp(json.updatedAt),
    updatedBy: plainString(json.updatedBy),
  }
}
