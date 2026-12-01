import { useNavigate } from '@tanstack/react-router'
import { useDeferredValue, useMemo, useState } from 'react'

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { useItems } from '@/data/collections'
import type { InventoryItem } from '@/data/schema/item'

import { NAV_GROUPS } from './nav'

const MAX_ASSET_RESULTS = 8

function matchAssets(items: readonly InventoryItem[], query: string): InventoryItem[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return []
  const exact: InventoryItem[] = []
  const partial: InventoryItem[] = []
  for (const item of items) {
    const assetId = item.assetId.toLowerCase()
    if (assetId === needle) exact.push(item)
    else if (assetId.includes(needle) || item.name.toLowerCase().includes(needle)) {
      partial.push(item)
    }
    if (exact.length + partial.length >= 200) break
  }
  return [...exact, ...partial].slice(0, MAX_ASSET_RESULTS)
}

/** Ctrl/⌘+K: jump to a page, or find an asset by its ID or name. */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search"
      description="Jump to a page or find an asset"
      shouldFilter={false}
    >
      {open ? <PaletteBody close={() => onOpenChange(false)} /> : null}
    </CommandDialog>
  )
}

function PaletteBody({ close }: { close: () => void }) {
  const navigate = useNavigate()
  const items = useItems()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)

  const assets = useMemo(
    () => matchAssets(items.data, deferredQuery),
    [items.data, deferredQuery],
  )

  const pages = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return NAV_GROUPS.flatMap((group) => group.items).filter(
      (item) => item.to !== undefined && item.label.toLowerCase().includes(needle),
    )
  }, [query])

  return (
    <>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search assets by ID or name, or jump to a page…"
      />
      <CommandList>
        <CommandEmpty>
          {items.status === 'loading' ? 'Loading assets…' : 'Nothing found.'}
        </CommandEmpty>

        {assets.length > 0 ? (
          <CommandGroup heading="Assets">
            {assets.map((item) => (
              <CommandItem
                key={item.id}
                value={`asset-${item.id}`}
                onSelect={() => {
                  close()
                  void navigate({ to: '/assets', search: { q: item.assetId } })
                }}
              >
                <span className="font-mono text-xs font-semibold">{item.assetId}</span>
                <span className="text-muted-foreground truncate">{item.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}

        {pages.length > 0 ? (
          <CommandGroup heading="Go to">
            {pages.map((page) => {
              const Icon = page.icon
              return (
                <CommandItem
                  key={page.label}
                  value={`page-${page.label}`}
                  onSelect={() => {
                    close()
                    if (page.to !== undefined) void navigate({ to: page.to })
                  }}
                >
                  <Icon aria-hidden />
                  {page.label}
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null}
      </CommandList>
    </>
  )
}
