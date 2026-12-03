import { useQuery } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { doc, getDoc } from 'firebase/firestore'
import { Loader2Icon, WandSparklesIcon } from 'lucide-react'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  AssetError,
  assetIdInUse,
  createAsset,
  updateAsset,
  uploadSignature,
} from '@/data/assets'
import {
  useCategories,
  useDepartments,
  useItems,
  useLocations,
  useStaff,
} from '@/data/collections'
import { describeError } from '@/data/functions'
import { resolveRef, type Named } from '@/data/resolve'
import type { InventoryItem } from '@/data/schema/item'
import { parseAssetCounter } from '@/data/schema/system'
import { suggestNextAssetId } from '@/lib/asset-id'
import { db } from '@/lib/firebase'
import {
  ALL_STATUSES,
  CREATABLE_STATUSES,
  isKnownStatus,
  normalizeStatus,
  statusLabel,
} from '@/lib/item-status'

import {
  ASSET_CLASS_PRESETS,
  ASSET_FIELDS,
  ASSET_SECTIONS,
  assetChanges,
  assetFormIssue,
  type AssetFormIssue,
  initialAssetValues,
  type AssetField,
  type AssetFormValue,
  type AssetFormValues,
} from './fields'

async function loadCounter() {
  const snapshot = await getDoc(doc(db, 'assetCounter', 'default'))
  return parseAssetCounter('default', snapshot.exists() ? snapshot.data() : {})
}

/** Options for a reference field, keeping a stored value that matches nothing. */
function refOptions(
  list: readonly (Named & { isActive?: boolean })[],
  current: string,
): Option[] {
  const options = list
    .filter((entry) => entry.isActive !== false || entry.id === current)
    .map((entry) => ({ value: entry.id, label: entry.name }))
    .sort((a, b) => a.label.localeCompare(b.label))
  if (current !== '' && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: `${current} (not found)` })
  }
  return options
}

interface AssetFormProps {
  /** The asset to edit, or null to add one. */
  item: InventoryItem | null
  onSaved: (itemId: string) => void
  onCancel: () => void
}

/** The add / edit form for an asset. One form, sections from ASSET_FIELDS. */
export function AssetForm({ item: liveItem, onSaved, onCancel }: AssetFormProps) {
  // The asset as it was when the form opened. The list keeps updating live;
  // comparing against that would write this form's stale values back over a
  // field somebody else changed in the meantime.
  const [item] = useState(liveItem)
  const items = useItems()
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()
  const staff = useStaff()
  const staffNames = useMemo(
    () => staff.data.map((member) => ({ ...member, name: member.displayName })),
    [staff.data],
  )

  const [values, setValues] = useState<AssetFormValues>(() => {
    const initial = initialAssetValues(item)
    if (item !== null) {
      // A reference stored as a name ("fleet") is shown as the record it
      // means, so saving the form repairs it to the record's id.
      const repair = (key: string, list: readonly Named[]) => {
        const stored = initial[key]
        if (typeof stored === 'string')
          initial[key] = resolveRef(list, stored)?.id ?? stored
      }
      repair('departmentId', departments.data)
      repair('categoryId', categories.data)
      repair('locationId', locations.data)
      const status = normalizeStatus(item.status)
      if (isKnownStatus(status)) initial.status = status
    }
    return initial
  })
  // What the form showed when it opened, to tell whether anything was typed.
  const [opened] = useState(() => JSON.stringify(values))
  const dirty = JSON.stringify(values) !== opened
  // Set just before the form navigates away itself (saved, or Cancel).
  const leaving = useRef(false)
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !leaving.current,
    enableBeforeUnload: () => dirty && !leaving.current,
    withResolver: true,
  })
  const [problem, setProblem] = useState<string | null>(null)
  // A problem with one field: shown at that field, which is also focused.
  const [fieldIssue, setFieldIssue] = useState<AssetFormIssue | null>(null)
  const [saving, setSaving] = useState(false)
  const [signing, setSigning] = useState(false)
  const [hasSignature, setHasSignature] = useState(false)
  const signatureRef = useRef<SignatureHandle>(null)

  const counter = useQuery({
    queryKey: ['assetCounter', 'default'],
    queryFn: loadCounter,
    enabled: item === null,
  })
  const suggestion = useMemo(() => {
    if (item !== null || items.status !== 'ready' || !counter.data) return null
    return suggestNextAssetId({
      assetIds: items.data.map((entry) => entry.assetId),
      counterPrefix: counter.data.prefix,
      counterCurrentValue: counter.data.currentValue,
    })
  }, [item, items.status, items.data, counter.data])

  const set = (key: string, value: AssetFormValue) => {
    setValues((current) => ({ ...current, [key]: value }))
    setFieldIssue((current) => (current?.key === key ? null : current))
  }
  const pointAt = (issue: AssetFormIssue) => {
    setProblem(null)
    setFieldIssue(issue)
    // After the message has rendered, so the field is not pushed away again.
    requestAnimationFrame(() => {
      const control = document.getElementById(`asset-${issue.key}`)
      control?.focus({ preventScroll: true })
      control?.scrollIntoView({ block: 'center' })
    })
  }
  const text = (key: string) => {
    const value = values[key]
    return typeof value === 'string' ? value : ''
  }

  const applyClassPreset = (name: string | null) => {
    if (name === null) return
    const preset = ASSET_CLASS_PRESETS[name]
    if (!preset) return
    setValues((current) => ({
      ...current,
      assetClassDesc: name,
      coCd: preset.coCd,
      sapClass: preset.sapClass,
      apcAccount: preset.apcAccount,
    }))
  }

  const save = async (signatureUrl?: string) => {
    setSaving(true)
    try {
      if (item === null) {
        const id = await createAsset(values)
        toast.success(`Added ${text('name').trim()}.`)
        leaving.current = true
        onSaved(id)
      } else {
        const changed = await updateAsset(item, values, signatureUrl)
        toast.success(changed ? `Saved ${text('name').trim()}.` : 'Nothing was changed.')
        leaving.current = true
        onSaved(item.id)
      }
    } catch (error) {
      setProblem(
        error instanceof AssetError
          ? error.message
          : describeError(error, 'Could not save the asset. Try again.'),
      )
    } finally {
      setSaving(false)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const issue = assetFormIssue(values)
    if (issue !== null) {
      pointAt(issue)
      return
    }
    setProblem(null)
    setFieldIssue(null)

    const duplicate = items.data.find(
      (other) =>
        other.id !== item?.id &&
        other.assetId.trim().toLowerCase() === text('assetId').trim().toLowerCase(),
    )
    if (duplicate) {
      pointAt({
        key: 'assetId',
        message: `Asset ID “${duplicate.assetId}” is already used by ${duplicate.name}.`,
      })
      return
    }

    // Changing a finance field on an existing asset needs a signature.
    if (item !== null) {
      const changes = assetChanges(item, values)
      if (changes.finance) {
        // Signatures cannot be deleted once uploaded, so everything that can
        // refuse the save is checked before one is asked for.
        if (changes.updates.assetId !== undefined) {
          setSaving(true)
          try {
            if (await assetIdInUse(text('assetId').trim(), item.id)) {
              pointAt({
                key: 'assetId',
                message: `Asset ID “${text('assetId').trim()}” is already in use.`,
              })
              return
            }
          } catch (error) {
            setProblem(describeError(error, 'Could not check the asset ID. Try again.'))
            return
          } finally {
            setSaving(false)
          }
        }
        setHasSignature(false)
        setSigning(true)
        return
      }
    }
    void save()
  }

  const confirmSignature = async () => {
    if (item === null) return
    const blob = await signatureRef.current?.toBlob()
    if (!blob) return
    setSigning(false)
    setSaving(true)
    try {
      const url = await uploadSignature(item.id, 'finance_edit', blob)
      await save(url)
    } catch (error) {
      setProblem(describeError(error, 'Could not save the signature. Try again.'))
      setSaving(false)
    }
  }

  const renderControl = (field: AssetField) => {
    const id = `asset-${field.key}`
    const invalid = fieldIssue?.key === field.key ? true : undefined
    switch (field.type) {
      case 'textarea':
        return (
          <Textarea
            id={id}
            aria-invalid={invalid}
            rows={2}
            value={text(field.key)}
            onChange={(event) => set(field.key, event.target.value)}
          />
        )
      case 'date':
      case 'isoDate':
        return (
          <Input
            id={id}
            aria-invalid={invalid}
            type="date"
            value={text(field.key)}
            onChange={(event) => set(field.key, event.target.value)}
          />
        )
      case 'int':
      case 'number':
        return (
          <Input
            id={id}
            aria-invalid={invalid}
            inputMode="decimal"
            autoComplete="off"
            value={text(field.key)}
            onChange={(event) => set(field.key, event.target.value)}
          />
        )
      case 'status': {
        const current = text(field.key)
        const allowed = item === null ? CREATABLE_STATUSES : ALL_STATUSES
        const options: Option[] = allowed.map((status) => ({
          value: status,
          label: statusLabel(status),
        }))
        if (current !== '' && !options.some((option) => option.value === current)) {
          options.unshift({ value: current, label: `${current} (not a status)` })
        }
        return (
          <OptionSelect
            id={id}
            value={current === '' ? null : current}
            onChange={(value) => set(field.key, value ?? '')}
            options={options}
            invalid={invalid}
            placeholder="Choose a status"
          />
        )
      }
      case 'category':
      case 'department':
      case 'location':
      case 'staff': {
        const list =
          field.type === 'category'
            ? categories.data
            : field.type === 'department'
              ? departments.data
              : field.type === 'location'
                ? locations.data
                : staffNames
        const current = text(field.key)
        return (
          <OptionSelect
            id={id}
            value={current === '' ? null : current}
            onChange={(value) => set(field.key, value ?? '')}
            options={refOptions(list, current)}
            invalid={invalid}
            placeholder={
              field.required ? `Choose a ${field.label.toLowerCase()}` : undefined
            }
            noneLabel={
              field.required ? undefined : field.type === 'staff' ? 'Unassigned' : 'None'
            }
          />
        )
      }
      default:
        return (
          <Input
            id={id}
            aria-invalid={invalid}
            autoComplete="off"
            value={text(field.key)}
            onChange={(event) => set(field.key, event.target.value)}
          />
        )
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-6"
      noValidate
    >
      {ASSET_SECTIONS.map((section) => (
        <fieldset
          key={section}
          className="bg-card rounded-xl border p-5 shadow-(--shadow-card)"
        >
          <legend className="float-left mb-4 w-full text-base font-semibold">
            {section}
          </legend>
          <div className="clear-both grid gap-4 md:grid-cols-2">
            {section === 'Purchase and finance' ? (
              <div className="md:col-span-2">
                <FormField
                  htmlFor="asset-class-preset"
                  label="Standard asset class"
                  optional
                  hint="Fills the asset class and its company code, SAP class and APC account."
                >
                  <OptionSelect
                    id="asset-class-preset"
                    value={
                      text('assetClassDesc') in ASSET_CLASS_PRESETS
                        ? text('assetClassDesc')
                        : null
                    }
                    onChange={applyClassPreset}
                    options={Object.keys(ASSET_CLASS_PRESETS).map((name) => ({
                      value: name,
                      label: name,
                    }))}
                    placeholder="Choose a class"
                  />
                </FormField>
              </div>
            ) : null}

            {ASSET_FIELDS.filter((field) => field.section === section).map((field) => {
              const id = `asset-${field.key}`
              if (field.type === 'bool') {
                return (
                  <label
                    key={field.key}
                    htmlFor={id}
                    className="flex cursor-pointer items-start justify-between gap-4 rounded-md border p-3 md:col-span-2"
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
                      checked={values[field.key] === true}
                      onCheckedChange={(checked) => set(field.key, checked)}
                    />
                  </label>
                )
              }
              const wide = field.type === 'textarea'
              return (
                <div key={field.key} className={wide ? 'md:col-span-2' : undefined}>
                  <FormField
                    htmlFor={id}
                    label={field.label}
                    optional={!field.required}
                    hint={field.hint}
                    error={fieldIssue?.key === field.key ? fieldIssue.message : undefined}
                  >
                    {renderControl(field)}
                  </FormField>
                  {field.key === 'assetId' &&
                  suggestion &&
                  text('assetId') !== suggestion.id ? (
                    <button
                      type="button"
                      onClick={() => set('assetId', suggestion.id)}
                      className="text-muted-foreground hover:text-foreground mt-1.5 flex items-center gap-1.5 text-xs font-medium"
                      title={suggestion.patternNote}
                    >
                      <WandSparklesIcon className="size-3.5" aria-hidden />
                      Use the next ID: {suggestion.id}
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </fieldset>
      ))}

      {problem ? (
        <p
          role="alert"
          className="bg-danger-muted text-danger rounded-md px-3 py-2 text-sm"
        >
          {problem}
        </p>
      ) : null}

      <div className="bg-background/95 sticky bottom-0 -mx-4 flex justify-end gap-2 border-t px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            leaving.current = true
            onCancel()
          }}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {item === null ? 'Add asset' : 'Save changes'}
        </Button>
      </div>

      <ConfirmDialog
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => (open ? undefined : blocker.reset?.())}
        title="Leave without saving?"
        description="The changes you made on this form have not been saved."
        confirmLabel="Leave"
        destructive
        onConfirm={() => {
          blocker.proceed?.()
          return Promise.resolve()
        }}
      />

      <Dialog
        open={signing}
        onOpenChange={(open) => (open ? undefined : setSigning(false))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign the finance change</DialogTitle>
            <DialogDescription>
              You changed a financial field. Changes to financial fields are recorded with
              a signature.
            </DialogDescription>
          </DialogHeader>
          <SignatureField ref={signatureRef} onChange={setHasSignature} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSigning(false)}>
              Back
            </Button>
            <Button
              type="button"
              disabled={!hasSignature}
              onClick={() => void confirmSignature()}
            >
              Sign and save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}
