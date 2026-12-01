import { createContext, use, useSyncExternalStore } from 'react'

import { authStore, type AuthState } from './auth-store'

/** The current session state. Re-renders when it changes. */
export function useAuthState(): AuthState {
  return useSyncExternalStore(authStore.subscribe, authStore.getState)
}

export type AdminSession = Extract<AuthState, { status: 'granted' }>

/**
 * Provided by the authenticated layout, which only renders its children
 * while access is granted.
 */
export const AdminContext = createContext<AdminSession | null>(null)

/** The signed-in administrator. Only for components under the authenticated layout. */
export function useAdmin(): AdminSession {
  const session = use(AdminContext)
  if (session === null) {
    throw new Error('useAdmin() used outside the authenticated layout')
  }
  return session
}
