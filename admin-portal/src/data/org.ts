/**
 * Writes for the organisation collections (`departments`, `locations`,
 * `categories`) and the `system/config` document.
 *
 * Shapes match DepartmentService / CatalogService / SystemSettingsService in
 * lib/services/firebase_services.dart. Unlike the Flutter screens, clearing a
 * text field removes it from the document.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'

import { db } from '@/lib/firebase'

function textOrNull(value: string | null | undefined): string | null {
  const text = value?.trim() ?? ''
  return text === '' ? null : text
}

/** For a create: include the field only when it has a value. */
function optional(key: string, value: string | null | undefined) {
  const text = textOrNull(value)
  return text === null ? {} : { [key]: text }
}

/** For an update: set the field, or delete it when cleared. */
function settable(value: string | null | undefined) {
  return textOrNull(value) ?? deleteField()
}

// ── departments ──────────────────────────────────────────────────────────────

export interface DepartmentInput {
  name: string
  description: string
}

export async function addDepartment(input: DepartmentInput): Promise<string> {
  const name = input.name.trim()
  const ref = await addDoc(collection(db, 'departments'), {
    name,
    nameLower: name.toLowerCase(),
    ...optional('description', input.description),
    isActive: true,
    createdAt: serverTimestamp(),
  })
  return ref.id
}

export async function updateDepartment(
  id: string,
  input: DepartmentInput,
): Promise<void> {
  const name = input.name.trim()
  await updateDoc(doc(db, 'departments', id), {
    name,
    nameLower: name.toLowerCase(),
    description: settable(input.description),
    updatedAt: serverTimestamp(),
  })
}

export async function setDepartmentActive(id: string, isActive: boolean): Promise<void> {
  await updateDoc(doc(db, 'departments', id), { isActive, updatedAt: serverTimestamp() })
}

export async function deleteDepartment(id: string): Promise<void> {
  await deleteDoc(doc(db, 'departments', id))
}

// ── categories ───────────────────────────────────────────────────────────────

export interface CategoryInput {
  name: string
  description: string
  isActive: boolean
}

export async function addCategory(input: CategoryInput): Promise<string> {
  const ref = await addDoc(collection(db, 'categories'), {
    name: input.name.trim(),
    ...optional('description', input.description),
    isActive: input.isActive,
  })
  return ref.id
}

export async function updateCategory(id: string, input: CategoryInput): Promise<void> {
  await updateDoc(doc(db, 'categories', id), {
    name: input.name.trim(),
    description: settable(input.description),
    isActive: input.isActive,
  })
}

export async function deleteCategory(id: string): Promise<void> {
  await deleteDoc(doc(db, 'categories', id))
}

// ── locations ────────────────────────────────────────────────────────────────

export interface LocationInput {
  name: string
  address: string
  notes: string
  isPrimary: boolean
}

/**
 * Saves a location. There is one primary location: making this one primary
 * clears the flag on `otherPrimaryIds` in the same write.
 */
export async function saveLocation(
  id: string | null,
  input: LocationInput,
  otherPrimaryIds: readonly string[],
): Promise<string> {
  const batch = writeBatch(db)
  const ref = id === null ? doc(collection(db, 'locations')) : doc(db, 'locations', id)

  if (id === null) {
    batch.set(ref, {
      name: input.name.trim(),
      ...optional('address', input.address),
      ...optional('notes', input.notes),
      isPrimary: input.isPrimary,
    })
  } else {
    batch.update(ref, {
      name: input.name.trim(),
      address: settable(input.address),
      notes: settable(input.notes),
      isPrimary: input.isPrimary,
    })
  }
  if (input.isPrimary) {
    for (const otherId of otherPrimaryIds) {
      if (otherId !== ref.id)
        batch.update(doc(db, 'locations', otherId), { isPrimary: false })
    }
  }
  await batch.commit()
  return ref.id
}

export async function deleteLocation(id: string): Promise<void> {
  await deleteDoc(doc(db, 'locations', id))
}

// ── system settings ──────────────────────────────────────────────────────────

export async function saveSystemSettings(input: {
  companyName: string
  defaultTimezone: string
}): Promise<void> {
  await setDoc(
    doc(db, 'system', 'config'),
    {
      companyName: settable(input.companyName),
      defaultTimezone: settable(input.defaultTimezone),
    },
    { merge: true },
  )
}

/**
 * Points user profiles and staff records at a department by its id. Used
 * before a rename, for the records that stored the old *name*.
 */
export async function repointPeople(
  userIds: readonly string[],
  staffIds: readonly string[],
  departmentId: string,
): Promise<void> {
  const writes: ['users' | 'staff', string][] = [
    ...userIds.map((id): ['users', string] => ['users', id]),
    ...staffIds.map((id): ['staff', string] => ['staff', id]),
  ]
  for (let start = 0; start < writes.length; start += 400) {
    const batch = writeBatch(db)
    for (const [path, id] of writes.slice(start, start + 400)) {
      batch.update(
        doc(db, path, id),
        path === 'users'
          ? { department: departmentId, departmentId, updatedAt: serverTimestamp() }
          : { departmentId, updatedAt: serverTimestamp() },
      )
    }
    await batch.commit()
  }
}
