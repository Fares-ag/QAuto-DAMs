import { useState, type ReactNode } from 'react'

import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DialogBusyContext } from '@/lib/use-dialog-busy'

/**
 * A dialog that holds a form. The form calls `useDialogBusy(saving)`; while
 * it is saving, the dialog cannot be dismissed.
 */
export function FormDialog({
  open,
  onClose,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <DialogContent className={className} showCloseButton={!busy}>
        <DialogBusyContext value={setBusy}>{children}</DialogBusyContext>
      </DialogContent>
    </Dialog>
  )
}
