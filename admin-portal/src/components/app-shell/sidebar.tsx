import { Link } from '@tanstack/react-router'
import { cn } from 'cn'

import { NAV_GROUPS } from './nav'

/** The navigation list. Used in the fixed sidebar and in the mobile drawer. */
export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-6 px-3 py-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="text-muted-foreground px-3 pb-1.5 text-[11px] font-semibold tracking-wider uppercase">
            {group.label}
          </p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const Icon = item.icon
              const base =
                'flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium outline-none'

              if (item.to === undefined) {
                return (
                  <li key={item.label}>
                    <span
                      aria-disabled="true"
                      className={cn(base, 'text-muted-foreground/70 cursor-default')}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      <span className="flex-1 truncate">{item.label}</span>
                      <span className="border-border rounded-full border px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase">
                        Soon
                      </span>
                    </span>
                  </li>
                )
              }

              return (
                <li key={item.label}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    activeOptions={{ exact: item.to === '/' }}
                    className={cn(
                      base,
                      'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-ring/50 focus-visible:ring-[3px]',
                    )}
                    activeProps={{
                      className:
                        'bg-sidebar-accent text-sidebar-foreground font-semibold',
                      'aria-current': 'page',
                    }}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export function SidebarBrand() {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2.5 border-b px-5">
      <img src="/qauto-logo.svg" alt="" className="size-7 dark:invert" />
      <div className="leading-tight">
        <p className="text-sm font-bold">Q-Auto</p>
        <p className="text-muted-foreground text-[11px] font-medium">Admin portal</p>
      </div>
    </div>
  )
}
