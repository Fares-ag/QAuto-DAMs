import { Loader2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/form-dialog'
import { FormField } from '@/components/form-field'
import { OptionSelect, type Option } from '@/components/option-select'
import { Button } from '@/components/ui/button'
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { bulkAssign } from '@/data/assets'
import { describeError } from '@/data/functions'
import { plural } from '@/lib/format'
import { useDialogBusy } from '@/lib/use-dialog-busy'

const UNASSIGN = '__unassign__'

interface BulkAssignDialogProps {
  open: boolean
  itemIds: readonly string[]
  departments: readonly Option[]
  staff: readonly Option[]
  onClose: () => void
  onDone: () => void
}

/** Moves the selected assets to a department and/or a person in one go. */
export function BulkAssignDialog(props: BulkAssignDialogProps) {
  return (
    <FormDialog open={props.open} onClose={props.onClose}>
      {props.open ? <BulkAssignForm {...props} /> : null}
    </FormDialog>
  )
}

function BulkAssignForm({
  itemIds,
  departments,
  staff,
  onClose,
  onDone,
}: BulkAssignDialogProps) {
  const [departmentId, setDepartmentId] = useState<string | null>(null)
  const [assignee, setAssignee] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useDialogBusy(saving)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (departmentId === null && assignee === null) {
      setProblem('Choose a department, a person, or both.')
      return
    }
    setProblem(null)
    setSaving(true)
    try {
      await bulkAssign(itemIds, {
        ...(departmentId === null ? {} : { departmentId }),
        ...(assignee === null
          ? {}
          : { assignedTo: assignee === UNASSIGN ? null : assignee }),
      })
      toast.success(`Updated ${plural(itemIds.length, 'asset', 'assets')}.`)
      onDone()
      onClose()
    } catch (error) {
      setProblem(describeError(error, 'Could not update the assets. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Assign {plural(itemIds.length, 'asset', 'assets')}</DialogTitle>
        <DialogDescription>
          Leave a field on “No change” to keep what each asset has now.
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField htmlFor="bulk-department" label="Department">
          <OptionSelect
            id="bulk-department"
            value={departmentId}
            onChange={setDepartmentId}
            options={departments}
            noneLabel="No change"
          />
        </FormField>
        <FormField htmlFor="bulk-assignee" label="Assigned to">
          <OptionSelect
            id="bulk-assignee"
            value={assignee}
            onChange={setAssignee}
            options={[{ value: UNASSIGN, label: 'Nobody (unassign)' }, ...staff]}
            noneLabel="No change"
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
            Apply
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
