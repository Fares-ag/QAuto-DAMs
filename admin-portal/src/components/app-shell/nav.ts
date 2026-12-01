import {
  BarChart3Icon,
  BoxesIcon,
  Building2Icon,
  ClipboardCheckIcon,
  DatabaseIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  IdCardIcon,
  LayoutDashboardIcon,
  MapPinIcon,
  QrCodeIcon,
  SettingsIcon,
  ShieldCheckIcon,
  TagsIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  label: string
  icon: LucideIcon
  /**
   * The route, once the page exists. Sections still being built have none:
   * they are listed (so admins can see what is coming) but cannot be opened.
   */
  to?:
    | '/'
    | '/assets'
    | '/users'
    | '/roles'
    | '/staff'
    | '/org/departments'
    | '/org/locations'
    | '/org/categories'
    | '/approvals'
    | '/labels'
    | '/import'
    | '/reports'
    | '/analytics'
    | '/audit'
    | '/settings'
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

/** The sidebar. Mirrors the route list in the portal plan. */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ label: 'Dashboard', icon: LayoutDashboardIcon, to: '/' }],
  },
  {
    label: 'Assets',
    items: [
      { label: 'All assets', icon: BoxesIcon, to: '/assets' },
      { label: 'Approvals', icon: ClipboardCheckIcon, to: '/approvals' },
      { label: 'QR labels', icon: QrCodeIcon, to: '/labels' },
      { label: 'Import', icon: FileSpreadsheetIcon, to: '/import' },
    ],
  },
  {
    label: 'People & access',
    items: [
      { label: 'Users', icon: UsersIcon, to: '/users' },
      { label: 'Roles', icon: ShieldCheckIcon, to: '/roles' },
      { label: 'Staff', icon: IdCardIcon, to: '/staff' },
    ],
  },
  {
    label: 'Organisation',
    items: [
      { label: 'Departments', icon: Building2Icon, to: '/org/departments' },
      { label: 'Locations', icon: MapPinIcon, to: '/org/locations' },
      { label: 'Categories', icon: TagsIcon, to: '/org/categories' },
    ],
  },
  {
    label: 'Insights',
    items: [
      { label: 'Reports', icon: FileTextIcon, to: '/reports' },
      { label: 'Analytics', icon: BarChart3Icon, to: '/analytics' },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'Data audit', icon: DatabaseIcon, to: '/audit' },
      { label: 'Settings', icon: SettingsIcon, to: '/settings' },
    ],
  },
]
