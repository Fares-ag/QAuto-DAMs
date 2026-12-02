import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { FormDialog } from '@/components/form-dialog'
import { FormField } from '@/components/form-field'
import { OptionSelect, type Option } from '@/components/option-select'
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
import {
  createAppUser,
  describeError,
  setUserPassword,
  setUserRole,
} from '@/data/functions'
import { updateUserProfile } from '@/data/people'
import type { AppUser } from '@/data/schema/lookups'
import { useDialogBusy } from '@/lib/use-dialog-busy'

import type { CreatedAccount } from './temp-password-dialog'

const createSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter their name.'),
  email: z.email('Enter a valid email address.'),
  departmentId: z.string().nullable(),
  roleId: z.string().min(1, 'Choose a role.'),
  password: z
    .string()
    .trim()
    .refine((value) => value === '' || value.length >= 8, 'Use at least 8 characters.'),
})

type CreateValues = z.infer<typeof createSchema>

interface CreateUserDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  departments: readonly Option[]
  roles: readonly Option[]
  onCreated: (account: CreatedAccount) => void
}

/** Creates a sign-in account through the createAppUser function. */
export function CreateUserDialog({
  open,
  onOpenChange,
  departments,
  roles,
  onCreated,
}: CreateUserDialogProps) {
  const form = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      displayName: '',
      email: '',
      departmentId: null,
      roleId: '',
      password: '',
    },
  })
  const { errors, isSubmitting } = form.formState
  const [failure, setFailure] = useState<string | null>(null)

  const close = () => {
    onOpenChange(false)
    form.reset()
    setFailure(null)
  }

  const submit = form.handleSubmit(async (values) => {
    setFailure(null)
    try {
      const result = await createAppUser({
        email: values.email.trim(),
        displayName: values.displayName.trim(),
        roleId: values.roleId,
        departmentId: values.departmentId,
        ...(values.password === '' ? {} : { password: values.password }),
      })
      close()
      onCreated({
        displayName: values.displayName.trim(),
        email: values.email.trim().toLowerCase(),
        temporaryPassword: result.temporaryPassword,
      })
    } catch (error) {
      setFailure(describeError(error, 'Could not create the account. Try again.'))
    }
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next || isSubmitting ? undefined : close())}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>
            Creates a sign-in account. Their role decides which app they can use and what
            they can do in it.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-4"
          noValidate
        >
          <FormField htmlFor="user-name" label="Name" error={errors.displayName?.message}>
            <Input
              id="user-name"
              autoComplete="off"
              aria-invalid={errors.displayName ? true : undefined}
              {...form.register('displayName')}
            />
          </FormField>

          <FormField
            htmlFor="user-email"
            label="Email"
            hint="They sign in with this. It cannot be changed later."
            error={errors.email?.message}
          >
            <Input
              id="user-email"
              type="email"
              autoComplete="off"
              aria-invalid={errors.email ? true : undefined}
              {...form.register('email')}
            />
          </FormField>

          <FormField htmlFor="user-role" label="Role" error={errors.roleId?.message}>
            <Controller
              control={form.control}
              name="roleId"
              render={({ field }) => (
                <OptionSelect
                  id="user-role"
                  value={field.value === '' ? null : field.value}
                  onChange={(value) => field.onChange(value ?? '')}
                  options={roles}
                  placeholder="Choose a role"
                  invalid={Boolean(errors.roleId)}
                />
              )}
            />
          </FormField>

          <FormField htmlFor="user-department" label="Department" optional>
            <Controller
              control={form.control}
              name="departmentId"
              render={({ field }) => (
                <OptionSelect
                  id="user-department"
                  value={field.value}
                  onChange={field.onChange}
                  options={departments}
                  noneLabel="No department"
                />
              )}
            />
          </FormField>

          <FormField
            htmlFor="user-password"
            label="Password"
            optional
            hint="Leave empty to generate a temporary password, shown once after saving."
            error={errors.password?.message}
          >
            <Input
              id="user-password"
              type="text"
              autoComplete="off"
              aria-invalid={errors.password ? true : undefined}
              {...form.register('password')}
            />
          </FormField>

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
              onClick={close}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
              Create account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const editSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter their name.'),
  departmentId: z.string().nullable(),
  /** A role id, or null to leave a role the portal does not recognise as it is. */
  roleId: z.string().nullable(),
})

type EditValues = z.infer<typeof editSchema>

interface EditUserDialogProps {
  open: boolean
  /** The user being edited (kept while the dialog closes). */
  user: AppUser | null
  /** The id of the role the user holds now, if it matches a known role. */
  currentRoleId: string | null
  /** True when the administrator is editing their own account. */
  isSelf: boolean
  onClose: () => void
  departments: readonly Option[]
  roles: readonly Option[]
}

/** Edits a user's name, department and role. */
export function EditUserDialog(props: EditUserDialogProps) {
  // Remounting per user gives the form fresh defaults without an effect.
  return (
    <FormDialog open={props.open} onClose={props.onClose}>
      {props.user ? (
        <EditUserForm key={props.user.id} {...props} user={props.user} />
      ) : null}
    </FormDialog>
  )
}

function EditUserForm({
  user,
  currentRoleId,
  isSelf,
  onClose,
  departments,
  roles,
}: EditUserDialogProps & { user: AppUser }) {
  const form = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      displayName: user.displayName,
      departmentId: user.departmentId,
      roleId: currentRoleId,
    },
  })
  const { errors, isSubmitting } = form.formState
  useDialogBusy(isSubmitting)
  const [failure, setFailure] = useState<string | null>(null)

  const submit = form.handleSubmit(async (values) => {
    setFailure(null)
    const name = values.displayName.trim()
    const profileChanged =
      name !== user.displayName ||
      (values.departmentId ?? null) !== (user.departmentId ?? null)
    const roleChanged =
      !isSelf && values.roleId !== null && values.roleId !== currentRoleId

    let roleSaved = false
    try {
      if (roleChanged && values.roleId !== null) {
        await setUserRole(user.id, values.roleId)
        roleSaved = true
      }
      if (profileChanged) {
        await updateUserProfile(user.id, {
          displayName: name,
          departmentId: values.departmentId,
        })
      }
      if (profileChanged || roleChanged) toast.success(`Saved ${name}.`)
      onClose()
    } catch (error) {
      const reason = describeError(error, 'Could not save the changes. Try again.')
      setFailure(
        roleSaved
          ? `The role was changed, but the name and department were not saved. ${reason}`
          : reason,
      )
    }
  })

  const unknownRole = currentRoleId === null && user.permissionSetId !== null

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit user</DialogTitle>
        <DialogDescription>{user.email}</DialogDescription>
      </DialogHeader>

      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField
          htmlFor="edit-user-name"
          label="Name"
          error={errors.displayName?.message}
        >
          <Input
            id="edit-user-name"
            autoComplete="off"
            aria-invalid={errors.displayName ? true : undefined}
            {...form.register('displayName')}
          />
        </FormField>

        <FormField htmlFor="edit-user-department" label="Department" optional>
          <Controller
            control={form.control}
            name="departmentId"
            render={({ field }) => (
              <OptionSelect
                id="edit-user-department"
                value={field.value}
                onChange={field.onChange}
                options={departments}
                noneLabel="No department"
              />
            )}
          />
        </FormField>

        <FormField
          htmlFor="edit-user-role"
          label="Role"
          hint={
            isSelf
              ? 'You cannot change your own role. Ask another administrator.'
              : unknownRole
                ? `Currently “${user.permissionSetId}”, which is not one of the roles. Choose one to replace it.`
                : 'Changing the role updates what they can do straight away.'
          }
        >
          <Controller
            control={form.control}
            name="roleId"
            render={({ field }) => (
              <OptionSelect
                id="edit-user-role"
                value={field.value}
                onChange={field.onChange}
                options={roles}
                placeholder="Choose a role"
                disabled={isSelf}
              />
            )}
          />
        </FormField>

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
            Save
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

const passwordSchema = z.object({
  password: z
    .string()
    .trim()
    .refine((value) => value === '' || value.length >= 8, 'Use at least 8 characters.'),
})

type PasswordValues = z.infer<typeof passwordSchema>

interface SetPasswordDialogProps {
  open: boolean
  user: AppUser | null
  onClose: () => void
  onSet: (account: CreatedAccount) => void
}

/** Sets another account's sign-in password through setUserPassword. */
export function SetPasswordDialog({
  open,
  user,
  onClose,
  onSet,
}: SetPasswordDialogProps) {
  return (
    <FormDialog open={open} onClose={onClose}>
      {user ? (
        <SetPasswordForm key={user.id} user={user} onClose={onClose} onSet={onSet} />
      ) : null}
    </FormDialog>
  )
}

function SetPasswordForm({
  user,
  onClose,
  onSet,
}: {
  user: AppUser
  onClose: () => void
  onSet: (account: CreatedAccount) => void
}) {
  const form = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { password: '' },
  })
  const { errors, isSubmitting } = form.formState
  useDialogBusy(isSubmitting)
  const [failure, setFailure] = useState<string | null>(null)

  const submit = form.handleSubmit(async (values) => {
    setFailure(null)
    try {
      const result = await setUserPassword(
        user.id,
        values.password === '' ? undefined : values.password,
      )
      onClose()
      onSet({
        displayName: user.displayName,
        email: user.email,
        temporaryPassword: result.temporaryPassword,
        reason: 'password-set',
      })
    } catch (error) {
      setFailure(describeError(error, 'Could not update the password. Try again.'))
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Set password</DialogTitle>
        <DialogDescription>
          The old password stops working at once, and {user.displayName} is signed out of
          every device within the hour. Leave the field empty to generate a temporary
          password, shown once after saving.
        </DialogDescription>
      </DialogHeader>

      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField
          htmlFor="set-password"
          label="New password"
          optional
          hint="At least 8 characters, or leave empty to generate one."
          error={errors.password?.message}
        >
          <Input
            id="set-password"
            type="text"
            autoComplete="off"
            aria-invalid={errors.password ? true : undefined}
            {...form.register('password')}
          />
        </FormField>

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
            Set password
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
