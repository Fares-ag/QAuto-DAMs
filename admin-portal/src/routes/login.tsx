import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { FirebaseError } from 'firebase/app'
import { sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth'
import { EyeIcon, EyeOffIcon, Loader2Icon } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { z } from 'zod'

import { authStore, DISABLED_NOTICE } from '@/auth/auth-store'
import { useAuthState } from '@/auth/use-auth'
import { FullScreenSpinner } from '@/components/full-screen-spinner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { auth } from '@/lib/firebase'
import { safeRedirectTarget } from '@/lib/safe-redirect'

const searchSchema = z.object({
  /** Where the visitor was heading before being asked to sign in. */
  redirect: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/login')({
  validateSearch: searchSchema,
  beforeLoad: () => {
    if (authStore.getState().status === 'denied') throw redirect({ to: '/no-access' })
  },
  component: LoginPage,
})

/**
 * One message for every wrong-credentials case, so the form cannot be used
 * to find out which email addresses have accounts.
 */
function signInErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/user-not-found':
      case 'auth/wrong-password':
        return 'Incorrect email or password.'
      case 'auth/invalid-email':
        return 'Enter a valid email address.'
      case 'auth/user-disabled':
        return DISABLED_NOTICE
      case 'auth/too-many-requests':
        return 'Too many attempts. Wait a few minutes, or reset your password.'
      case 'auth/network-request-failed':
        return 'Could not reach the server. Check your connection and try again.'
    }
  }
  return 'Sign in failed. Try again.'
}

function LoginPage() {
  const router = useRouter()
  const search = Route.useSearch()
  const state = useAuthState()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const granted = state.status === 'granted'
  const target = safeRedirectTarget(search.redirect)

  // Access granted (just now, or already signed in): go where they were heading.
  useEffect(() => {
    if (granted) router.history.replace(target)
  }, [granted, router, target])

  if (granted) return <FullScreenSpinner />

  const checking = state.status === 'checking'
  const busy = submitting || checking
  const notice = state.status === 'signed-out' ? state.notice : null

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setInfo(null)
    authStore.clearNotice()
    setSubmitting(true)
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
      // The auth store takes over from here: it checks the profile and either
      // grants access (effect above) or routes to the no-access page.
    } catch (caught) {
      setError(signInErrorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  // Emails a reset link. The message is the same whether or not the address
  // has an account, so it cannot be used to probe for users either.
  const onForgotPassword = async () => {
    setError(null)
    setInfo(null)
    const address = email.trim()
    if (address === '' || !address.includes('@')) {
      setError('Enter your email above, then choose "Forgot password?".')
      return
    }
    try {
      await sendPasswordResetEmail(auth, address)
    } catch (caught) {
      if (caught instanceof FirebaseError && caught.code === 'auth/invalid-email') {
        setError('Enter a valid email address.')
        return
      }
      console.warn('Password reset request failed', caught)
    }
    setInfo(
      `If an account exists for ${address}, a password reset link has been sent to it.`,
    )
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-[#0a0a0a] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <img
          src="/login-pattern.svg"
          alt=""
          className="pointer-events-none absolute inset-0 size-full object-cover opacity-30"
        />
        <img
          src="/qauto-word-white.svg"
          alt="Q-Auto"
          className="relative h-8 w-auto self-start"
        />
        <div className="relative max-w-md">
          <p className="text-4xl leading-tight font-extrabold tracking-tight">
            Asset management, under control.
          </p>
          <p className="mt-4 text-sm text-white/70">
            Users, roles, assets, approvals and reports for the Q-Auto inventory.
          </p>
        </div>
        <p className="relative text-xs text-white/50">Administrators only</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <img
            src="/qauto-logo.svg"
            alt=""
            className="mb-6 size-10 lg:hidden dark:invert"
          />
          <h1 className="text-2xl font-bold">Sign in</h1>
          <p className="text-muted-foreground mt-1 text-sm">Q-Auto Admin portal</p>

          {notice ? (
            <p
              role="alert"
              className="bg-danger-muted text-danger mt-6 rounded-md px-3 py-2 text-sm font-medium"
            >
              {notice}
            </p>
          ) : null}

          <form
            onSubmit={(event) => void onSubmit(event)}
            className="mt-6 flex flex-col gap-4"
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                autoFocus
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button
                  type="button"
                  onClick={() => void onForgotPassword()}
                  disabled={busy}
                  className="text-muted-foreground hover:text-foreground text-xs font-medium underline-offset-4 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-0 flex w-10 items-center justify-center"
                >
                  {showPassword ? (
                    <EyeOffIcon className="size-4" aria-hidden />
                  ) : (
                    <EyeIcon className="size-4" aria-hidden />
                  )}
                </button>
              </div>
            </div>

            {error ? (
              <p role="alert" className="text-danger text-sm font-medium">
                {error}
              </p>
            ) : null}
            {info ? (
              <p role="status" className="text-muted-foreground text-sm">
                {info}
              </p>
            ) : null}

            <Button
              type="submit"
              size="lg"
              disabled={busy || email === '' || password === ''}
            >
              {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
              {checking ? 'Checking access…' : submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
