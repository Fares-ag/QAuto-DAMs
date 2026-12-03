# Q-Auto Inventory (QAuto DAMs)

Asset and inventory management for Q-Auto: QR-labelled assets, check-in/out
with signatures, approvals, finance fields, and reports. Built with Flutter and
Firebase (Auth, Firestore, Storage, Cloud Functions).

## Layout

| Path | What it is |
| --- | --- |
| `lib/` | All shared code: models, services, screens, widgets |
| `apps/operator` | Operator portal (web and Android) |
| `apps/finance` | Finance portal (web only) |
| `apps/super_admin` | Admin portal (web only) |
| `functions/` | Cloud Functions: `createAppUser`, `setUserRole`, `setUserDisabled` |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` | Backend access rules and indexes |

The three apps are thin entry points in one Dart workspace. Each one only lets
in accounts with the right role (see `lib/widgets/portal_access_gate.dart`).

## Requirements

- Flutter 3.50 or newer (the Android build needs Gradle 9.5 / AGP 9.3, which
  that version provides)
- Node 24 and the Firebase CLI, for Cloud Functions and deploys (Cloud
  Functions no longer accepts Node 20 deploys)

## Run

```sh
flutter pub get                      # once, from the repo root

cd apps/operator    && flutter run -d chrome
cd apps/finance     && flutter run -d chrome
cd apps/super_admin && flutter run -d chrome

# Operator on Android
cd apps/operator && flutter run -d <device-id>
```

### Against the local emulators

Add `--dart-define=USE_FIREBASE_EMULATORS=true` to any `flutter run` or
`flutter build` to point an app at the Firebase emulators (project `demo-qa`,
ports from `firebase.json`) instead of the live project. Nothing real can be
changed that way. Start and fill them from `admin-portal/`
(`npm run emulators`, then `npm run seed`), then sign in as
`operator@qauto.test` / `Passw0rd!`.

```sh
cd apps/operator && flutter run -d chrome --dart-define=USE_FIREBASE_EMULATORS=true
```

On an Android emulator also pass
`--dart-define=FIREBASE_EMULATOR_HOST=10.0.2.2`. If the emulators run on
other ports, pass `AUTH_EMULATOR_PORT`, `FIRESTORE_EMULATOR_PORT`,
`STORAGE_EMULATOR_PORT` and `FUNCTIONS_EMULATOR_PORT` the same way.

## Test

```sh
flutter analyze --no-fatal-infos     # from the repo root
flutter test                         # shared code
cd apps/operator && flutter test     # per app (includes a routing test)
```

### Security rules and Cloud Functions

`security_tests/` runs 111 checks against the Firebase emulators (project
`demo-qa`, so nothing touches production): who can read and write each
collection, Storage uploads, and the `createAppUser`, `setUserRole` and
`setUserDisabled` functions. Needs Java 21 for the emulators.

```sh
cd functions && npm install && cd ..
cd security_tests && npm install && npm test
```

The run fails on any unexpected allow or deny. Open gaps that need a product
decision are listed in `KNOWN` at the top of
`security_tests/rules_and_functions.test.mjs` and are reported, not failed.
Run this before every rules or functions deploy.

## Build

```sh
cd apps/<app> && flutter build web --release --dart-define=RECAPTCHA_SITE_KEY=<key>
cd apps/operator && flutter build apk --release
```

`RECAPTCHA_SITE_KEY` turns on App Check for web. Without it the app runs with
App Check off.

The Android app is published on Google Play as **Q Auto DAM**
(`com.qauto.dam.operator`). For the Play bundle (`flutter build appbundle`),
its signing key and the Play Console steps, see
[apps/operator/play/README.md](apps/operator/play/README.md).

## Deploy the backend

Deploy in this order (the account you are logged in with needs Editor or
Owner on the project):

```sh
cd security_tests && npm test && cd ..        # must pass
cd functions && npm install && cd ..
firebase deploy --only functions --project qauto-dam
firebase deploy --only firestore:indexes --project qauto-dam
firebase deploy --only firestore:rules,storage --project qauto-dam
```

- Functions go first: user management in the app (changing a role,
  disabling an account) calls `setUserRole` and `setUserDisabled`.
- Before the first deploy of these rules, check that everyone who uses the
  app has a `users/{uid}` profile (created from the Admin portal). Accounts
  without one are refused by the rules and by the apps.
- Ship new app builds alongside the rules: older builds write history and
  issues in a shape the new rules refuse.

## Deploy the Operator web app

The Operator web build is served by Firebase Hosting (target `operator`, site
`qauto-dam`, https://qauto-dam.web.app):

```sh
flutter analyze --no-fatal-infos && flutter test      # must pass
cd apps/operator && flutter test && flutter build web --release && cd ../..
firebase deploy --only hosting:operator --project qauto-dam
```

To take it offline again: `firebase hosting:disable --site qauto-dam`.

## Firebase console settings

- **Authentication → Settings → User actions:** turn off "Enable create
  (sign-up)". Accounts are created by admins from the Admin portal. The rules
  already refuse accounts that have no profile, and this closes the door
  fully.
- **App Check:** register a reCAPTCHA v3 key for the web apps and pass it as
  `RECAPTCHA_SITE_KEY` at build time before enabling enforcement.

## Checking items out to staff

From an item page (or after scanning its QR code) an operator taps **Check
out**, picks a staff member from the `staff` list (or types a name for someone
not listed), optionally sets a due-back date, and hands the phone over for the
person's signature. **Check in** records who returned it, with an optional
signature. Both need a connection, because the signature is uploaded first.

- The item carries the live state: `checkedOutBy` (operator uid),
  `checkedOutAt`, `checkedOutToId`, `checkedOutToName`, `dueBackAt` and
  `isAvailable`. These are written only by the check-in/out transaction.
- Each hand-over and return adds a `history` row with the staff name, due
  date and `signatureUrl` (stored under `signatures/{itemId}/`).
- **Checked-out items** (Today → **See all** beside "Due back today") lists
  who has what; overdue and due-soon returns also show on the Alerts tab.
  There are no push or email notifications yet.

## Stocktake

**Stocktake** (Today → Shortcuts → **Stocktake**, needs `manage_items`) counts
a location or department by scanning: each code is marked found, already
counted, or unexpected (belongs elsewhere), and the report lists what is
missing, with a CSV export. Progress is saved to `stocktakes/{id}` as you
scan, so a count can be resumed after closing the app.

## How access works

- A signed-in account is only usable when an admin has provisioned it: it must
  have a `users/{uid}` profile (or a `staff/{uid}` record). A bare Firebase
  Auth account can read nothing.
- Security rules read the `permissions` array on the profile. A role is a
  permission set (`permissionSets/{id}`); `setUserRole` copies its permissions
  onto the profile and sets or clears the `admin` claim.
- Disabling a user disables the Firebase Auth account, revokes its sessions,
  and flags the profile.
