/**
 * The signed-in session and whether it may use the portal.
 *
 * Kept outside React so route guards can read it synchronously and so a
 * change in the account's profile (disabled, role changed) takes effect
 * while the portal is open, not only at the next sign-in.
 */
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  terminate,
  where,
} from 'firebase/firestore'

import { auth, db } from '@/lib/firebase'

import {
  decideAccess,
  isUserRecordDisabled,
  resolvePermissions,
  type AccessReader,
  type DocData,
} from './access'

export type DeniedReason = 'not-provisioned' | 'not-admin' | 'error'

export type AuthState =
  /** Waiting for Firebase Auth to restore a session. */
  | { status: 'loading' }
  | { status: 'signed-out'; notice: string | null }
  /** Signed in; reading the profile to decide access. */
  | { status: 'checking'; user: User }
  | { status: 'denied'; user: User; reason: DeniedReason }
  | {
      status: 'granted'
      user: User
      permissions: string[]
      rulesEnforced: boolean
      displayName: string
    }

export const DISABLED_NOTICE =
  'This account has been disabled. Contact your administrator.'

const firestoreReader: AccessReader = {
  async getUser(uid) {
    const snap = await getDoc(doc(db, 'users', uid))
    return snap.exists() ? snap.data() : null
  },
  async getStaff(uid) {
    const snap = await getDoc(doc(db, 'staff', uid))
    return snap.exists() ? snap.data() : null
  },
  async getPermissionSet(id) {
    const snap = await getDoc(doc(db, 'permissionSets', id))
    return snap.exists() ? snap.data() : null
  },
  async findPermissionSetByName(name) {
    const snap = await getDocs(
      query(collection(db, 'permissionSets'), where('name', '==', name), limit(1)),
    )
    return snap.docs[0]?.data() ?? null
  },
}

type Listener = () => void

let state: AuthState = { status: 'loading' }
const listeners = new Set<Listener>()

let started = false
let stopProfileWatch: Unsubscribe | null = null
/** Bumped whenever the watched account or profile changes; stale checks are dropped. */
let generation = 0
let pendingNotice: string | null = null
/** True once an account has been signed in on this page load. */
let hadSession = false

/** Carries the sign-in notice across the page reload that ends a session. */
const NOTICE_KEY = 'qauto-admin-notice'

function takeStoredNotice(): string | null {
  try {
    const notice = sessionStorage.getItem(NOTICE_KEY)
    sessionStorage.removeItem(NOTICE_KEY)
    return notice
  } catch {
    return null
  }
}

/**
 * Ends a session: shows the sign-in screen, then deletes the data Firestore
 * cached in this browser (asset lists, user profiles) so it does not stay
 * behind on a shared computer.
 */
async function endSession(notice: string | null): Promise<void> {
  setState({ status: 'signed-out', notice })
  try {
    if (notice !== null) sessionStorage.setItem(NOTICE_KEY, notice)
  } catch {
    // The notice is lost; the sign-out still happens.
  }
  try {
    await terminate(db)
    await clearIndexedDbPersistence(db)
  } catch (error) {
    // Another open tab still holds the cache; it clears it as it signs out.
    console.warn('Could not clear cached data on sign-out', error)
  }
  // A terminated Firestore instance cannot be reused: start a fresh page.
  window.location.replace('/login')
}

/** True once the first sign-in state is known (signed out, granted or denied). */
let settled = false

function setState(next: AuthState): void {
  state = next
  if (next.status !== 'loading' && next.status !== 'checking') settled = true
  for (const listener of [...listeners]) listener()
}

function displayNameFor(user: User, userDoc: DocData | null): string {
  const fromProfile = userDoc?.name ?? userDoc?.displayName
  if (typeof fromProfile === 'string' && fromProfile.trim() !== '')
    return fromProfile.trim()
  return user.displayName?.trim() || user.email || 'Administrator'
}

/**
 * What to do when the profile can no longer be read. For an account that was
 * let in, that nearly always means it was disabled while signed in: the rules
 * refuse a disabled account its own profile. Refreshing the sign-in tells the
 * two apart, because Firebase refuses to renew a disabled account.
 */
/** How long a sign-out made in another tab can take to reach this one. */
const OTHER_TAB_SIGN_OUT_MS = 2000

async function explainRefusal(user: User, run: number): Promise<void> {
  // A sign-out in another tab also makes the profile unreadable here, and
  // reaches this tab's Firebase Auth a moment later. Renewing the sign-in
  // before then would store it again and sign the other tab back in, so
  // wait for it first.
  await new Promise((resolve) => setTimeout(resolve, OTHER_TAB_SIGN_OUT_MS))
  if (run !== generation || auth.currentUser?.uid !== user.uid) return
  // Set first: when the renewal is refused, Firebase signs the account out
  // before this function hears about it, and the sign-in page needs to say why.
  pendingNotice = DISABLED_NOTICE
  try {
    await user.getIdToken(true)
  } catch (error) {
    const code = (error as { code?: unknown }).code
    if (code === 'auth/user-disabled' || code === 'auth/user-token-expired') {
      if (auth.currentUser?.uid === user.uid) await firebaseSignOut(auth)
      return
    }
  }
  // Still signed in, so it was something else (a profile that was never
  // set up, or the network).
  pendingNotice = null
  if (run !== generation) return
  setState({ status: 'denied', user, reason: 'error' })
}

async function evaluate(user: User, userDoc: DocData | null, run: number): Promise<void> {
  // Checked before anything else is read: once the profile says disabled,
  // the rules refuse this account every other document.
  if (isUserRecordDisabled(userDoc)) {
    pendingNotice = DISABLED_NOTICE
    await firebaseSignOut(auth)
    return
  }
  const [resolved, token] = await Promise.all([
    resolvePermissions(firestoreReader, user.uid, userDoc),
    user.getIdTokenResult(),
  ])
  if (run !== generation) return

  const decision = decideAccess({
    userDoc,
    resolved,
    adminClaim: token.claims.admin === true,
  })

  if (decision.outcome === 'disabled') {
    pendingNotice = DISABLED_NOTICE
    await firebaseSignOut(auth)
    return
  }
  if (decision.outcome === 'denied') {
    setState({ status: 'denied', user, reason: decision.reason })
    return
  }
  setState({
    status: 'granted',
    user,
    permissions: decision.permissions,
    rulesEnforced: decision.rulesEnforced,
    displayName: displayNameFor(user, userDoc),
  })
}

function watchProfile(user: User): void {
  stopProfileWatch?.()
  const run = ++generation

  stopProfileWatch = onSnapshot(
    doc(db, 'users', user.uid),
    (snap) => {
      if (run !== generation) return
      evaluate(user, snap.exists() ? snap.data() : null, run).catch((error: unknown) => {
        if (run !== generation) return
        console.error('Portal access check failed', error)
        void explainRefusal(user, run)
      })
    },
    (error) => {
      // The rules refuse the profile read for accounts that are disabled or
      // were never provisioned.
      if (run !== generation) return
      console.error('Portal access check failed', error)
      void explainRefusal(user, run)
    },
  )
}

function handleUser(user: User | null): void {
  stopProfileWatch?.()
  stopProfileWatch = null
  generation++

  if (user === null) {
    const notice = pendingNotice
    pendingNotice = null
    if (hadSession) {
      void endSession(notice)
      return
    }
    // No session on this page load. Clear anything a previous visit left in
    // the cache (a tab closed without signing out, a session that expired).
    clearIndexedDbPersistence(db).catch(() => undefined)
    setState({ status: 'signed-out', notice: notice ?? takeStoredNotice() })
    return
  }
  hadSession = true
  if (user.isAnonymous) {
    void firebaseSignOut(auth)
    return
  }
  setState({ status: 'checking', user })
  watchProfile(user)
}

export const authStore = {
  getState: (): AuthState => state,

  /**
   * False only during startup, while Firebase Auth restores a session and the
   * first access check runs. Stays true afterwards.
   */
  isSettled: (): boolean => settled,

  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },

  /** Starts listening to Firebase Auth. Call once at startup. */
  start: (): void => {
    if (started) return
    started = true
    onAuthStateChanged(auth, handleUser)
  },

  /** Signs out and clears this browser's cached data (see endSession). */
  signOut: async (): Promise<void> => {
    await firebaseSignOut(auth)
  },

  /**
   * Re-reads the profile and refreshes the ID token (so a changed `admin`
   * claim is picked up). The "Check again" button on the no-access screen.
   */
  recheck: async (): Promise<void> => {
    const current = state
    if (current.status !== 'denied' && current.status !== 'granted') return
    const { user } = current
    if (current.status === 'denied') setState({ status: 'checking', user })
    try {
      await user.getIdToken(true)
    } catch (error) {
      // A revoked session cannot refresh; Firebase Auth signs it out itself.
      console.warn('Token refresh failed during access re-check', error)
    }
    if (auth.currentUser?.uid === user.uid) watchProfile(user)
  },

  /** Clears the one-time notice shown on the sign-in page. */
  clearNotice: (): void => {
    if (state.status === 'signed-out' && state.notice !== null) {
      setState({ status: 'signed-out', notice: null })
    }
  },
}
