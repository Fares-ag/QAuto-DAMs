# Plan: Q-Auto Admin Web Portal (React) — replaces `apps/super_admin`

## Status

Approved 2026-12-01. This file is the plan as approved; the notes here track
what has been built and where the build departed from it.

| Phase                                   | State                     |
| --------------------------------------- | ------------------------- |
| Track A, Phase 0: foundations           | Built, verified, deployed |
| Track A, Phase 1: people and access     | Built, verified, deployed |
| Track A, Phase 2: organisation          | Built, verified, deployed |
| Track A, Phase 3: assets                | Built, verified, deployed |
| Track A, Phase 4: insight and import    | Built, verified, deployed |
| Track A, Phase 5: cutover               | Not started               |
| Track B: admin mode in the Operator app | Not started               |

Where Phase 0 differs from the text below:

- **TypeScript 6.0, not 7.** typescript-eslint does not support 7 yet.
- **Readers are plain functions, not zod schemas** (`src/data/schema`). Each
  mirrors a Dart `fromJson` line for line and never throws, which is easier
  to check against the Dart than a chain of zod preprocessors. zod is used for
  URL search params and will be used for forms.
- **Live collections are their own small store** (`src/data/live-collection.ts`)
  read with `useSyncExternalStore`, rather than being bridged into the
  TanStack Query cache. Query is set up for one-off reads and mutations.
- **Forgot password is on the sign-in page** (as in the Flutter app), not a
  separate `/reset-password` route.
- **The local cache is wiped on sign-out.** Not in the plan; added because the
  persistent cache would otherwise leave asset and user data in the browser
  on a shared computer.
- **Hosting is not configured.** `firebase.json` and `.firebaserc` are
  untouched; the block to add and the steps are in [HOSTING.md](HOSTING.md).
- **Ported tests:** models, item status and permissions are ported. The CSV
  export, report period and Excel import tests move to Phase 4 with the code
  they test.
- **The shared contract** (`contracts/fixtures/models.json`) covers 12 models
  and 33 cases. It does not yet cover the check-out fields added to
  `InventoryItem` after the plan was written (`checkedOutToId`,
  `checkedOutToName`, `dueBackAt`); the portal reads them and tests them on
  its own side. Add them to the fixture and to
  `test/contracts/contracts_test.dart` once that Flutter work is committed.

Where Phase 1 differs from the text below:

- **No `/users/$uid` or `/roles/$id` pages.** Users, roles and staff are
  edited in dialogs on their list pages.
- **Saving a role applies it to its holders automatically** (through the new
  `syncRoleHolders` function) instead of asking first. Each role card also
  shows when holders are still on old permissions, with an "Apply to users"
  button, so drift from any source is visible and fixable.
- **Extra guards on roles:** no two roles with the same name, no renaming a
  role that profiles point at by name, and no removing administrator access
  from the role you hold yourself (checked in the portal and in the function).
- **`syncRoleHolders` must be deployed** (`firebase deploy --only functions`)
  before the Roles page is used against production.

Where Phases 2 to 4 differ from the text below:

- **One edit form covers the Flutter detail dialogs.** Shelf life, condition,
  warranty, maintenance and the SAP code are fields on the asset form, written
  to the same `customFields.*` paths, instead of six separate dialogs.
  Reminders are shown on the asset page; adding one from the portal is not
  built yet (`addReminder` exists in `src/data/item-activity.ts`).
- **A finance edit is part of the normal edit.** Changing any finance field
  asks for a signature and writes a `finance_edit` history row as well as the
  `update` row, as the Flutter finance form does.
- **Saving an asset repairs references stored by name** (`fleet` becomes the
  Fleet department's id), and records those fields as changed.
- **Excel import** lets the admin choose the department, category and status,
  writes each asset with its history row in one batch, and advances the asset
  counter. Uploading a real spreadsheet has unit tests but no browser test.
- **Analytics**: average value is over assets that have a price; the "Active
  staff" tile became "Current value"; ranges longer than 90 days show only
  the monthly chart; a range is capped at 20,000 history rows with a notice.
- **Reports**: department and category match by id or name everywhere; the
  PDFs keep Arabic text; very large inventories (around 10,000 assets) take
  10 to 20 seconds to render and block the tab while they do.
- **QR labels**: codes are vector and 19 mm (what the Flutter layout actually
  prints inside its 22 mm frame); names are capped at two lines.
- **The security headers allow WebAssembly** (`'wasm-unsafe-eval'`) because
  the PDF engine needs it. Found by running the browser tests under the live
  headers; see the README.

Things that changed in the Flutter apps after the plan was written, which
later phases need to pick up:

- **Custody:** check-out now records who the item was handed to and a due-back
  date, on the item and in history metadata (`staffName`, `returnedByName`,
  `dueBackAt`, `wasOverdue`). Phase 3's check-in/out must write the same.
- **Stocktakes:** a new `stocktakes` collection with its own rules. Not in
  this plan; decide whether the portal should show or manage them.
- **QR codes:** parsing moved to `lib/utils/qr_payload.dart`. The label
  format is unchanged.

## Context

The admin portal today is `apps/super_admin`, a Flutter-web shell over the shared
`lib/` screens (15 admin routes, ~14k lines of shared screen code). Flutter web is a
poor fit for an admin back-office: heavy first load, no real URLs/deep links,
weak data tables, and admin-only concerns tangled into code the operator and
finance apps also ship.

Decisions made (with the user):

- **Stack:** React + Vite + TypeScript static SPA on the Firebase JS SDK.
- **Scope:** reach feature parity with `apps/super_admin`, then **retire it**.
  Operator (web + Android) and Finance stay Flutter.
- **Hosting:** Firebase Hosting in the existing `qauto-dam` project.
- **Super admin on mobile too:** an **admin mode inside the existing Operator
  Android app** (no new app/store listing), limited to an **on-the-go subset**.
  Desk-heavy admin work is web-only. See "Track B".

So there are two tracks:

- **Track A — `admin-portal/` (React, web):** the full super-admin portal.
- **Track B — Operator app admin mode (Flutter, Android + operator web):** the
  on-the-go subset, reusing the admin screens/services already in `lib/`.

Guiding constraint: **Firestore/Storage rules + the 3 callable functions remain the
only backend.** The SPA talks to Firebase directly as the signed-in admin, so the
existing 90-check emulator suite in `security_tests/` keeps covering every write the
portal can make. No server layer, no Admin SDK in the web app. The portal must
write documents in exactly the shapes the Flutter apps read.

## Project location & layout

New root-level JS project, alongside the existing JS projects (`functions/`,
`security_tests/`), outside the Dart workspace (no pubspec, not under `apps/`):

```
admin-portal/
  index.html
  package.json            # npm (matches functions/ and security_tests/)
  vite.config.ts  tsconfig.json  eslint.config.js
  .env.example            # VITE_FIREBASE_*, VITE_RECAPTCHA_SITE_KEY, VITE_USE_EMULATORS
  public/                 # logos copied from assets/*.svg
  src/
    main.tsx
    lib/firebase.ts       # initializeApp, App Check, emulator wiring
    lib/permissions.ts    # port of PermissionService.hasPermission
    data/
      schema/*.ts         # zod schemas = TS mirror of lib/models/firestore_models.dart
      repos/*.ts          # one module per collection: typed reads/writes
      functions.ts        # typed httpsCallable wrappers (createAppUser, setUserRole, setUserDisabled)
      hooks/*.ts          # TanStack Query + onSnapshot hooks
    auth/                 # AuthProvider, AccessGate, LoginPage, ResetPassword
    routes/               # TanStack Router file routes (one folder per module)
    components/ui/        # shadcn/ui primitives (copied in, themed)
    components/           # DataTable, PageHeader, StatusBadge, ConfirmDialog, EmptyState…
    features/<module>/    # module-specific components & logic
  tests/
    unit/                 # vitest
    e2e/                  # playwright, runs against the Firebase emulators
```

## Stack (versions current on npm today)

| Concern      | Choice                                                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build        | Vite 8, React 19.3, TypeScript (strict; TS 7 if typescript-eslint supports it at scaffold time, else latest 6.x)                                                                                                          |
| Routing      | TanStack Router (file-based, typed search params → table filters live in the URL)                                                                                                                                         |
| Server state | TanStack Query 5; Firestore `onSnapshot` bridged into the Query cache for live lists                                                                                                                                      |
| Firebase     | `firebase` 13.x modular SDK: Auth, Firestore, Storage, Functions, App Check                                                                                                                                               |
| UI           | Tailwind 4 + shadcn/ui (Radix); lucide icons; tokens ported from `lib/theme/app_theme.dart` (monochrome "ink" palette, muted status colours), light + dark                                                                |
| Tables       | TanStack Table 9 (sorting, column filters, column visibility, row selection for bulk actions, virtualised rows)                                                                                                           |
| Forms        | react-hook-form + zod (same zod schemas validate forms and parse Firestore docs)                                                                                                                                          |
| Charts       | Recharts 3                                                                                                                                                                                                                |
| Files        | QR matrix: `qrcode`; PDFs (labels + reports): `@react-pdf/renderer` 4.9 (exact mm layout, SVG paths for vector QR, embedded Noto Sans + Noto Sans Arabic); Excel read: `read-excel-file` 9; signatures: `signature_pad` 5 |
| Tests        | Vitest + Testing Library; Playwright e2e against emulators                                                                                                                                                                |

Item data strategy: one session-wide **items store** — a single `onSnapshot` on
`items` with Firestore `persistentLocalCache` (multi-tab) — feeds the dashboard,
asset table, analytics and reports, with live updates. Same "whole collection
client-side" model the Flutter portal uses (needed anyway for the
id-or-name legacy matching), but loaded once instead of per screen. Fine up to
~10–20k items; Phase 0 records the real count (Data Audit) and if it's beyond
that, KPIs move to `count()`/`sum()` aggregate queries and search to a search
extension — a follow-up, not v1.

## Track A — Data contract (the part that must not drift)

The Flutter apps keep reading/writing the same collections, so `src/data/` is a
faithful port of `lib/models/firestore_models.dart` + `lib/services/firebase_services.dart`:

**Reads are lenient** (`src/data/schema/*.ts`, zod with preprocess):

- String fields accept Map values → take `name|id|displayName|email`; empty → null.
- Fallback keys: `assetId←qrCodeId←docId`, `categoryId←category`,
  `departmentId←department`, `locationId←location`, `assignedTo←assignedStaff`,
  `thumbnailUrl←imageUrl←imageUrls[0]`, `supplier←vendor`, `coCd←cocd`,
  `apcAcct|apcAccount`, `licPlate|licensePlate`, `plnt|plant`,
  `vehicleIdNumber|vehicleIdNo|vehicleId`, plus the `customFields.*` fallbacks
  the detail screen reads. Users: `name|displayName`, `department|departmentId`,
  `roleId|role|permissionSetId`, `isActive|isDisabled`.
- Dates: Timestamp | ISO string | epoch ms. `null` = empty.
- Status via a port of `ItemStatus.normalize` (`lib/models/item_status.dart`):
  `available→active`, unknown shown as-is.
- Department/category may hold a **name** instead of a doc id (Excel import
  writes `fleet`/`vehicles`) → resolve by id **or** case-insensitive name.
- Always use the snapshot id, never the doc's own `id` field.
- One bad document must never break a list: per-doc parse, log + show a
  "malformed record" row in Data Audit.

**Writes match what Flutter writes** (`src/data/repos/*.ts`), using the keys the
Flutter writers use (`apcAcct`, `licPlate`, `plnt`, `vehicleIdNumber`,
`supplier`+`vendor`, `customFields.<k>` dotted paths, Timestamps for dates,
`createdAt`/`updatedAt` = `serverTimestamp()`).

**History rows**: `{itemId, action, actorId: auth.uid, notes?, metadata?,
timestamp, signatureUrl?}` with the existing action vocabulary (`create`,
`update`, `status_update`, `delete`, `check_in`, `check_out`, `finance_edit`).

**QR payload — byte-compatible with the operator scanner**
(`lib/services/qr_generation_service.dart:84-90`, resolved by
`lib/screens/qr/qr_scanner_screen.dart:31-56`): compact JSON
`{"itemId":<docId>,"assetId":…,"name":…}`, error correction M.

**Storage**: `items/{itemId}/{ms}.{ext}` for photos (png/jpeg/webp < 10 MB,
validated + downscaled client-side), `items/qr_codes/{itemId}/{ms}.png`,
`signatures/{itemId}/…png` (create-only). For a _new_ item, pre-allocate the doc
id (`doc(collection(db,'items'))`) and upload under it, so nothing goes to
`items/temp/` (which today leaves orphans).

### Deliberate fixes vs. the Flutter behaviour (don't port the bugs)

- Item write + its history row go in **one `writeBatch`/transaction**; failures
  surface to the user (Flutter writes them separately and swallows errors).
- Full-collection loads page by **document id**, not `name` (Flutter's
  `orderBy('name')` silently drops nameless docs).
- Clearing a field in the edit form **deletes** it (`deleteField()`); Flutter
  ignores cleared location/purchaseDate/warrantyExpiry.
- Bulk assign uses chunked batches (≤ 500 ops incl. history) across **all**
  items, not one-by-one over the first 1000.
- QR labels are drawn as **vector** modules (Flutter rasterises at ~83 px), same
  33 × 106.68 mm page, 3 labels/page, same text layout — so existing label stock
  and printers keep working.
- Asset-ID uniqueness: keep Flutter's semantics for v1 (suggestion via a port of
  `lib/utils/asset_id_suggestion.dart` + exists-check right before the batch).
  A real fix needs every creating app to cooperate (lock doc or a `createItem`
  callable) — listed under Follow-ups, not silently half-done here.

## Track A — Routes (real URLs, filters in query params)

`/login` `/reset-password` · `/` dashboard · `/assets` (table) `/assets/new`
`/assets/$id` (tabs: Overview · Finance · Activity · Comments · Issues)
`/assets/$id/edit` · `/approvals` · `/labels` · `/import` · `/users` `/users/$uid`
`/roles` `/roles/$id` · `/staff` · `/org/departments` `/org/locations`
`/org/categories` · `/reports` · `/analytics` · `/audit` · `/settings` · `/account`

Access: `AuthProvider` + `AccessGate` = port of `PortalAccessGate`
(`lib/widgets/portal_access_gate.dart`): signed out → login; anonymous → sign out;
`users/{uid}` disabled (`isDisabled` or `isActive==false`) → sign out with
message; no permissions → denied; requires `admin` (`admin` claim, or `admin`/`*`
in permissions — port `PermissionService` resolution order from
`lib/services/permission_service.dart:165-237`). Denied screen keeps "Sign out" +
"Check again". Login keeps "Forgot password" (`sendPasswordResetEmail`).

## Track A — Phases

Sizes are relative (S ≈ days, M ≈ ~1 week, L ≈ 1–2 weeks for one developer).

### Phase 0 — Foundations (M)

- Scaffold `admin-portal/` (Vite, TS strict, ESLint, Prettier, path aliases),
  Tailwind tokens ported from `lib/theme/app_theme.dart`, logos from `assets/`.
- `src/lib/firebase.ts`: config from `VITE_FIREBASE_*` (same web app as
  `lib/firebase_options.dart`), App Check `ReCaptchaV3Provider(VITE_RECAPTCHA_SITE_KEY)`
  (off when unset, like `lib/bootstrap/firebase_app_bootstrap.dart`), emulator
  wiring when `VITE_USE_EMULATORS=true`.
- Auth, `AccessGate`, app shell (sidebar grouped: Overview · Assets · People &
  Access · Organisation · Insights · System; top bar with account menu; ⌘K
  command palette for jumping to an asset by assetId).
- Data layer core: zod schemas, items store, lookup repos (departments,
  categories, locations, staff, users, permissionSets), typed callables.
- Shared UI: `DataTable` (TanStack Table + virtual rows), `PageHeader`,
  `StatusBadge` (from `ItemStatus`), `ConfirmDialog`, `EmptyState`, toasts.
- **Contract fixtures** `contracts/fixtures/*.json` (normal + legacy-shaped docs)
  with expected normalised output; parsed by a new Dart test
  (`test/contracts/contracts_test.dart`) **and** a Vitest test, so a model
  change on either side fails CI.
- Port the existing Dart test cases to Vitest: `test/models/*`,
  `test/services/csv_export_service_test.dart`, `permission_service_test.dart`,
  `report_period_and_import_test.dart`.
- Hosting config + first deploy of the shell to the new site (proves auth
  domain + App Check early).

### Phase 1 — People & access (M)

- **Users**: searchable table (name, email, department **name**, role **name**,
  status); create via `createAppUser` → one-time temp-password dialog with copy;
  edit name/department; change role via `setUserRole` (own role locked);
  disable/enable via `setUserDisabled` (confirm both ways, own account locked);
  "Send password reset email". Email is **read-only** after creation (Flutter
  edits only the Firestore copy, desyncing login email).
- **Roles** (permission sets): create, rename, add/remove permissions from a
  known catalog with descriptions (`admin`, `*`, `manage_items`,
  `manage_departments`, `manage_staff`, `view_reports`, `view_items`, `finance`,
  `edit_financial_fields`, `edit_asset_number`) + "custom" escape hatch;
  holder count; delete only when unused; "Create default roles" (port
  `ensureDefaultPermissionSets`, `lib/services/firebase_services.dart:1257-1292`)
  as an explicit button — **not** run on every page open.
  On save: "N users hold this role — apply now?" → new callable (below).
- **Staff** (roster of assignable people): list/search, add, **edit**, activate,
  delete; "also create a login" goes through `createAppUser`. Drop the Flutter
  Permission Manager's staff role dropdown — it writes `staff.role` but grants
  nothing (rules read `permissions` arrays only), so it misleads admins.

**Backend addition** — `functions/index.js`: `syncRoleHolders({roleId})`
callable (admin-only): recomputes `permissions` + `admin` claim for every
`users` doc whose `roleId` matches, revokes sessions on demotion, refuses if the
change would remove `admin` from the caller (no self-lockout). Reuses
`resolvePermissionsOrThrow` / `isAdminPermissionList`. Add checks to
`security_tests/user_admin.test.mjs`. No rules changes needed anywhere in v1.

### Phase 2 — Organisation & system (S)

- Departments (name + `nameLower`, description, activate/deactivate; delete
  blocked while items/users reference it by id **or** name — offer deactivate).
- Locations (enforce a single primary in one batch), Categories (same
  reference check on delete). Fields can be cleared (`deleteField()`).
- System settings (`system/config`: companyName, defaultTimezone); the portal's
  reports actually use companyName.
- Data Audit: per-collection `count()` + sample docs (port of
  `data_audit_screen.dart`), plus a **data-quality** panel the lenient parser
  makes possible: items with name-instead-of-id department/category, invalid
  statuses (e.g. Excel's `In Use`), missing names, missing assetIds, duplicate
  assetIds.

### Phase 3 — Assets (L)

- **Asset table**: global search (name/assetId/description), filters
  (department, category, status, location, assigned/unassigned, tagged) and sort
  in the URL; column chooser; row selection → bulk assign / print labels /
  export selection.
- **Asset detail**: every section of `item_detail_screen.dart` (media, purchase,
  SAP, shelf life, condition, warranty, basic, dept/location, technical,
  maintenance, vehicle); photo upload; QR generate (writes `qrCodeUrl`) and PNG
  download; comments (author **names**); issues (open **and** resolved,
  priority selectable); history; check-in/out with signature; finance edit
  (signature required, `finance_edit` history row); the detail dialogs (shelf
  life, condition, warranty, maintenance, reminders, SAP code) writing the same
  `customFields.*` paths (`lib/widgets/item_action_dialogs.dart`).
- **Add / edit**: one form with sections; asset-ID suggestion port; asset-class
  presets (`add_item_screen.dart:10-57`); edits expose the fields Flutter can
  only set at creation (supplier, company, model, serial, plate, …).
- **Delete** (admin, typed confirmation).
- **Approvals**: pending queue with detail drawer, approve/reject with optional
  reason (history `notes`), bulk approve.
- **Labels**: bulk QR PDF, vector, exact Flutter layout, split per 500 items,
  filter by department or current table selection.

### Phase 4 — Insight & import (M)

- **Dashboard**: the 7 KPI tiles (open issues via `count()` — Flutter caps at
  30), charts (status, department, top categories, 7-day activity), recent
  activity; names instead of raw ids.
- **Analytics**: port metrics and charts from `analytics_screen.dart:81-516`;
  history fetched by timestamp **range** (Flutter loads only the last 500 rows,
  so 1y/all were truncated); the range applies to every chart; currency **QAR**.
- **Reports**: quarterly PDF (exact port of `quarterly_report_service.dart`:
  period cut-off, sections, figures, register sorting/columns, QAR formats;
  Arabic text rendered properly instead of sanitised to "-"), complete assets
  PDF, department PDF and custom CSV (both matching department by id **or**
  name, status via `normalize`), full CSV (same 13 columns, BOM, CRLF,
  formula-injection guard — `csv_export_service.dart`).
- **Excel import**: same header aliases and row rules
  (`excel_vehicle_import_service.dart:40-169`), plus a **preview + mapping step**:
  admin picks the target department, category and status (valid values instead
  of the hard-coded `fleet` / `vehicles` / `In Use`); batched writes with history;
  advances the asset counter; downloadable full error list.

### Phase 5 — Cutover (S)

1. Walk the parity checklist (every feature in this plan vs. `apps/super_admin`)
   with an admin on emulator seed data, then against production read-only.
2. Deploy to the production site; admins switch over; keep `apps/super_admin`
   available for 2 weeks as a fallback.
3. Retire: delete `apps/super_admin/`, its entry in root `pubspec.yaml`
   `workspace:`, melos `run:admin` / `build:admin` / `build:all` scope, README
   rows. Delete shared admin screens no longer referenced after Track B (grep
   first; the legacy root app `lib/app.dart` + `lib/navigation/app_router.dart`
   still references them — removing that legacy app is a separate decision).

## Track B — Admin mode in the Operator app (Flutter) (S)

Independent of Track A — can ship first (it only reuses existing Flutter code).

What admins already get in the Operator app today (they pass every route guard
in `apps/operator/lib/operator_app.dart`): dashboard, items list, item detail,
QR scan, add item, approvals (`/approvals`), issues (item detail + Alerts tab),
bulk QR print, reports, categories, Excel import. So Track B only adds the
missing on-the-go pieces, shown **only when the account holds `admin`**
(`PermissionService.hasPermission(perms, 'admin')`, `lib/services/permission_service.dart`).

| Mobile admin feature                        | How                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin hub (KPIs + shortcuts)                | New `lib/screens/admin/mobile_admin_hub_screen.dart`: compact KPI tiles (total items, pending approvals, open issues, unassigned, active users) + links to Approvals, Users, Open issues, Scan. Extract the stat computations from `super_admin_dashboard_screen.dart` into a small shared helper instead of duplicating them.                                                                                                                          |
| Entry point                                 | An "Admin" card on `DashboardScreen` and an "Admin" row on `ProfileScreen`, admin-only. **Not** a 5th tab: `RootShell` (`lib/screens/home/root_shell.dart`) is a fixed 2 + QR FAB + 2 layout.                                                                                                                                                                                                                                                           |
| Users: enable/disable, change a user's role | Reuse `UserManagementScreen` (`lib/screens/admin/user_management_screen.dart`) with an `allowCreate: false` flag; creating users and editing role definitions stay web-only. Calls go through the existing `UserProvisioningService.setUserRole` / `setUserDisabled` (`lib/services/user_provisioning_service.dart`). Fix in the shared screen at the same time: email read-only, role shown by name, no `ensureDefaultPermissionSets()` on every open. |
| Asset edit                                  | Add `/items/edit` → existing `EditItemScreen`, guarded with `admin` so operators' behaviour doesn't change.                                                                                                                                                                                                                                                                                                                                             |
| Approvals, scan/lookup, issues              | Already present — linked from the hub.                                                                                                                                                                                                                                                                                                                                                                                                                  |

Changes:

- `apps/operator/lib/operator_app.dart`: add providers the reused screens
  `read<>()` (`UserService`, …); add `admin`-guarded routes `/admin/hub`,
  `/admin/users`, `/items/edit`; narrow the existing "`/admin*` is only available
  in the Admin portal" fallback so it doesn't catch these.
- `lib/screens/dashboard/dashboard_screen.dart`,
  `lib/screens/profile/profile_screen.dart`: admin-only entry points.
- `apps/operator/test/routing_test.dart`: new routes resolve for admins, refused
  for an operator without `admin`.

Security: no rules/functions changes — an admin on mobile makes the same writes
as on web, and the callables already enforce admin + "not on yourself".

Keep-in-sync rule (two admin UIs): mobile admin is this **fixed, short list**.
New admin features land on web only unless deliberately added to this table.

## Not ported (with reason)

- **Vehicle check-outs / vehicle maintenance screens**: read-only views of
  `vehicle_checkinout` / `vehicle_maintenance`, which **nothing in the codebase
  writes**. Rebuild when a fleet workflow exists.
- **Sub-department management**: `subDepartments` / `sub_departments` and
  `HierarchyService` are dead code; sub-department stays the free-text item
  field. (Collections stay visible in Data Audit.)
- The no-op staff role dropdown (see Phase 1).

## Hosting & deploy

- New Hosting site `qauto-dam-admin` in project `qauto-dam` (created with
  `firebase hosting:sites:create` — will confirm before running), mapped via a
  `hosting` target `admin` in `.firebaserc`.
- `firebase.json` gains `hosting: [{ target: "admin", public: "admin-portal/dist",
rewrites: [{source: "**", destination: "/index.html"}], headers: … }]`:
  CSP (self + Firebase/Google APIs + reCAPTCHA), `frame-ancestors 'none'`,
  HSTS, `Referrer-Policy`, `index.html` no-cache, hashed `/assets/**` immutable.
- Console: add `qauto-dam-admin.web.app` (and any custom domain) to Auth →
  Authorized domains and to the reCAPTCHA key's domains.
- Deploy: `cd admin-portal && npm run build` →
  `firebase deploy --only hosting:admin --project qauto-dam`. Add a
  `deploy:admin` line to README's "Deploy" section; functions first when
  `syncRoleHolders` ships.

## Decisions I made (say so at approval if you want them different)

- Excel-import value stays in `customFields.currentValue` (finance's field), and
  reports/analytics show it as a separate **Current value** next to purchase
  price, rather than silently re-labelling it.
- "Tagged" = has a QR (`qrCodeUrl`) **or** `isTagged == true`.
- Currency is QAR everywhere.
- No delete for users (disable only), same as today.

## Follow-ups (not in v1)

- Real asset-ID uniqueness (lock docs or a `createItem` callable used by all
  three apps), plus a rule that history `actorId` can't be `'system'`.
- Field-level split of finance vs operator item writes (`KNOWN` F24/F32/F33 in
  `security_tests/rules_and_functions.test.mjs`).
- Changing a user's login email (needs an Admin-SDK callable).
- Aggregate queries + search service if the item count outgrows client-side.

## Prerequisite

Branch `qa-fixes` has ~90 staged, uncommitted files. Land/commit that first,
then do this work on a new branch (`admin-portal`) off it.

## Verification

- **Portal unit/parity tests**: `cd admin-portal && npm run lint && npm run
typecheck && npm test` — includes the ported Dart cases and contract fixtures.
- **Contracts both sides**: `flutter test test/contracts` from the repo root.
- **E2E on emulators** (`demo-qa`, seed pattern from
  `security_tests/user_admin.test.mjs`): `npm run e2e` =
  `firebase emulators:exec --only auth,firestore,storage,functions --project demo-qa
"node tests/e2e/seed.mjs && playwright test"`. Covers: admin admitted /
  operator refused / disabled user signed out; create user → temp password;
  change role; disable; role sync; create asset → item + history in one write;
  approve/reject; bulk assign; CSV content; label PDF generated.
- **Security suite stays green**: `cd security_tests && npm test` (+ new
  `syncRoleHolders` checks).
- **Track B**: `cd apps/operator && flutter test` (routing test) and
  `flutter analyze --no-fatal-infos`; on a device, sign in as admin → Admin hub
  visible; as operator → hidden and `/admin/users` refused.
- **Cross-app checks (manual, must pass before cutover)**: a label printed from
  the portal, scanned with the Operator Android app, opens the right asset; an
  asset created in the portal displays correctly in Operator and Finance; the
  quarterly PDF for the same seed data matches the Flutter one figure-for-figure.
- **Production smoke test** after deploy: login with App Check on, dashboard
  counts match Data Audit, one read-only browse of each page.
