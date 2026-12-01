import { createFileRoute, redirect } from '@tanstack/react-router'
import { Loader2Icon, LockIcon, LogOutIcon } from 'lucide-react'

import { authStore } from '@/auth/auth-store'
import { useAuthState } from '@/auth/use-auth'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/no-access')({
  beforeLoad: () => {
    const { status } = authStore.getState()
    if (status === 'granted') throw redirect({ to: '/' })
    if (status === 'signed-out' || status === 'loading') throw redirect({ to: '/login' })
  },
  component: NoAccessPage,
})

/** Signed in, but not an administrator (or the account could not be verified). */
function NoAccessPage() {
  const state = useAuthState()
  const checking = state.status === 'checking'
  const email =
    state.status === 'denied' || state.status === 'checking' ? state.user.email : null
  const couldNotVerify = state.status === 'denied' && state.reason === 'error'

  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <div className="bg-danger-muted text-danger flex size-14 items-center justify-center rounded-full">
          <LockIcon className="size-6" aria-hidden />
        </div>
        <h1 className="mt-4 text-xl font-bold">No access to the Admin portal</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          {couldNotVerify
            ? `We could not verify access for ${email ?? 'this account'}. It may have been disabled, or it has not been set up yet.`
            : `${email ?? 'This account'} is not set up for this portal.`}{' '}
          Sign in with a different account, or ask an administrator to grant access.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Button onClick={() => void authStore.signOut()}>
            <LogOutIcon aria-hidden />
            Sign out
          </Button>
          <Button
            variant="outline"
            disabled={checking}
            onClick={() => void authStore.recheck()}
          >
            {checking ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            Check again
          </Button>
        </div>
      </div>
    </div>
  )
}
