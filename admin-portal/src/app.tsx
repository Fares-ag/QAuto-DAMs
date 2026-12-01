import { RouterProvider } from '@tanstack/react-router'
import { useSyncExternalStore } from 'react'

import { authStore } from '@/auth/auth-store'
import { FullScreenSpinner } from '@/components/full-screen-spinner'

import { router } from './router'

export function App() {
  // Hold the router back until Firebase Auth has restored (or ruled out) a
  // session, so guards never redirect a signed-in admin to the sign-in page.
  const settled = useSyncExternalStore(authStore.subscribe, authStore.isSettled)
  if (!settled) return <FullScreenSpinner />
  return <RouterProvider router={router} />
}
