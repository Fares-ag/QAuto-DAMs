import { Link, type ErrorComponentProps } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'

/** Shown when a page throws while rendering. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  console.error('Page failed to render', error)
  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-bold">This page hit a problem</h1>
      <p className="text-muted-foreground max-w-md text-sm">
        Nothing was changed. Try again; if it keeps happening, reload the portal.
      </p>
      <div className="mt-2 flex gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    </div>
  )
}

export function NotFound() {
  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-bold">Page not found</h1>
      <p className="text-muted-foreground max-w-md text-sm">
        That address does not match any page in the Admin portal.
      </p>
      <Button asChild className="mt-2">
        <Link to="/">Go to the dashboard</Link>
      </Button>
    </div>
  )
}
