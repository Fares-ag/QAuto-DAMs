/**
 * Writes for the people-and-access collections: `users` profiles,
 * `permissionSets` (roles) and `staff`.
 *
 * Document shapes match what the Flutter apps and the Cloud Functions write
 * (UserService, StaffService in lib/services/firebase_services.dart;
 * functions/index.js). Anything that also has to change Firebase Auth
 * (creating an account, a role, disabling) goes through the callables in
 * functions.ts instead, never through here.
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

import type { DefaultRolesPlan } from './role-logic'

/** Empty text means "no value". */
function textOrNull(value: string | null | undefined): string | null {
  const text = value?.trim() ?? ''
  return text === '' ? null : text
}

// ── users ────────────────────────────────────────────────────────────────────

/**
 * Updates the editable profile fields. Both spellings of each field are
 * written, as createAppUser does, because the apps read either.
 *
 * Not the email (that would leave it out of step with the sign-in email) and
 * not the role (setUserRole also has to rewrite permissions and claims).
 */
export async function updateUserProfile(
  uid: string,
  input: { displayName: string; departmentId: string | null },
): Promise<void> {
  const displayName = input.displayName.trim()
  const departmentId = textOrNull(input.departmentId)
  await setDoc(
    doc(db, 'users', uid),
    {
      name: displayName,
      displayName,
      department: departmentId,
      departmentId,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  )
}

// ── roles (permissionSets) ───────────────────────────────────────────────────

export interface RoleInput {
  name: string
  description: string
  permissions: string[]
}

export async function createRole(input: RoleInput): Promise<string> {
  const description = textOrNull(input.description)
  const ref = await addDoc(collection(db, 'permissionSets'), {
    name: input.name.trim(),
    ...(description === null ? {} : { description }),
    permissions: input.permissions,
  })
  return ref.id
}

/**
 * Saves a role. This does not reach the users who already hold it: follow it
 * with syncRoleHolders() when the permissions changed.
 */
export async function updateRole(id: string, input: RoleInput): Promise<void> {
  const description = textOrNull(input.description)
  await updateDoc(doc(db, 'permissionSets', id), {
    name: input.name.trim(),
    description: description ?? deleteField(),
    permissions: input.permissions,
  })
}

export async function deleteRole(id: string): Promise<void> {
  await deleteDoc(doc(db, 'permissionSets', id))
}

/** Creates the missing default roles and repairs Operator, in one write. */
export async function applyDefaultRoles(plan: DefaultRolesPlan): Promise<void> {
  const batch = writeBatch(db)
  for (const role of plan.create) {
    batch.set(doc(collection(db, 'permissionSets')), role)
  }
  for (const fix of plan.update) {
    batch.update(doc(db, 'permissionSets', fix.id), { permissions: fix.permissions })
  }
  await batch.commit()
}

// ── staff ────────────────────────────────────────────────────────────────────

export interface StaffInput {
  displayName: string
  email: string
  departmentId: string | null
  phoneNumber: string
}

/**
 * Adds a person to the roster.
 *
 * `login`, when given, is the account createAppUser just made for them: the
 * staff record then takes the account's uid as its id (which is how the apps
 * and the rules link the two) and records the role.
 */
export async function addStaffMember(
  input: StaffInput,
  login?: { uid: string; roleId: string },
): Promise<string> {
  const phoneNumber = textOrNull(input.phoneNumber)
  const data = {
    displayName: input.displayName.trim(),
    email: input.email.trim(),
    departmentId: textOrNull(input.departmentId),
    ...(phoneNumber === null ? {} : { phoneNumber }),
    ...(login ? { role: login.roleId, permissionSetId: login.roleId } : {}),
    isActive: true,
    createdAt: serverTimestamp(),
  }
  if (login) {
    await setDoc(doc(db, 'staff', login.uid), data)
    return login.uid
  }
  const ref = await addDoc(collection(db, 'staff'), data)
  return ref.id
}

export async function updateStaffMember(id: string, input: StaffInput): Promise<void> {
  const phoneNumber = textOrNull(input.phoneNumber)
  await updateDoc(doc(db, 'staff', id), {
    displayName: input.displayName.trim(),
    email: input.email.trim(),
    departmentId: textOrNull(input.departmentId),
    phoneNumber: phoneNumber ?? deleteField(),
    updatedAt: serverTimestamp(),
  })
}

export async function setStaffActive(id: string, isActive: boolean): Promise<void> {
  await updateDoc(doc(db, 'staff', id), { isActive, updatedAt: serverTimestamp() })
}

export async function deleteStaffMember(id: string): Promise<void> {
  await deleteDoc(doc(db, 'staff', id))
}
