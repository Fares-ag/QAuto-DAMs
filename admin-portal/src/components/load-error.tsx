import { TriangleAlertIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'

/** A collection failed to load. Offers a retry instead of a blank page. */
export function LoadError({
  what,
  message,
  onRetry,
}: {
  what: string
  message?: string
  onRetry?: () => void
}) {
  return (
    <div
      role="alert"
      className="bg-danger-muted text-danger flex flex-wrap items-center gap-3 rounded-lg px-4 py-3 text-sm"
    >
      <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Could not load {what}.</p>
        {message ? <p className="opacity-80">{message}</p> : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  )
}
