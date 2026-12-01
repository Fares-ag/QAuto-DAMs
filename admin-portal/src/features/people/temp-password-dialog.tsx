import { CheckIcon, CopyIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export interface CreatedAccount {
  displayName: string
  email: string
  /** Null when the administrator chose the password themselves. */
  temporaryPassword: string | null
}

/**
 * Shown once after an account is created. The temporary password is not
 * stored anywhere the portal can read it back, so this is the only chance to
 * pass it on.
 */
export function TempPasswordDialog({
  open,
  account,
  onClose,
}: {
  open: boolean
  /** The account just created (kept while the dialog closes). */
  account: CreatedAccount | null
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)

  const copy = async (password: string) => {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      toast.error('Could not copy. Select the password and copy it by hand.')
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setCopied(false)
          onClose()
        }
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Account created</DialogTitle>
          <DialogDescription>
            {account?.displayName} can now sign in as{' '}
            <span className="text-foreground font-medium">{account?.email}</span>.
          </DialogDescription>
        </DialogHeader>

        {account?.temporaryPassword ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Temporary password</p>
            <div className="bg-muted flex items-center gap-2 rounded-md border p-2 pl-3">
              <code
                data-testid="temporary-password"
                className="min-w-0 flex-1 font-mono text-sm break-all select-all"
              >
                {account.temporaryPassword}
              </code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy(account.temporaryPassword ?? '')}
              >
                {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              This is shown once. Pass it on now; it cannot be looked up later. If it is
              lost, use “Send password reset email” on the user.
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            They sign in with the password you set.
          </p>
        )}

        <DialogFooter>
          <Button
            onClick={() => {
              setCopied(false)
              onClose()
            }}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
