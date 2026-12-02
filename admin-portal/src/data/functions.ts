/**
 * Typed wrappers for the callable Cloud Functions in functions/index.js.
 * These are the only way the portal creates accounts, changes roles,
 * disables users or sets passwords: the functions also update Firebase Auth
 * (claims, sessions), which a direct Firestore write cannot do.
 */
import { FirebaseError } from 'firebase/app'
import { httpsCallable } from 'firebase/functions'

import { functions } from '@/lib/firebase'

export interface CreateAppUserInput {
  email: string
  displayName: string
  /** A `permissionSets` document id (or name). */
  roleId: string
  departmentId?: string | null
  /** At least 8 characters. Leave out to have a temporary one generated. */
  password?: string
}

export interface CreateAppUserResult {
  uid: string
  /** Shown once to the administrator. Null when a password was supplied. */
  temporaryPassword: string | null
}

export interface SetUserRoleResult {
  uid: string
  roleId: string
  permissions: string[]
}

export interface SetUserDisabledResult {
  uid: string
  disabled: boolean
}

export interface SetUserPasswordResult {
  uid: string
  /** Shown once. Null when the administrator chose the password themselves. */
  temporaryPassword: string | null
}

export interface SyncRoleHoldersResult {
  roleId: string
  /** How many profiles were rewritten. */
  updated: number
}

async function call<Input, Output>(name: string, input: Input): Promise<Output> {
  const result = await httpsCallable<Input, Output>(functions, name)(input)
  return result.data
}

export function createAppUser(input: CreateAppUserInput): Promise<CreateAppUserResult> {
  return call('createAppUser', input)
}

/** Refused by the function for the caller's own account. */
export function setUserRole(uid: string, roleId: string): Promise<SetUserRoleResult> {
  return call('setUserRole', { uid, roleId })
}

/** Refused by the function for the caller's own account. */
export function setUserDisabled(
  uid: string,
  disabled: boolean,
): Promise<SetUserDisabledResult> {
  return call('setUserDisabled', { uid, disabled })
}

/**
 * Sets another account's sign-in password and revokes their sessions.
 * Omit `password` (or pass '') to generate a temporary one.
 * Refused by the function for the caller's own account.
 */
export function setUserPassword(
  uid: string,
  password?: string,
): Promise<SetUserPasswordResult> {
  return call('setUserPassword', {
    uid,
    ...(password !== undefined && password !== '' ? { password } : {}),
  })
}

/**
 * Copies a role's current permissions onto every user who holds it, updating
 * their admin claim and ending sessions that lose administrator access.
 * Refused when it would remove the caller's own administrator access.
 */
export function syncRoleHolders(roleId: string): Promise<SyncRoleHoldersResult> {
  return call('syncRoleHolders', { roleId })
}

const GENERIC_MESSAGES: Record<string, string> = {
  'permission-denied': 'You do not have permission to do that.',
  unauthenticated: 'Your session has ended. Sign in again.',
  unavailable: 'Could not reach the server. Check your connection and try again.',
  'deadline-exceeded': 'The server took too long to respond. Try again.',
  'resource-exhausted': 'Too many requests. Wait a moment and try again.',
  // Cloud Storage's spellings of the same refusals.
  unauthorized: 'You do not have permission to do that.',
  'retry-limit-exceeded':
    'Could not reach the server. Check your connection and try again.',
  'quota-exceeded': 'The file store is full. Tell your administrator.',
}

/**
 * A message fit to show the user for a failed Firebase call. The callables
 * write their own messages for the errors an admin can act on (unknown role,
 * email already in use, "you cannot disable your own account"); those are
 * passed through.
 */
export function describeError(
  error: unknown,
  fallback = 'Something went wrong.',
): string {
  if (error instanceof FirebaseError) {
    const code = error.code.replace(/^(functions|firestore|storage|auth)\//, '')
    if (error.code.startsWith('functions/')) {
      // The SDK appends the HTTP status to the function's message ("… [409]").
      const fromFunction = error.message.replace(/\s*\[\d{3}\]\s*$/, '').trim()
      const isPlaceholder =
        fromFunction === '' ||
        fromFunction.toLowerCase() === code ||
        fromFunction === 'INTERNAL'
      if (!isPlaceholder) return fromFunction
    }
    return GENERIC_MESSAGES[code] ?? fallback
  }
  return fallback
}
