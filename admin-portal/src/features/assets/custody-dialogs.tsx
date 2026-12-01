import { Loader2Icon } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/form-field'
import { OptionSelect, type Option } from '@/components/option-select'
import { SignatureField, type SignatureHandle } from '@/components/signature-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { AssetError, checkInAsset, checkOutAsset, uploadSignature } from '@/data/assets'
import { describeError } from '@/data/functions'
import type { InventoryItem } from '@/data/schema/item'
import { parseTimestamp } from '@/data/schema/lenient'

const OTHER = '__other__'

interface CustodyDialogProps {
  open: boolean
  item: InventoryItem
  onClose: () => void
}

/** Hands the asset to someone: who, until when, with an optional signature. */
export function CheckOutDialog({
  open,
  item,
  onClose,
  staff,
}: CustodyDialogProps & { staff: readonly Option[] }) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        {open ? <CheckOutForm item={item} onClose={onClose} staff={staff} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function CheckOutForm({
  item,
  onClose,
  staff,
}: Omit<CustodyDialogProps, 'open'> & { staff: readonly Option[] }) {
  const [staffId, setStaffId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [dueBack, setDueBack] = useState('')
  const [notes, setNotes] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const signatureRef = useRef<SignatureHandle>(null)

  const typedName = staffId === OTHER
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const person = typedName
      ? name.trim()
      : (staff.find((option) => option.value === staffId)?.label ?? '')
    if (person === '') {
      setProblem('Say who is taking the asset.')
      return
    }
    const due = dueBack === '' ? null : parseTimestamp(dueBack)
    setProblem(null)
    setSaving(true)
    try {
      const signature = await signatureRef.current?.toBlob()
      const signatureUrl = signature
        ? await uploadSignature(item.id, 'signature', signature)
        : undefined
      await checkOutAsset(item.id, {
        staffId: typedName ? null : staffId,
        name: person,
        dueBack: due,
        notes,
        signatureUrl,
      })
      toast.success(`Checked out to ${person}.`)
      onClose()
    } catch (error) {
      setProblem(
        error instanceof AssetError
          ? error.message
          : describeError(error, 'Could not check the asset out. Try again.'),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Check out {item.name}</DialogTitle>
        <DialogDescription>
          Record who is taking it and when it is due back.
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField htmlFor="checkout-staff" label="Handed to">
          <OptionSelect
            id="checkout-staff"
            value={staffId}
            onChange={setStaffId}
            options={[
              ...staff,
              { value: OTHER, label: 'Someone not on the staff list…' },
            ]}
            placeholder="Choose a staff member"
          />
        </FormField>
        {typedName ? (
          <FormField htmlFor="checkout-name" label="Their name">
            <Input
              id="checkout-name"
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </FormField>
        ) : null}
        <FormField
          htmlFor="checkout-due"
          label="Due back"
          optional
          hint="Due at the end of that day. Leave empty for an open-ended check-out."
        >
          <Input
            id="checkout-due"
            type="date"
            value={dueBack}
            onChange={(event) => setDueBack(event.target.value)}
          />
        </FormField>
        <FormField htmlFor="checkout-notes" label="Notes" optional>
          <Textarea
            id="checkout-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </FormField>
        <SignatureField ref={signatureRef} label="Signature (optional)" />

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
            Check out
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

/** Takes the asset back. */
export function CheckInDialog({ open, item, onClose }: CustodyDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        {open ? <CheckInForm item={item} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function CheckInForm({ item, onClose }: Omit<CustodyDialogProps, 'open'>) {
  const [returnedBy, setReturnedBy] = useState(item.checkedOutToName ?? '')
  const [notes, setNotes] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const signatureRef = useRef<SignatureHandle>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setProblem(null)
    setSaving(true)
    try {
      const signature = await signatureRef.current?.toBlob()
      const signatureUrl = signature
        ? await uploadSignature(item.id, 'signature', signature)
        : undefined
      await checkInAsset(item.id, { returnedByName: returnedBy, notes, signatureUrl })
      toast.success(`${item.name} is checked in.`)
      onClose()
    } catch (error) {
      setProblem(
        error instanceof AssetError
          ? error.message
          : describeError(error, 'Could not check the asset in. Try again.'),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Check in {item.name}</DialogTitle>
        <DialogDescription>
          {item.checkedOutToName
            ? `Currently with ${item.checkedOutToName}.`
            : 'Record that it has been returned.'}
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField htmlFor="checkin-by" label="Returned by" optional>
          <Input
            id="checkin-by"
            autoComplete="off"
            value={returnedBy}
            onChange={(event) => setReturnedBy(event.target.value)}
          />
        </FormField>
        <FormField htmlFor="checkin-notes" label="Notes" optional>
          <Textarea
            id="checkin-notes"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </FormField>
        <SignatureField ref={signatureRef} label="Signature (optional)" />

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
            Check in
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
