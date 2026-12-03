import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormDialog } from '@/components/form-dialog'
import { FormField } from '@/components/form-field'
import { OptionSelect, type Option } from '@/components/option-select'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { createAppUser, describeError } from '@/data/functions'
import { addStaffMember, updateStaffMember } from '@/data/people'
import type { StaffMember } from '@/data/schema/lookups'
import { useDialogBusy } from '@/lib/use-dialog-busy'

import type { CreatedAccount } from './temp-password-dialog'

/** The option a stored id-or-name reference points at, or null. */
function optionFor(options: readonly Option[], ref: string | null | undefined) {
  const value = ref?.trim().toLowerCase() ?? ''
  if (value === '') return null
  const match =
    options.find((option) => option.value.toLowerCase() === value) ??
    options.find((option) => option.label.trim().toLowerCase() === value)
  return match?.value ?? null
}

const isEmail = (value: string) => z.email().safeParse(value).success

const schema = z
  .object({
    displayName: z.string().trim().min(1, 'Enter their name.'),
    email: z.string().trim(),
    departmentId: z.string().nullable(),
    phoneNumber: z.string().trim(),
    createLogin: z.boolean(),
    roleId: z.string(),
  })
  .superRefine((values, context) => {
    if (values.createLogin) {
      if (!isEmail(values.email)) {
        context.addIssue({
          code: 'custom',
          path: ['email'],
          message: 'A sign-in account needs a valid email address.',
        })
      }
      if (values.roleId === '') {
        context.addIssue({ code: 'custom', path: ['roleId'], message: 'Choose a role.' })
      }
    } else if (values.email !== '' && !isEmail(values.email)) {
      context.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Enter a valid email address, or leave it empty.',
      })
    }
  })

type Values = z.infer<typeof schema>

interface StaffDialogProps {
  open: boolean
  /** The staff member being edited, or null to add one. */
  member: StaffMember | null
  onClose: () => void
  departments: readonly Option[]
  roles: readonly Option[]
  /** Called when adding also created a sign-in account. */
  onLoginCreated: (account: CreatedAccount) => void
}

/** Adds someone to the staff roster, or edits their record. */
export function StaffDialog(props: StaffDialogProps) {
  return (
    <FormDialog open={props.open} onClose={props.onClose}>
      <StaffForm key={props.member?.id ?? 'new'} {...props} />
    </FormDialog>
  )
}

function StaffForm({
  member,
  onClose,
  departments,
  roles,
  onLoginCreated,
}: StaffDialogProps) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      displayName: member?.displayName ?? '',
      email: member?.email ?? '',
      // Older records hold the department's name; select it by name too.
      departmentId: optionFor(departments, member?.departmentId),
      phoneNumber: member?.phoneNumber ?? '',
      createLogin: false,
      roleId: '',
    },
  })
  const { errors, isSubmitting } = form.formState
  useDialogBusy(isSubmitting)
  const createLogin = useWatch({ control: form.control, name: 'createLogin' })
  const [failure, setFailure] = useState<string | null>(null)

  const submit = form.handleSubmit(async (values) => {
    setFailure(null)
    const input = {
      displayName: values.displayName,
      email: values.email,
      departmentId: values.departmentId,
      phoneNumber: values.phoneNumber,
    }

    try {
      if (member !== null) {
        await updateStaffMember(member.id, input)
        toast.success(`Saved ${values.displayName.trim()}.`)
        onClose()
        return
      }

      if (!values.createLogin) {
        await addStaffMember(input)
        toast.success(`Added ${values.displayName.trim()} to staff.`)
        onClose()
        return
      }

      const account = await createAppUser({
        email: values.email,
        displayName: values.displayName.trim(),
        roleId: values.roleId,
        departmentId: values.departmentId,
      })
      try {
        await addStaffMember(input, { uid: account.uid, roleId: values.roleId })
      } catch (error) {
        // The account exists and its password is about to be shown, so do
        // not hide that behind this failure.
        console.error('Staff record failed after the account was created', error)
        toast.error(
          'The sign-in account was created, but the staff record could not be saved. Add them to staff again without a login.',
        )
      }
      onClose()
      onLoginCreated({
        displayName: values.displayName.trim(),
        email: values.email.toLowerCase(),
        temporaryPassword: account.temporaryPassword,
      })
    } catch (error) {
      setFailure(describeError(error, 'Could not save. Try again.'))
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {member === null ? 'Add staff member' : 'Edit staff member'}
        </DialogTitle>
        <DialogDescription>
          Staff are the people assets can be assigned and handed to. They only need a
          sign-in account if they use one of the apps.
        </DialogDescription>
      </DialogHeader>

      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField htmlFor="staff-name" label="Name" error={errors.displayName?.message}>
          <Input
            id="staff-name"
            autoComplete="off"
            aria-invalid={errors.displayName ? true : undefined}
            {...form.register('displayName')}
          />
        </FormField>

        <FormField
          htmlFor="staff-email"
          label="Email"
          optional={!createLogin}
          hint={
            member
              ? 'A contact address only. If they have a sign-in account, changing this does not change the email they sign in with.'
              : undefined
          }
          error={errors.email?.message}
        >
          <Input
            id="staff-email"
            type="email"
            autoComplete="off"
            aria-invalid={errors.email ? true : undefined}
            {...form.register('email')}
          />
        </FormField>

        <FormField htmlFor="staff-department" label="Department" optional>
          <Controller
            control={form.control}
            name="departmentId"
            render={({ field }) => (
              <OptionSelect
                id="staff-department"
                value={field.value}
                onChange={field.onChange}
                options={departments}
                noneLabel="No department"
              />
            )}
          />
        </FormField>

        <FormField htmlFor="staff-phone" label="Phone" optional>
          <Input
            id="staff-phone"
            type="tel"
            autoComplete="off"
            {...form.register('phoneNumber')}
          />
        </FormField>

        {member === null ? (
          <>
            <label
              htmlFor="staff-create-login"
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3"
            >
              <Controller
                control={form.control}
                name="createLogin"
                render={({ field }) => (
                  <Checkbox
                    id="staff-create-login"
                    className="mt-0.5"
                    checked={field.value}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                )}
              />
              <span>
                <span className="block text-sm font-medium">
                  Also create a sign-in account
                </span>
                <span className="text-muted-foreground block text-xs">
                  For someone who will use the Operator, Finance or Admin app. A temporary
                  password is shown once after saving.
                </span>
              </span>
            </label>

            {createLogin ? (
              <FormField htmlFor="staff-role" label="Role" error={errors.roleId?.message}>
                <Controller
                  control={form.control}
                  name="roleId"
                  render={({ field }) => (
                    <OptionSelect
                      id="staff-role"
                      value={field.value === '' ? null : field.value}
                      onChange={(value) => field.onChange(value ?? '')}
                      options={roles}
                      placeholder="Choose a role"
                      invalid={Boolean(errors.roleId)}
                    />
                  )}
                />
              </FormField>
            ) : null}
          </>
        ) : null}

        {failure ? (
          <p
            role="alert"
            className="bg-danger-muted text-danger rounded-md px-3 py-2 text-sm"
          >
            {failure}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {member === null ? 'Add staff member' : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
