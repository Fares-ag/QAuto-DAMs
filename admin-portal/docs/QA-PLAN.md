# Admin portal QA plan

How the Q-Auto admin portal is tested before it replaces the Flutter admin
portal (`apps/super_admin`), and again before each release after that.

The test cases themselves are in [`qa/cases.json`](qa/cases.json). They are
run and recorded on the shared QA checklist page,
https://claude.ai/artifact/RhsnuD94tskzzDUDUhiiky (private until its owner
shares it from the page's Share menu), and the browser tests in `tests/e2e/`
automate as many as they can.

## Scope

Every page, button and flow of the portal at `admin-portal/`:

- Sign-in and access: who gets in, disabled and unprovisioned accounts,
  password reset, deep links, sign-out.
- The app shell: sidebar, mobile drawer, search (Ctrl/⌘K), theme, account
  menu.
- Assets: list, filters, bulk actions, add, edit (including finance edits
  with a signature), the asset page, check-out and check-in, photos, QR
  codes, comments, issues, history, delete.
- Approvals and QR labels.
- People and access: users (create, edit, role, disable, password), roles
  (permissions, applying a role to its holders), staff.
- Organisation: departments, locations, categories.
- Reports (PDF and CSV), analytics, Excel import.
- Data audit and settings.
- What the portal writes, checked against what the Operator and Finance apps
  read (they share the same Firestore data).

Out of scope here: the Flutter apps themselves, except where a portal change
must show up in them correctly (those cases are in the "Works with the
Flutter apps" area).

## How cases are typed

Each case in `qa/cases.json` has one type:

| Type        | Meaning                                                           | Who runs it                        |
| ----------- | ----------------------------------------------------------------- | ---------------------------------- |
| Automated   | A browser test in `tests/e2e/` already checks it                  | `npm run e2e`, on every change     |
| To automate | Will get a browser test; run by hand until it has one             | A tester now, the suite later      |
| Manual      | Needs a person: how it looks, real files, printers, phones, email | A tester, every release            |
| Live smoke  | Run on the live site after a deploy                               | A tester with the QA admin account |

Priorities: **P0** blocks a release (data written wrong, access wrong, a
core flow broken). **P1** must be fixed or accepted before cutover. **P2**
polish.

Reading the code while writing this plan turned up 62 suspected bugs. All of
them are fixed: 58 in the first QA pass and the last four (the offline
notice, adding a reminder, validation messages at the field, and the label
order) in the second. Those cases are marked "Bug fixed: re-check", and
`tests/e2e/qa-regressions.spec.ts`, `tests/e2e/zz-p0.spec.ts` and the unit
tests keep the fixes from coming undone.

Every P0 case that can be automated now has a browser test. Writing them found one more bug, also
fixed: an administrator who was disabled while signed in was left on an error
screen instead of being signed out with the "account disabled" message
(AUTH-31).

## Environments

1. **Local emulators (all cases except live smoke).** Nothing real can break.

   ```sh
   cd admin-portal
   npm run emulators     # terminal 1 (needs Java 21)
   npm run seed          # terminal 2: demo accounts and data; run again to reset
   npm run dev           # http://localhost:5173
   ```

   Accounts (password `Passw0rd!`): `admin@qauto.test` (administrator),
   `admin2@qauto.test` (a second administrator), `operator@qauto.test`,
   `finance@qauto.test`, `disabled@qauto.test`, `legacy@qauto.test` (old
   profile with no permissions list), `noprofile@qauto.test`, plus
   `rana@`, `dalia@`, `karim@` and `viewer@qauto.test`, which the automated
   tests change. The seed also holds the awkward data shapes found in real data:
   department and category names stored where ids belong, the status
   "In Use", legacy "available", an asset with no name, and a name stored as
   a map.

2. **Under the live security headers (automated suite only).** The dev
   server sends no security headers, and a header once blocked PDF
   generation without any test noticing. Before a release:

   ```sh
   npx vite build --mode development && CSP_CHECK=1 npm run e2e
   ```

3. **Live site, smoke only** (https://qauto-dam-admin.web.app). Uses a
   dedicated QA administrator account and a clearly named test asset
   (`QA-SMOKE-…`) that the run creates and then deletes. No other real data
   is changed. The account needs to be created once by an administrator.

## Order of work

1. Re-check the cases marked "Bug fixed: re-check".
2. Run the automated suite: `npm test` (unit), `npm run e2e`, and the
   headers run above. All must pass.
3. Run the P0 manual and to-automate cases on the emulators, then P1, then
   P2.
4. Run the "Works with the Flutter apps" cases with the Operator app on a
   phone and the Finance portal, against the same emulators.
5. Deploy, then run the live smoke cases.
6. Write the to-automate cases as browser tests, so the next release needs
   only the manual and live cases.

## Exit criteria (ready to retire `apps/super_admin`)

- No failed or blocked P0 case.
- Every P1 failure fixed, or accepted in writing with a reason.
- Automated suite green on the dev server and under the live headers.
- Live smoke passed after the final deploy.
- At least one printed QR label scanned successfully with the Operator app.

## Reporting a failure

Mark the case Fail on the checklist and say in its note what you did, what
you saw (the exact message), and which account and record you used. A
screenshot helps; attach it in the team chat with the case ID. Claude can read
the checklist's results directly and turn failures into fixes.
