import { Loader2Icon } from 'lucide-react'

/** Shown while the session is being restored or access is being checked. */
export function FullScreenSpinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-background flex min-h-svh flex-col items-center justify-center gap-4"
    >
      <img src="/qauto-logo.svg" alt="" className="size-10 dark:invert" />
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Loader2Icon className="size-4 animate-spin" aria-hidden />
        {label}
      </div>
    </div>
  )
}
