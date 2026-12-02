import { Loader2Icon, PlusIcon, XIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { useAdmin } from '@/auth/use-auth'
import { FormDialog } from '@/components/form-dialog'
import { FormField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { describeError, syncRoleHolders } from '@/data/functions'
import { createRole, updateRole } from '@/data/people'
import { roleEditProblem, samePermissions } from '@/data/role-logic'
import type { AppUser, PermissionSet } from '@/data/schema/lookups'
import { isAdminPermissionList, PERMISSION_CATALOG } from '@/lib/permissions'
import { useDialogBusy } from '@/lib/use-dialog-busy'

const CATALOG_IDS = new Set(PERMISSION_CATALOG.map((entry) => entry.id))

interface RoleDialogProps {
  open: boolean
  /** The role being edited, or null to create one. */
  role: PermissionSet | null
  /** Users who hold the role being edited. */
  holders: readonly AppUser[]
  roles: readonly PermissionSet[]
  onClose: () => void
}

/** Creates a role or edits one: its name and what it allows. */
export function RoleDialog(props: RoleDialogProps) {
  return (
    <FormDialog
      open={props.open}
      onClose={props.onClose}
      className="max-h-[90svh] overflow-y-auto sm:max-w-xl"
    >
      {/* Remounting per role gives the form fresh values without an effect. */}
      <RoleForm key={props.role?.id ?? 'new'} {...props} />
    </FormDialog>
  )
}

function RoleForm({ role, holders, roles, onClose }: RoleDialogProps) {
  const admin = useAdmin()
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [permissions, setPermissions] = useState<string[]>(role?.permissions ?? [])
  const [custom, setCustom] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useDialogBusy(saving)

  const toggle = (permission: string, on: boolean) =>
    setPermissions((current) =>
      on ? [...current, permission] : current.filter((entry) => entry !== permission),
    )

  const customPermissions = permissions.filter(
    (permission) => !CATALOG_IDS.has(permission),
  )

  const addCustom = () => {
    const value = custom.trim()
    if (value === '') return
    if (!permissions.includes(value)) setPermissions((current) => [...current, value])
    setCustom('')
  }

  const grantsAdmin = isAdminPermissionList(permissions)
  const becomesAdmin = grantsAdmin && !isAdminPermissionList(role?.permissions ?? [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const refusal = roleEditProblem({
      role,
      name,
      permissions,
      roles,
      holders,
      currentUid: admin.user.uid,
    })
    setProblem(refusal)
    if (refusal !== null) return

    setSaving(true)
    try {
      if (role === null) {
        await createRole({ name, description, permissions })
        toast.success(`Created the ${name.trim()} role.`)
        onClose()
        return
      }

      await updateRole(role.id, { name, description, permissions })

      // The rules read the permissions copied onto each profile, so an edit
      // only takes effect once it has been applied to the holders.
      const mustApply =
        holders.length > 0 && !samePermissions(permissions, role.permissions)
      if (!mustApply) {
        toast.success(`Saved the ${name.trim()} role.`)
        onClose()
        return
      }
      try {
        const { updated } = await syncRoleHolders(role.id)
        toast.success(
          `Saved the ${name.trim()} role and applied it to ${updated} ${updated === 1 ? 'user' : 'users'}.`,
        )
      } catch (error) {
        toast.error(
          `The role was saved, but applying it to its users failed: ${describeError(error, 'try “Apply to users” on the role.')}`,
        )
      }
      onClose()
    } catch (error) {
      setProblem(describeError(error, 'Could not save the role. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{role === null ? 'Add role' : `Edit ${role.name}`}</DialogTitle>
        <DialogDescription>
          {role === null
            ? 'A role is a named set of permissions you give to users.'
            : holders.length === 0
              ? 'Nobody holds this role yet.'
              : `${holders.length} ${holders.length === 1 ? 'user holds' : 'users hold'} this role. Changes to its permissions are applied to them when you save.`}
        </DialogDescription>
      </DialogHeader>

      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField htmlFor="role-name" label="Name">
          <Input
            id="role-name"
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>

        <FormField htmlFor="role-description" label="Description" optional>
          <Textarea
            id="role-description"
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Permissions</legend>
          {PERMISSION_CATALOG.map((entry) => {
            const id = `permission-${entry.id === '*' ? 'wildcard' : entry.id}`
            return (
              <label
                key={entry.id}
                htmlFor={id}
                className="hover:bg-muted flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5"
              >
                <Checkbox
                  id={id}
                  className="mt-0.5"
                  checked={permissions.includes(entry.id)}
                  onCheckedChange={(checked) => toggle(entry.id, checked === true)}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{entry.label}</span>
                  <span className="text-muted-foreground block text-xs">
                    {entry.description}
                  </span>
                </span>
              </label>
            )
          })}
        </fieldset>

        <FormField
          htmlFor="role-custom-permission"
          label="Other permissions"
          optional
          hint="For permission names the apps check that are not in the list above."
        >
          {customPermissions.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {customPermissions.map((permission) => (
                <li
                  key={permission}
                  className="bg-secondary flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 font-mono text-xs"
                >
                  {permission}
                  <button
                    type="button"
                    onClick={() => toggle(permission, false)}
                    aria-label={`Remove ${permission}`}
                    className="hover:bg-background rounded-full p-0.5"
                  >
                    <XIcon className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <Input
              id="role-custom-permission"
              autoComplete="off"
              placeholder="e.g. approve_writeoffs"
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addCustom()
                }
              }}
            />
            <Button type="button" variant="outline" onClick={addCustom}>
              <PlusIcon aria-hidden />
              Add
            </Button>
          </div>
        </FormField>

        {becomesAdmin ? (
          <p className="bg-warning-muted text-warning rounded-md px-3 py-2 text-sm">
            This makes{' '}
            {role === null || holders.length === 0
              ? 'everyone given this role'
              : `all ${holders.length} ${holders.length === 1 ? 'holder' : 'holders'} of this role`}{' '}
            a full administrator.
          </p>
        ) : null}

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
            {role === null ? 'Create role' : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
