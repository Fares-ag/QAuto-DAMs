import { useNavigate } from '@tanstack/react-router'
import {
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  SearchIcon,
  SunIcon,
  TriangleAlertIcon,
  WifiOffIcon,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { authStore } from '@/auth/auth-store'
import { useAdmin } from '@/auth/use-auth'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { backendLabel } from '@/lib/env'
import { useTheme } from '@/lib/theme'
import { useOnline } from '@/lib/use-online'

import { CommandPalette } from './command-palette'
import { SidebarBrand, SidebarNav } from './sidebar'

/** The palette shortcut as this machine's keyboard spells it. */
const SEARCH_SHORTCUT = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '')
  ? '⌘ K'
  : 'Ctrl K'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters =
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  return letters.toUpperCase() || '?'
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const isDark = theme === 'dark'
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {isDark ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}

function AccountMenu() {
  const admin = useAdmin()
  const navigate = useNavigate()

  const signOut = async () => {
    try {
      await authStore.signOut()
      await navigate({ to: '/login' })
    } catch (error) {
      console.error('Sign out failed', error)
      toast.error('Could not sign out. Try again.')
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="bg-primary text-primary-foreground focus-visible:ring-ring/50 flex size-8 items-center justify-center rounded-full text-xs font-bold outline-none focus-visible:ring-[3px]"
        >
          {initials(admin.displayName)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate text-sm font-semibold">{admin.displayName}</span>
          <span className="text-muted-foreground truncate text-xs font-normal">
            {admin.user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOutIcon aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Shown when the account was admitted through a role lookup the security
 * rules do not honour (see AccessDecision.rulesEnforced).
 */
/**
 * A save made without a connection waits for the server, so its button
 * stays busy. This says why, instead of leaving a spinner unexplained.
 */
function OfflineBanner() {
  return (
    <div
      role="status"
      className="bg-warning-muted text-warning flex items-center gap-x-3 border-b px-4 py-2 text-sm lg:px-6"
    >
      <WifiOffIcon className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">You are offline.</span> What you see may be out of
        date, and anything you save waits until the connection is back. Keep this tab open
        until it is.
      </p>
    </div>
  )
}

function LegacyAccessBanner() {
  const [checking, setChecking] = useState(false)
  return (
    <div
      role="status"
      className="bg-warning-muted text-warning flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm lg:px-6"
    >
      <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">
          You can browse, but changes will be refused.
        </span>{' '}
        Your profile is missing its permissions list. Ask another administrator to
        re-apply your role, then check again.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={checking}
        onClick={() => {
          setChecking(true)
          void authStore.recheck().finally(() => setChecking(false))
        }}
      >
        Check again
      </Button>
    </div>
  )
}

/** Sidebar, top bar and the page area for every signed-in screen. */
export function AppShell({ children }: { children: ReactNode }) {
  const admin = useAdmin()
  const online = useOnline()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="flex h-svh">
      <aside className="bg-sidebar hidden w-60 shrink-0 flex-col border-r lg:flex">
        <SidebarBrand />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SidebarNav />
        </div>
      </aside>

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" className="bg-sidebar w-64 gap-0 p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Portal sections</SheetDescription>
          <SidebarBrand />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <SidebarNav onNavigate={() => setDrawerOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-card flex h-14 shrink-0 items-center gap-2 border-b px-4 lg:px-6">
          <Button
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
          >
            <MenuIcon />
          </Button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="bg-muted text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex h-9 w-full max-w-sm items-center gap-2 rounded-md border px-3 text-sm outline-none focus-visible:ring-[3px]"
          >
            <SearchIcon className="size-4 shrink-0" aria-hidden />
            <span className="flex-1 truncate text-left">Search assets…</span>
            <kbd className="bg-background hidden rounded border px-1.5 py-0.5 font-sans text-[10px] font-semibold sm:inline">
              {SEARCH_SHORTCUT}
            </kbd>
          </button>

          <div className="flex-1" />

          {backendLabel ? (
            <span
              className="border-warning/40 bg-warning-muted text-warning hidden rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:inline"
              title="Which Firebase backend this build is connected to"
            >
              {backendLabel}
            </span>
          ) : null}
          <ThemeToggle />
          <AccountMenu />
        </header>

        {online ? null : <OfflineBanner />}
        {admin.rulesEnforced ? null : <LegacyAccessBanner />}

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 lg:p-6">
            {children}
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}
