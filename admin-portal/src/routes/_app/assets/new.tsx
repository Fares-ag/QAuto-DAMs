import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { PageHeader } from '@/components/page-header'
import { AssetForm } from '@/features/assets/asset-form'

export const Route = createFileRoute('/_app/assets/new')({
  component: NewAssetPage,
})

function NewAssetPage() {
  const navigate = useNavigate()
  return (
    <>
      <PageHeader
        title="Add asset"
        description="New assets start as Pending until someone approves them, unless you choose another status."
      />
      <AssetForm
        item={null}
        onSaved={(id) => void navigate({ to: '/assets/$id', params: { id } })}
        onCancel={() => void navigate({ to: '/assets' })}
      />
    </>
  )
}
