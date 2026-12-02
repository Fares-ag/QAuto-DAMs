import { Loader2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'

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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/data/functions'
import { useDialogBusy } from '@/lib/use-dialog-busy'

export type RecordValues = Record<string, string | boolean>

export interface RecordField {
  key: string
  label: string
  type: 'text' | 'textarea' | 'switch'
  optional?: boolean
  hint?: string
}

interface RecordDialogProps {
  open: boolean
  /** Changes when a different record is opened, so the form starts fresh. */
  formKey: string
  title: string
  description?: string
  fields: readonly RecordField[]
  initial: RecordValues
  submitLabel: string
  /** A message when the values cannot be saved, or null. */
  validate: (values: RecordValues) => string | null
  onSave: (values: RecordValues) => Promise<void>
  onClose: () => void
}

/** A small add/edit form for the simple organisation records. */
export function RecordDialog(props: RecordDialogProps) {
  return (
    <FormDialog open={props.open} onClose={props.onClose}>
      <RecordForm key={props.formKey} {...props} />
    </FormDialog>
  )
}

function RecordForm({
  title,
  description,
  fields,
  initial,
  submitLabel,
  validate,
  onSave,
  onClose,
}: RecordDialogProps) {
  const [values, setValues] = useState<RecordValues>(initial)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useDialogBusy(saving)

  const set = (key: string, value: string | boolean) =>
    setValues((current) => ({ ...current, [key]: value }))

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const refusal = validate(values)
    setProblem(refusal)
    if (refusal !== null) return
    setSaving(true)
    try {
      await onSave(values)
      onClose()
    } catch (error) {
      setProblem(describeError(error, 'Could not save. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>

      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        {fields.map((field) => {
          const id = `record-${field.key}`
          const value = values[field.key]

          if (field.type === 'switch') {
            return (
              <label
                key={field.key}
                htmlFor={id}
                className="flex cursor-pointer items-start justify-between gap-4 rounded-md border p-3"
              >
                <span>
                  <span className="block text-sm font-medium">{field.label}</span>
                  {field.hint ? (
                    <span className="text-muted-foreground block text-xs">
                      {field.hint}
                    </span>
                  ) : null}
                </span>
                <Switch
                  id={id}
                  checked={value === true}
                  onCheckedChange={(checked) => set(field.key, checked)}
                />
              </label>
            )
          }

          const text = typeof value === 'string' ? value : ''
          return (
            <FormField
              key={field.key}
              htmlFor={id}
              label={field.label}
              optional={field.optional}
              hint={field.hint}
            >
              {field.type === 'textarea' ? (
                <Textarea
                  id={id}
                  rows={2}
                  value={text}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              ) : (
                <Input
                  id={id}
                  autoComplete="off"
                  value={text}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              )}
            </FormField>
          )
        })}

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
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
