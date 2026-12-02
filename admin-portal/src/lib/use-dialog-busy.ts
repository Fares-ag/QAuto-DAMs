import { createContext, use, useEffect } from 'react'

/** How a form inside a `FormDialog` reports that a save is in flight. */
export const DialogBusyContext = createContext<(busy: boolean) => void>(() => undefined)

/**
 * Keeps the surrounding `FormDialog` open while `busy` is true: Escape, a
 * click outside and the close button do nothing until the save has finished,
 * so a write is never left running behind a dialog that looks dismissed.
 */
export function useDialogBusy(busy: boolean): void {
  const report = use(DialogBusyContext)
  useEffect(() => {
    report(busy)
    return () => report(false)
  }, [busy, report])
}
