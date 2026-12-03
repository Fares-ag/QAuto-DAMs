/**
 * Every editable field of an asset, in one list.
 *
 * The list drives the add/edit form, the conversion to Firestore data, and
 * the "what changed" record in history, so the three cannot drift apart.
 * `stored` is the Firestore key the Flutter apps use (InventoryItem.toJson
 * and lib/widgets/item_action_dialogs.dart); some differ from the model's
 * name (`apcAcct`, `licPlate`, `plnt`, `vehicleIdNumber`), and the ones under
 * `customFields.` are the paths the Flutter detail dialogs write.
 */
import { deleteField, Timestamp, type FieldValue } from 'firebase/firestore'

import { ITEM_LEGACY_KEYS, type InventoryItem } from '@/data/schema/item'
import {
  numberFromUnknown,
  parseTimestamp,
  stringFromUnknown,
} from '@/data/schema/lenient'
import { ItemStatus } from '@/lib/item-status'

export type AssetFieldType =
  | 'text'
  | 'textarea'
  | 'int'
  | 'number'
  /** Stored as a Firestore Timestamp. */
  | 'date'
  /** Stored as ISO text, as the Flutter dialogs do for customFields dates. */
  | 'isoDate'
  | 'bool'
  | 'status'
  | 'category'
  | 'department'
  | 'location'
  | 'staff'

export type AssetSection =
  | 'Basics'
  | 'Assignment and location'
  | 'Purchase and finance'
  | 'Warranty and condition'
  | 'Technical'
  | 'Vehicle'
  | 'Maintenance'

/** A form value: text for text-like fields, a flag for booleans. */
export type AssetFormValue = string | boolean
export type AssetFormValues = Record<string, AssetFormValue>

export interface AssetField {
  /** The form key; also the label's `for`. */
  key: string
  /** Firestore field path. */
  stored: string
  /** Other fields that always carry the same value (`vendor` mirrors `supplier`). */
  mirrors?: readonly string[]
  label: string
  type: AssetFieldType
  section: AssetSection
  required?: boolean
  hint?: string
  /** Changing it needs a signature and writes a `finance_edit` history row. */
  finance?: boolean
  read: (item: InventoryItem) => unknown
}

const custom = (key: string) => (item: InventoryItem) => item.customFields?.[key]

export const ASSET_FIELDS: readonly AssetField[] = [
  // ── Basics ──
  {
    key: 'assetId',
    stored: 'assetId',
    label: 'Asset ID',
    type: 'text',
    section: 'Basics',
    required: true,
    hint: 'Printed on the QR label. Must be unique.',
    read: (item) => item.assetId,
  },
  {
    key: 'name',
    stored: 'name',
    label: 'Name',
    type: 'text',
    section: 'Basics',
    required: true,
    // A nameless asset is listed under its document id; that is not a name
    // to save back.
    read: (item) => (item.name === item.id ? '' : item.name),
  },
  {
    key: 'categoryId',
    stored: 'categoryId',
    label: 'Category',
    type: 'category',
    section: 'Basics',
    required: true,
    read: (item) => item.categoryId,
  },
  {
    key: 'departmentId',
    stored: 'departmentId',
    label: 'Department',
    type: 'department',
    section: 'Basics',
    required: true,
    read: (item) => item.departmentId,
  },
  {
    key: 'status',
    stored: 'status',
    label: 'Status',
    type: 'status',
    section: 'Basics',
    required: true,
    read: (item) => item.status,
  },
  {
    key: 'description',
    stored: 'description',
    label: 'Description',
    type: 'textarea',
    section: 'Basics',
    read: (item) => item.description,
  },
  {
    key: 'quantity',
    stored: 'quantity',
    label: 'Quantity',
    type: 'int',
    section: 'Basics',
    read: (item) => item.quantity,
  },
  {
    key: 'itemType',
    stored: 'itemType',
    label: 'Item type',
    type: 'text',
    section: 'Basics',
    read: (item) => item.itemType,
  },
  {
    key: 'assetType',
    stored: 'assetType',
    label: 'Asset type',
    type: 'text',
    section: 'Basics',
    read: (item) => item.assetType,
  },
  {
    key: 'company',
    stored: 'company',
    label: 'Company',
    type: 'text',
    section: 'Basics',
    read: (item) => item.company,
  },

  // ── Assignment and location ──
  {
    key: 'assignedTo',
    stored: 'assignedTo',
    label: 'Assigned to',
    type: 'staff',
    section: 'Assignment and location',
    read: (item) => item.assignedTo,
  },
  {
    key: 'locationId',
    stored: 'locationId',
    label: 'Location',
    type: 'location',
    section: 'Assignment and location',
    read: (item) => item.locationId,
  },
  {
    key: 'subDepartment',
    stored: 'subDepartment',
    label: 'Sub-department',
    type: 'text',
    section: 'Assignment and location',
    read: (item) => item.subDepartment,
  },
  {
    key: 'owner',
    stored: 'owner',
    label: 'Owner',
    type: 'text',
    section: 'Assignment and location',
    read: (item) => item.owner,
  },

  // ── Purchase and finance ──
  {
    key: 'purchaseDate',
    stored: 'purchaseDate',
    label: 'Purchase date',
    type: 'date',
    section: 'Purchase and finance',
    read: (item) => item.purchaseDate,
  },
  {
    key: 'purchasePrice',
    stored: 'purchasePrice',
    label: 'Purchase price (QAR)',
    type: 'number',
    section: 'Purchase and finance',
    finance: true,
    read: (item) => item.purchasePrice,
  },
  {
    key: 'currentValue',
    stored: 'customFields.currentValue',
    label: 'Current value (QAR)',
    type: 'number',
    section: 'Purchase and finance',
    finance: true,
    read: custom('currentValue'),
  },
  {
    key: 'supplier',
    stored: 'supplier',
    mirrors: ['vendor'],
    label: 'Supplier',
    type: 'text',
    section: 'Purchase and finance',
    read: (item) => item.supplier,
  },
  {
    key: 'assetNumber',
    stored: 'assetNumber',
    label: 'SAP asset number',
    type: 'text',
    section: 'Purchase and finance',
    finance: true,
    read: (item) => item.assetNumber,
  },
  {
    key: 'assetClassDesc',
    stored: 'assetClassDesc',
    label: 'Asset class',
    type: 'text',
    section: 'Purchase and finance',
    finance: true,
    hint: 'Choosing a standard class fills the three codes below.',
    read: (item) => item.assetClassDesc,
  },
  {
    key: 'coCd',
    stored: 'coCd',
    label: 'Company code (CoCd)',
    type: 'text',
    section: 'Purchase and finance',
    finance: true,
    read: (item) => item.coCd,
  },
  {
    key: 'sapClass',
    stored: 'sapClass',
    label: 'SAP class',
    type: 'text',
    section: 'Purchase and finance',
    finance: true,
    read: (item) => item.sapClass,
  },
  {
    key: 'apcAccount',
    stored: 'apcAcct',
    label: 'APC account',
    type: 'text',
    section: 'Purchase and finance',
    finance: true,
    read: (item) => item.apcAccount,
  },
  {
    key: 'sapFinanceCode',
    stored: 'customFields.sapFinanceCode',
    label: 'SAP finance code',
    type: 'text',
    section: 'Purchase and finance',
    read: custom('sapFinanceCode'),
  },
  {
    key: 'plant',
    stored: 'plnt',
    label: 'Plant',
    type: 'text',
    section: 'Purchase and finance',
    read: (item) => item.plant,
  },

  // ── Warranty and condition ──
  {
    key: 'warrantyExpiry',
    stored: 'warrantyExpiry',
    label: 'Warranty expires',
    type: 'date',
    section: 'Warranty and condition',
    read: (item) => item.warrantyExpiry,
  },
  {
    key: 'warrantyProvider',
    stored: 'customFields.warrantyProvider',
    label: 'Warranty provider',
    type: 'text',
    section: 'Warranty and condition',
    read: custom('warrantyProvider'),
  },
  {
    key: 'warranty',
    stored: 'warranty',
    label: 'Warranty terms',
    type: 'text',
    section: 'Warranty and condition',
    read: (item) => item.warranty,
  },
  {
    key: 'condition',
    stored: 'customFields.condition',
    label: 'Condition',
    type: 'text',
    section: 'Warranty and condition',
    hint: 'For example: New, Good, Fair, Poor.',
    read: custom('condition'),
  },
  {
    key: 'conditionNotes',
    stored: 'customFields.conditionNotes',
    label: 'Condition notes',
    type: 'textarea',
    section: 'Warranty and condition',
    read: custom('conditionNotes'),
  },
  {
    key: 'shelfLifeYears',
    stored: 'shelfLifeYears',
    label: 'Shelf life (years)',
    type: 'int',
    section: 'Warranty and condition',
    read: (item) => item.shelfLifeYears,
  },
  {
    key: 'isWrittenOff',
    stored: 'isWrittenOff',
    label: 'Written off',
    type: 'bool',
    section: 'Warranty and condition',
    hint: 'No longer on the books. It stays in the inventory for the record.',
    read: (item) => item.isWrittenOff,
  },

  // ── Technical ──
  {
    key: 'serialNumber',
    stored: 'serialNumber',
    label: 'Serial number',
    type: 'text',
    section: 'Technical',
    read: (item) => item.serialNumber,
  },
  {
    key: 'modelCode',
    stored: 'modelCode',
    label: 'Model code',
    type: 'text',
    section: 'Technical',
    read: (item) => item.modelCode,
  },
  {
    key: 'modelDesc',
    stored: 'modelDesc',
    label: 'Model',
    type: 'text',
    section: 'Technical',
    read: (item) => item.modelDesc,
  },
  {
    key: 'modelYear',
    stored: 'modelYear',
    label: 'Model year',
    type: 'text',
    section: 'Technical',
    read: (item) => item.modelYear,
  },
  {
    key: 'variants',
    stored: 'variants',
    label: 'Variant',
    type: 'text',
    section: 'Technical',
    read: (item) => item.variants,
  },

  // ── Vehicle ──
  {
    key: 'licensePlate',
    stored: 'licPlate',
    label: 'Licence plate',
    type: 'text',
    section: 'Vehicle',
    read: (item) => item.licensePlate,
  },
  {
    key: 'vehicleId',
    stored: 'vehicleIdNumber',
    label: 'Vehicle ID (VIN)',
    type: 'text',
    section: 'Vehicle',
    read: (item) => item.vehicleId,
  },
  {
    key: 'mileage',
    stored: 'mileage',
    label: 'Mileage (km)',
    type: 'int',
    section: 'Vehicle',
    read: (item) => item.mileage,
  },
  {
    key: 'registrationDate',
    stored: 'registrationDate',
    label: 'Registration date',
    type: 'date',
    section: 'Vehicle',
    read: (item) => item.registrationDate,
  },

  // ── Maintenance ──
  {
    key: 'lastServicedAt',
    stored: 'lastServicedAt',
    label: 'Last serviced',
    type: 'date',
    section: 'Maintenance',
    read: (item) => item.lastServicedAt,
  },
  {
    key: 'nextMaintenance',
    stored: 'customFields.nextMaintenance',
    label: 'Next maintenance due',
    type: 'isoDate',
    section: 'Maintenance',
    read: custom('nextMaintenance'),
  },
  {
    key: 'maintenanceNotes',
    stored: 'customFields.maintenanceNotes',
    label: 'Maintenance notes',
    type: 'textarea',
    section: 'Maintenance',
    read: custom('maintenanceNotes'),
  },
]

export const ASSET_SECTIONS: readonly AssetSection[] = [
  'Basics',
  'Assignment and location',
  'Purchase and finance',
  'Warranty and condition',
  'Technical',
  'Vehicle',
  'Maintenance',
]

/**
 * The standard asset classes and the codes each implies
 * (lib/screens/items/add_item_screen.dart `_assetClassMeta`).
 */
export const ASSET_CLASS_PRESETS: Readonly<
  Record<string, { coCd: string; sapClass: string; apcAccount: string }>
> = {
  'Office Equipment': { coCd: '8000', sapClass: '2600', apcAccount: '110170' },
  'Company Vehicle (Own Used)': { coCd: '8200', sapClass: '2400', apcAccount: '110150' },
  'Furniture and fixes - office high value': {
    coCd: '8000',
    sapClass: '3000',
    apcAccount: '110210',
  },
  'IT Hardware': { coCd: '8000', sapClass: '3400', apcAccount: '110250' },
  'Machinery (Own Used) - High Value': {
    coCd: '8000',
    sapClass: '2000',
    apcAccount: '110110',
  },
  'Intagible Assets': { coCd: '8000', sapClass: '1102', apcAccount: '110200' },
  'Vehicle for Leasing': { coCd: '8100', sapClass: '2300', apcAccount: '110140' },
  'Commercial Vehicle - Asset': { coCd: '8000', sapClass: '2350', apcAccount: '110190' },
  'Furniture and Fixes - Properties': {
    coCd: '8000',
    sapClass: '3001',
    apcAccount: '110210',
  },
  'Installation & Improvements': { coCd: '8000', sapClass: '3200', apcAccount: '110230' },
  'Communication Equipment': { coCd: '8000', sapClass: '3300', apcAccount: '110240' },
  Computers: { coCd: '8000', sapClass: '3400', apcAccount: '110250' },
  Tools: { coCd: '8000', sapClass: '3500', apcAccount: '110260' },
  Signage: { coCd: '8000', sapClass: '3600', apcAccount: '110270' },
  'Low-value assets - Furniture & Fixes Office': {
    coCd: '8500',
    sapClass: '5000',
    apcAccount: '110410',
  },
  Rental: { coCd: '8600', sapClass: '2302', apcAccount: '110160' },
  'Limousine Rental': { coCd: '8700', sapClass: '2302', apcAccount: '110160' },
  UBER: { coCd: '8800', sapClass: '2304', apcAccount: '110160' },
}

/** yyyy-mm-dd in local time, the value an <input type="date"> uses. */
export function toDateInput(date: Date | null): string {
  if (date === null) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function fieldToForm(field: AssetField, raw: unknown): AssetFormValue {
  switch (field.type) {
    case 'bool':
      return raw === true
    case 'date':
    case 'isoDate':
      return toDateInput(parseTimestamp(raw))
    case 'int':
    case 'number': {
      const number = numberFromUnknown(raw)
      return number === null ? '' : String(number)
    }
    default:
      return stringFromUnknown(raw) ?? ''
  }
}

/** The form's starting values: an existing asset's, or blanks for a new one. */
export function initialAssetValues(item: InventoryItem | null): AssetFormValues {
  const values: AssetFormValues = {}
  for (const field of ASSET_FIELDS) {
    values[field.key] =
      item === null
        ? field.type === 'bool'
          ? false
          : ''
        : fieldToForm(field, field.read(item))
  }
  if (item === null) values.status = ItemStatus.pending
  return values
}

type StoredValue = string | number | boolean | Timestamp

/** A form value as it is stored, or null when the field is empty. */
function toStored(field: AssetField, value: AssetFormValue): StoredValue | null {
  if (field.type === 'bool') return value === true
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === '') return null
  switch (field.type) {
    case 'int': {
      const number = numberFromUnknown(text)
      return number === null ? null : Math.trunc(number)
    }
    case 'number':
      return numberFromUnknown(text)
    case 'date': {
      const date = parseTimestamp(text)
      return date === null ? null : Timestamp.fromDate(date)
    }
    case 'isoDate': {
      const date = parseTimestamp(text)
      return date === null ? null : date.toISOString()
    }
    default:
      return text
  }
}

/** Something wrong with one field of the form. */
export interface AssetFormIssue {
  /** The field's key in ASSET_FIELDS. */
  key: string
  message: string
}

/** The first thing wrong with the form and the field it is in, or null. */
export function assetFormIssue(values: AssetFormValues): AssetFormIssue | null {
  for (const field of ASSET_FIELDS) {
    const value = values[field.key]
    const text = typeof value === 'string' ? value.trim() : ''
    const issue = (message: string): AssetFormIssue => ({ key: field.key, message })
    if (field.required && field.type !== 'bool' && text === '') {
      return issue(`${field.label} is required.`)
    }
    if ((field.type === 'int' || field.type === 'number') && text !== '') {
      const number = numberFromUnknown(text)
      if (number === null) return issue(`${field.label} must be a number.`)
      if (number < 0) return issue(`${field.label} cannot be negative.`)
    }
    if ((field.type === 'date' || field.type === 'isoDate') && text !== '') {
      if (parseTimestamp(text) === null) {
        return issue(`${field.label} is not a valid date.`)
      }
    }
  }
  return null
}

/** A message for the first thing wrong with the form, or null. */
export function assetFormProblem(values: AssetFormValues): string | null {
  return assetFormIssue(values)?.message ?? null
}

/** Turns dotted paths into a nested object, for a document being created. */
function nest(flat: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [path, value] of Object.entries(flat)) {
    const [head, child] = path.split('.')
    if (head === undefined) continue
    if (child === undefined) {
      out[head] = value
    } else {
      const existing = out[head]
      const parent: Record<string, unknown> =
        typeof existing === 'object' && existing !== null
          ? (existing as Record<string, unknown>)
          : {}
      parent[child] = value
      out[head] = parent
    }
  }
  return out
}

/**
 * The fields of a new asset document. Empty fields are left out, as
 * InventoryItem.toJson does.
 */
export function assetCreateData(values: AssetFormValues): Record<string, unknown> {
  const flat: Record<string, unknown> = {}
  for (const field of ASSET_FIELDS) {
    const stored = toStored(field, values[field.key] ?? '')
    if (stored === null) continue
    flat[field.stored] = stored
    for (const mirror of field.mirrors ?? []) flat[mirror] = stored
  }
  return nest(flat)
}

export interface AssetChanges {
  /** Field-path updates for updateDoc: a value, or a delete for a cleared field. */
  updates: Record<string, StoredValue | FieldValue>
  /** The stored keys that changed, for the history row. */
  changed: string[]
  /** True when a finance field changed. */
  finance: boolean
}

function sameStored(a: StoredValue | null, b: StoredValue | null): boolean {
  if (a instanceof Timestamp && b instanceof Timestamp)
    return a.toMillis() === b.toMillis()
  return a === b
}

/**
 * What an edit changed, compared with the asset as loaded. Only changed
 * fields are written, so an edit never rewrites a legacy value it did not
 * touch; a cleared field is deleted.
 */
export function assetChanges(item: InventoryItem, values: AssetFormValues): AssetChanges {
  const before = initialAssetValues(item)
  const changes: AssetChanges = { updates: {}, changed: [], finance: false }

  for (const field of ASSET_FIELDS) {
    const next = toStored(field, values[field.key] ?? '')
    const previous = toStored(field, before[field.key] ?? '')
    if (sameStored(next, previous)) continue

    const write = next ?? deleteField()
    changes.updates[field.stored] = write
    for (const mirror of field.mirrors ?? []) changes.updates[mirror] = write
    if (next === null) {
      // The reader falls back to these, so a cleared field would reappear.
      for (const legacy of ITEM_LEGACY_KEYS[field.stored] ?? []) {
        changes.updates[legacy] = deleteField()
      }
    }
    changes.changed.push(field.stored)
    if (field.finance) changes.finance = true
  }
  return changes
}
