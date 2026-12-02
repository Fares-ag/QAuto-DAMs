import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { doc, getDoc } from 'firebase/firestore'
import { Loader2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/form-field'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { describeError } from '@/data/functions'
import { saveSystemSettings } from '@/data/org'
import { parseSystemSettings, type SystemSettings } from '@/data/schema/system'
import { db } from '@/lib/firebase'

export const Route = createFileRoute('/_app/settings')({
  component: SettingsPage,
})

const SETTINGS_KEY = ['system', 'config'] as const

async function loadSettings(): Promise<SystemSettings> {
  const snapshot = await getDoc(doc(db, 'system', 'config'))
  return parseSystemSettings('config', snapshot.exists() ? snapshot.data() : {})
}

function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['Asia/Qatar', 'UTC']
  }
}

function SettingsPage() {
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: loadSettings })

  return (
    <>
      <PageHeader
        title="Settings"
        description="Details that appear on reports and exports."
      />
      {settings.isPending ? (
        <Skeleton className="h-56 w-full max-w-xl rounded-xl" />
      ) : settings.isError ? (
        <LoadError
          what="the settings"
          message={describeError(settings.error, '')}
          onRetry={() => void settings.refetch()}
        />
      ) : (
        <SettingsForm settings={settings.data} />
      )}
    </>
  )
}

function SettingsForm({ settings }: { settings: SystemSettings }) {
  const queryClient = useQueryClient()
  const [companyName, setCompanyName] = useState(settings.companyName ?? '')
  const [timezone, setTimezone] = useState(settings.defaultTimezone ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const zones = timeZones()

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const zone = timezone.trim()
    if (zone !== '' && !zones.includes(zone)) {
      setProblem(
        `“${zone}” is not a time zone. Pick one from the list, such as Asia/Qatar.`,
      )
      return
    }
    setProblem(null)
    setSaving(true)
    try {
      await saveSystemSettings({ companyName, defaultTimezone: zone })
      await queryClient.invalidateQueries({ queryKey: SETTINGS_KEY })
      toast.success('Settings saved.')
    } catch (error) {
      setProblem(describeError(error, 'Could not save the settings. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="bg-card flex max-w-xl flex-col gap-4 rounded-xl border p-5 shadow-(--shadow-card)"
      noValidate
    >
      <FormField
        htmlFor="company-name"
        label="Company name"
        optional
        hint="Shown on the cover and header of PDF reports."
      >
        <Input
          id="company-name"
          autoComplete="off"
          value={companyName}
          onChange={(event) => setCompanyName(event.target.value)}
        />
      </FormField>

      <FormField
        htmlFor="default-timezone"
        label="Default time zone"
        optional
        hint="For example Asia/Qatar. Kept as the organisation’s time zone; it does not change any dates yet. Reports and exports use the time zone of the browser that builds them."
      >
        <Input
          id="default-timezone"
          list="time-zones"
          autoComplete="off"
          value={timezone}
          onChange={(event) => setTimezone(event.target.value)}
        />
        <datalist id="time-zones">
          {zones.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
      </FormField>

      {problem ? (
        <p
          role="alert"
          className="bg-danger-muted text-danger rounded-md px-3 py-2 text-sm"
        >
          {problem}
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          Save settings
        </Button>
      </div>
    </form>
  )
}
