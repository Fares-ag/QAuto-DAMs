/**
 * Light / dark theme. The choice is kept in localStorage and applied as a
 * `dark` class on <html>, which the tokens in index.css key off.
 *
 * The default is light, like the Flutter apps.
 */
import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'qauto-admin-theme'

function readStored(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    // Storage can be blocked (private mode, strict settings).
    return 'light'
  }
}

let current: Theme = readStored()
const listeners = new Set<() => void>()

function apply(): void {
  const root = document.documentElement
  root.classList.toggle('dark', current === 'dark')
  root.style.colorScheme = current
}

apply()

export function setTheme(theme: Theme): void {
  if (theme === current) return
  current = theme
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Not persisted; still applies for this visit.
  }
  apply()
  for (const listener of [...listeners]) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const getSnapshot = () => current

export function useTheme(): { theme: Theme; setTheme: (theme: Theme) => void } {
  const theme = useSyncExternalStore(subscribe, getSnapshot)
  return { theme, setTheme }
}
