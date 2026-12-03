import { Loader2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/form-dialog'
import { FormField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/data/functions'
import { addReminder } from '@/data/item-activity'
import { localDay } from '@/lib/format'
import { useDialogBusy } from '@/lib/use-dialog-busy'

interface ReminderDialogProps {
  open: boolean
  itemId: string
  itemName: string
  onClose: () => void
}

/** Adds a reminder to an asset, as the Operator app's "Add Reminder" does. */
export function ReminderDialog({ open, itemId, itemName, onClose }: ReminderDialogProps) {
  return (
    <FormDialog open={open} onClose={onClose}>
      {open ? (
        <ReminderForm itemId={itemId} itemName={itemName} onClose={onClose} />
      ) : null}
    </FormDialog>
  )
}

function ReminderForm({ itemId, itemName, onClose }: Omit<ReminderDialogProps, 'open'>) {
  const [title, setTitle] = useState('')
  const [day, setDay] = useState('')
  const [notes, setNotes] = useState('')
  const [titleError, setTitleError] = useState<string | undefined>(undefined)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useDialogBusy(saving)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (title.trim() === '') {
      setTitleError('Say what the reminder is for.')
      document.getElementById('reminder-title')?.focus()
      return
    }
    setProblem(null)
    setSaving(true)
    try {
      await addReminder(itemId, { title, date: localDay(day), notes })
      toast.success('Reminder added.')
      onClose()
    } catch (error) {
      setProblem(describeError(error, 'Could not add the reminder. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add a reminder</DialogTitle>
        <DialogDescription>
          For {itemName}. It also shows on the asset in the Operator app.
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField htmlFor="reminder-title" label="Reminder" error={titleError}>
          <Input
            id="reminder-title"
            autoComplete="off"
            placeholder="Renew the insurance"
            aria-invalid={titleError ? true : undefined}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setTitleError(undefined)
            }}
          />
        </FormField>
        <FormField htmlFor="reminder-date" label="Date" optional>
          <Input
            id="reminder-date"
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </FormField>
        <FormField htmlFor="reminder-notes" label="Notes" optional>
          <Textarea
            id="reminder-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </FormField>

        {problem ? (
          <p
            role="alert"
            className="bg-danger-muted text-danger rounded-md px-3 py-2 text-sm"
          >
            {problem}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            Add reminder
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
