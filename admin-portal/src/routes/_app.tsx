import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { authStore } from '@/auth/auth-store'
import { AdminContext, useAuthState } from '@/auth/use-auth'
import { AppShell } from '@/components/app-shell/app-shell'
import { FullScreenSpinner } from '@/components/full-screen-spinner'

/**
 * Every signed-in page sits under this layout. Its guard is a convenience
 * (it keeps non-admins out of the UI); Firestore and Storage rules are what
 * actually protect the data.
 */
export const Route = createFileRoute('/_app')({
  beforeLoad: ({ location }) => {
    const { status } = authStore.getState()
    if (status === 'granted') return
    if (status === 'denied') throw redirect({ to: '/no-access' })
    throw redirect({
      to: '/login',
      search: location.href === '/' ? {} : { redirect: location.href },
    })
  },
  component: AppLayout,
})

function AppLayout() {
  const state = useAuthState()
  // Access was just lost (sign-out, account disabled); the guard above is
  // about to redirect. Render nothing that needs the session.
  if (state.status !== 'granted') return <FullScreenSpinner />

  return (
    <AdminContext value={state}>
      <AppShell>
        <Outlet />
      </AppShell>
    </AdminContext>
  )
}
