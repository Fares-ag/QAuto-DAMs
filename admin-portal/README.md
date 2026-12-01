# Q-Auto Admin portal (web)

The administrator's back office for Q-Auto Inventory: users and roles, assets,
approvals, organisation data, reports. A React single-page app that talks to
the same Firebase project as the Flutter apps.

It is replacing `apps/super_admin` (the Flutter-web admin portal). Until it
reaches parity, both exist. The plan and the phase list are in
[docs/PLAN.md](docs/PLAN.md).

**Status: feature-complete (Phases 0 to 4), live at
<https://qauto-dam-admin.web.app>.** Sign-in and the access gate, dashboard,
assets (list, add, edit, check-out and check-in, approvals, QR labels), people
and access (users, roles, staff), organisation (departments, locations,
categories), reports, analytics, Excel import, data audit and settings.
`apps/super_admin` has not been retired yet (Phase 5).

## How it fits with the rest of the repo

- There is no server. The portal signs in with Firebase Auth and reads and
  writes Firestore and Storage directly, as the signed-in administrator.
  `firestore.rules`, `storage.rules` and the callable functions in
  `functions/` are the only backend, and `security_tests/` covers them.
- The Operator and Finance apps (Flutter) use the same collections, so the
  portal reads documents the way the Flutter models do
  (`lib/models/firestore_models.dart`) and must write them in the same shape.
  `contracts/fixtures/models.json` at the repo root pins that: the same
  fixture is run through the Dart models and the TypeScript readers.
- This is an npm project like `functions/` and `security_tests/`. It is not
  part of the Dart workspace.

## Requirements

- Node 22 or newer
- For the emulators: the Firebase CLI and Java 21

## Run it locally

`npm run dev` only ever talks to the local Firebase emulators
(`.env.development`), never to production.

```sh
npm install
cd ../functions && npm install && cd ../admin-portal   # once, for the functions emulator

npm run emulators      # terminal 1: Auth, Firestore, Storage, Functions
npm run seed           # terminal 2: demo accounts and inventory
npm run dev            # http://localhost:5173
```

Seeded accounts (password `Passw0rd!`):

| Email                                       | What it shows                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| `admin@qauto.test`                          | An administrator                                                                 |
| `operator@qauto.test`, `finance@qauto.test` | Refused: not an administrator                                                    |
| `disabled@qauto.test`                       | A disabled account                                                               |
| `legacy@qauto.test`                         | An old profile with a role name but no permissions list: admitted with a warning |
| `noprofile@qauto.test`                      | A sign-in nobody provisioned: refused                                            |

The seed (`scripts/seed-data.mjs`) also includes the awkward shapes found in
real data: department and category names stored where ids belong, statuses
that are not statuses, an asset with no name.

To point a local build at the real project instead, create `.env.local` (see
`.env.example`). The top bar then shows a "Live: qauto-dam" badge.

## Checks

```sh
npm run typecheck
npm run lint
npm test               # unit tests (Vitest)
npm run e2e            # browser tests against the emulators (Playwright)
```

`npm run e2e` starts the emulators, seeds them, starts the dev server and runs
the tests. It needs a browser: either `npx playwright install chromium` once,
or set `PW_CHANNEL=chrome` (or `msedge`) to use one already installed.

Before a release, also run the browser tests against a production build
served under the live site's security headers. The dev server sends none, and
a header can block things the tests would otherwise never notice (it did with
PDF generation):

```sh
npx vite build --mode development && CSP_CHECK=1 npm run e2e
```

The shared contract also has a Dart half. From the repo root:

```sh
flutter test test/contracts
```

Run both halves whenever a model or a reader changes.

## Layout

```
src/
  lib/          firebase.ts (init, App Check, emulators), permissions, item status, formats
  auth/         access.ts (who gets in; pure, unit-tested), auth-store.ts (session state)
  data/
    schema/     readers for each collection: tolerant, never throw
    live-collection.ts   one live listener per collection, shared by all screens
    collections.ts       the collections and their hooks
    resolve.ts           id-or-name lookups for legacy references
    functions.ts         typed wrappers for the callable Cloud Functions
  components/   ui/ (shadcn/ui primitives), app-shell/, data-table, shared pieces
  routes/       file-based routes (TanStack Router); _app.tsx guards the signed-in pages
scripts/        emulator seed
tests/unit/     Vitest
tests/e2e/      Playwright
```

Things worth knowing before changing code:

- **Access.** `src/auth/access.ts` is a port of the Flutter `PortalAccessGate`
  and `PermissionService`. The route guard keeps non-admins out of the UI; the
  security rules are what protect the data.
- **Reading documents.** Use the readers in `src/data/schema`. Firestore holds
  years of mixed data (strings stored as maps, several names for one field,
  dates as text). A reader must never throw: one bad document must not break
  a list.
- **References.** `departmentId`, `categoryId` and `locationId` are usually
  document ids but can be names. Always go through `src/data/resolve.ts`.
- **Statuses.** Compare through `normalizeStatus()` (`src/lib/item-status.ts`):
  legacy `available` means `active`.
- **UI primitives.** `src/components/ui` is generated by the shadcn CLI
  (`npx shadcn add <name>`) and left as generated.

## Environment variables

See `.env.example`. None are secret: the Firebase web config is public by
design, and it is the same config as `lib/firebase_options.dart`.
`.env.development` and `.env.production` are committed; `.env.local` and
`.env.*.local` are ignored.

`VITE_RECAPTCHA_SITE_KEY` turns on App Check, the same switch as
`RECAPTCHA_SITE_KEY` in the Flutter builds. Without it the portal runs with
App Check off and says so in the browser console.

## Build and deploy

```sh
npm run build          # type-checks, then writes dist/
```

The portal is not deployed anywhere yet, and the repo's `firebase.json` has no
hosting block for it. [docs/HOSTING.md](docs/HOSTING.md) has the steps:
creating the Hosting site, the config to add (with security headers), the
console settings, and the deploy command.
