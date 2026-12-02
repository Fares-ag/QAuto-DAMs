import {
  boolFromUnknown,
  firstString,
  intFromUnknown,
  mapFromUnknown,
  numberFromUnknown,
  parseTimestamp,
  stringFromUnknown,
  stringListFromUnknown,
  type DocData,
} from './lenient'

/**
 * An asset, as read from `items/{id}`.
 *
 * Mirror of InventoryItem in lib/models/firestore_models.dart. Field names
 * follow the Dart model; a few are stored under different keys (see
 * ITEM_STORED_KEYS).
 */
export interface InventoryItem {
  /** The Firestore document id. Never the document's own `id` field. */
  id: string
  assetId: string
  name: string
  /** A `categories` document id, or (legacy/import data) a category name. */
  categoryId: string
  /** A `departments` document id, or (legacy/import data) a department name. */
  departmentId: string
  description: string | null
  quantity: number | null
  /** Raw stored value. Compare through normalizeStatus(). */
  status: string | null
  locationId: string | null
  /** A `staff` document id (bulk assign) or free text (add form, import). */
  assignedTo: string | null
  purchaseDate: Date | null
  warrantyExpiry: Date | null
  lastServicedAt: Date | null
  tags: string[]
  thumbnailUrl: string | null
  qrCodeUrl: string | null
  customFields: Record<string, unknown> | null
  supplier: string | null
  variants: string | null
  purchasePrice: number | null
  shelfLifeYears: number | null
  coCd: string | null
  sapClass: string | null
  assetClassDesc: string | null
  apcAccount: string | null
  licensePlate: string | null
  vendor: string | null
  plant: string | null
  owner: string | null
  vehicleId: string | null
  subDepartment: string | null
  isAvailable: boolean | null
  isTagged: boolean | null
  isWrittenOff: boolean | null
  itemType: string | null
  modelCode: string | null
  modelDesc: string | null
  modelYear: string | null
  company: string | null
  assetType: string | null
  warranty: string | null
  mileage: number | null
  registrationDate: Date | null
  serialNumber: string | null
  lastMaintenanceDate: Date | null
  nextMaintenanceDate: Date | null
  maintenanceSchedule: string | null
  assetNumber: string | null
  createdAt: Date | null
  updatedAt: Date | null
  // Check-out state. Written only by the check-in/out transaction, never by
  // an item form.
  /** Uid of the operator who handed the item over; cleared by check-in. */
  checkedOutBy: string | null
  checkedOutAt: Date | null
  /** The `staff` record the item was handed to; null for a typed name. */
  checkedOutToId: string | null
  checkedOutToName: string | null
  /** When the item is expected back, if a date was set at check-out. */
  dueBackAt: Date | null
}

/**
 * Model fields the Flutter apps store under a different Firestore key
 * (InventoryItem.toJson). Writers must use the stored key.
 */
export const ITEM_STORED_KEYS = {
  apcAccount: 'apcAcct',
  licensePlate: 'licPlate',
  plant: 'plnt',
  vehicleId: 'vehicleIdNumber',
} as const

/**
 * Older spellings of a stored key that `parseItem` still falls back to.
 * Clearing the stored key must clear these too, or the old value comes back.
 */
export const ITEM_LEGACY_KEYS: Readonly<Record<string, readonly string[]>> = {
  categoryId: ['category'],
  departmentId: ['department'],
  locationId: ['location'],
  assignedTo: ['assignedStaff'],
  coCd: ['cocd'],
  apcAcct: ['apcAccount'],
  licPlate: ['licensePlate'],
  plnt: ['plant'],
  vehicleIdNumber: ['vehicleIdNo', 'vehicleId'],
}

/** Reads an `items` document. Never throws. */
export function parseItem(id: string, json: DocData): InventoryItem {
  const imageUrls = Array.isArray(json.imageUrls) ? (json.imageUrls as unknown[]) : []

  return {
    id,
    assetId: firstString(json.assetId, json.qrCodeId) ?? id,
    name: stringFromUnknown(json.name) ?? id,
    categoryId: firstString(json.categoryId, json.category) ?? '',
    departmentId: firstString(json.departmentId, json.department) ?? '',
    description: stringFromUnknown(json.description),
    quantity: intFromUnknown(json.quantity),
    status: stringFromUnknown(json.status),
    locationId: firstString(json.locationId, json.location),
    assignedTo: firstString(json.assignedTo, json.assignedStaff),
    purchaseDate: parseTimestamp(json.purchaseDate),
    warrantyExpiry: parseTimestamp(json.warrantyExpiry),
    lastServicedAt: parseTimestamp(json.lastServicedAt),
    tags: stringListFromUnknown(json.tags),
    thumbnailUrl: firstString(json.thumbnailUrl, json.imageUrl, imageUrls[0]),
    qrCodeUrl: stringFromUnknown(json.qrCodeUrl),
    customFields: mapFromUnknown(json.customFields),
    supplier: firstString(json.supplier, json.vendor),
    variants: stringFromUnknown(json.variants),
    purchasePrice: numberFromUnknown(json.purchasePrice),
    shelfLifeYears: intFromUnknown(json.shelfLifeYears),
    coCd: firstString(json.coCd, json.cocd),
    sapClass: stringFromUnknown(json.sapClass),
    assetClassDesc: stringFromUnknown(json.assetClassDesc),
    apcAccount: firstString(json.apcAcct, json.apcAccount),
    licensePlate: firstString(json.licPlate, json.licensePlate),
    vendor: stringFromUnknown(json.vendor),
    plant: firstString(json.plnt, json.plant),
    owner: stringFromUnknown(json.owner),
    vehicleId: firstString(json.vehicleIdNumber, json.vehicleIdNo, json.vehicleId),
    subDepartment: stringFromUnknown(json.subDepartment),
    isAvailable: boolFromUnknown(json.isAvailable),
    isTagged: boolFromUnknown(json.isTagged),
    isWrittenOff: boolFromUnknown(json.isWrittenOff),
    itemType: stringFromUnknown(json.itemType),
    modelCode: stringFromUnknown(json.modelCode),
    modelDesc: stringFromUnknown(json.modelDesc),
    modelYear: stringFromUnknown(json.modelYear),
    company: stringFromUnknown(json.company),
    assetType: stringFromUnknown(json.assetType),
    warranty: stringFromUnknown(json.warranty),
    mileage: intFromUnknown(json.mileage),
    registrationDate: parseTimestamp(json.registrationDate),
    serialNumber: stringFromUnknown(json.serialNumber),
    lastMaintenanceDate: parseTimestamp(json.lastMaintenanceDate),
    nextMaintenanceDate: parseTimestamp(json.nextMaintenanceDate),
    maintenanceSchedule: stringFromUnknown(json.maintenanceSchedule),
    assetNumber: stringFromUnknown(json.assetNumber),
    createdAt: parseTimestamp(json.createdAt),
    updatedAt: parseTimestamp(json.updatedAt),
    checkedOutBy: stringFromUnknown(json.checkedOutBy),
    checkedOutAt: parseTimestamp(json.checkedOutAt),
    checkedOutToId: stringFromUnknown(json.checkedOutToId),
    checkedOutToName: stringFromUnknown(json.checkedOutToName),
    dueBackAt: parseTimestamp(json.dueBackAt),
  }
}

/** True while someone holds the item (checked out and not yet returned). */
export function isCheckedOut(item: InventoryItem): boolean {
  return item.checkedOutBy !== null
}

/** True when the item is checked out and its due-back date has passed. */
export function isOverdue(item: InventoryItem, now: Date = new Date()): boolean {
  return isCheckedOut(item) && item.dueBackAt !== null && item.dueBackAt < now
}

/** True when the item has an assignee. "Assigned" is derived, not a status. */
export function isAssigned(item: InventoryItem): boolean {
  return item.assignedTo !== null && item.assignedTo.trim() !== ''
}

/**
 * True when the item carries a QR label: it has a generated QR image, or was
 * flagged as tagged by hand.
 */
export function isTagged(item: InventoryItem): boolean {
  return item.qrCodeUrl !== null || item.isTagged === true
}
