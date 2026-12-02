import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'

import { EmptyState } from '@/components/empty-state'
import { LoadError } from '@/components/load-error'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  categoriesCollection,
  departmentsCollection,
  itemsCollection,
  locationsCollection,
  useCategories,
  useDepartments,
  useItems,
  useLocations,
} from '@/data/collections'
import { AssetForm } from '@/features/assets/asset-form'

export const Route = createFileRoute('/_app/assets/$id/edit')({
  component: EditAssetPage,
})

function EditAssetPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const items = useItems()
  // The form resolves references when it mounts, so wait for the lists.
  const departments = useDepartments()
  const categories = useCategories()
  const locations = useLocations()

  const ready = [items, departments, categories, locations].every(
    (collection) => collection.status === 'ready',
  )
  const item = items.data.find((entry) => entry.id === id) ?? null
  const back = () => void navigate({ to: '/assets/$id', params: { id } })

  const failed = [
    { state: items, source: itemsCollection },
    { state: departments, source: departmentsCollection },
    { state: categories, source: categoriesCollection },
    { state: locations, source: locationsCollection },
  ].filter((entry) => entry.state.status === 'error')
  if (failed.length > 0) {
    return (
      <LoadError
        what="this asset's details"
        message={failed[0]?.state.error?.message}
        onRetry={() => failed.forEach((entry) => entry.source.retry())}
      />
    )
  }
  if (!ready) return <Skeleton className="h-96 w-full rounded-xl" />
  if (item === null) {
    return (
      <EmptyState
        title="Asset not found"
        description="It may have been deleted."
        action={
          <Button asChild>
            <Link to="/assets">Back to all assets</Link>
          </Button>
        }
      />
    )
  }

  return (
    <>
      <PageHeader title={`Edit ${item.name}`} description={item.assetId} />
      <AssetForm key={item.id} item={item} onSaved={back} onCancel={back} />
    </>
  )
}
