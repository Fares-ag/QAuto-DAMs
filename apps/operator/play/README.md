# Publishing the Operator app on Google Play

The Operator app is published as **Q Auto DAM**, package
`com.qauto.dam.operator`, from Q-Auto's organization developer account. The
package name is permanent once the first release is uploaded.

## What is already set up

| Item                   | Where                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package name, app name | `android/app/build.gradle.kts` (`applicationId`), `AndroidManifest.xml` (`android:label`)                                                                  |
| Firebase Android app   | "Q Auto DAM (Operator)" in project `qauto-dam`; `android/app/google-services.json` and `lib/firebase_options.dart` point at it                             |
| Upload key             | `secrets/qauto-dam-upload.jks` (alias `upload`) with its passwords in `secrets/qauto-dam-upload.key.properties`. Neither is in git.                         |
| Signing                | `android/key.properties` (a copy of the file above, not in git) makes release builds sign with the upload key. Without it they fall back to the debug key. |
| Icons and store art    | `play/make-graphics.mjs` draws the launcher icons, `graphics/icon-512.png` and `graphics/feature-graphic-1024x500.png` from `assets/QAuto Logo.svg`        |
| Screenshots            | `graphics/screenshots/`: six 1080×1920 mockups (phone frame plus headline) made by `make-screenshots.mjs` from the raw captures in `graphics/raw/`, which `capture-screens.cjs` takes from demo data on the local emulators, never real records. The item photos are generated stock-style pictures in `demo-photos/`, not photos of real assets |
| Privacy policy         | `web/privacy.html`, served at https://qauto-dam.web.app/privacy.html once the Operator web app is deployed                                                 |
| Reviewer sign-in       | An operator account `play-reviewer@qauto-dam.firebaseapp.com` on the live project; its password is in `secrets/play-reviewer.txt`                         |

**Back up the upload key.** Copy `secrets/qauto-dam-upload.jks` and
`secrets/qauto-dam-upload.key.properties` somewhere safe outside this
computer (a password manager or the company vault). If they are lost, a new
upload key can be requested from Google, but it takes days.

## Build a release

Raise `version:` in `apps/operator/pubspec.yaml` for every upload (the number
after `+` must go up each time; `1.0.0+1` is the first release). Then:

```sh
cd apps/operator && flutter build appbundle --release
# → build/app/outputs/bundle/release/app-release.aab
```

## Remaking the store graphics

Needed after a change to the logo or to the screens shown. All scripts use
Chrome through the Playwright installed in `admin-portal/`.

```sh
# 1. App served from the local emulators (Java 21 on PATH; from the repo root)
cd apps/operator && flutter build web --release --dart-define=USE_FIREBASE_EMULATORS=true && cd ../..
firebase emulators:start --only auth,firestore,storage,functions --project demo-qa   # leave running
cd admin-portal && node scripts/seed-emulators.mjs && cd ..
node apps/operator/play/demo-data.cjs                 # extra staff, check-outs, issues, reminders, item photos
(cd apps/operator/build/web && python -m http.server 8090 --bind 127.0.0.1)          # leave running

# 2. Raw captures (412×732 at 3×) into graphics/raw, then the mockups and the feature graphic
node apps/operator/play/capture-screens.cjs
node apps/operator/play/make-screenshots.mjs
node apps/operator/play/make-graphics.mjs
```

Then stop the emulators and the web server. The emulators write large debug
logs in the directory they were started from; delete them.

## In Play Console (first release)

1. **Create app.** Name `Q Auto DAM`, default language English (United
   States), App, Free. Accept the declarations.
2. **App content** (left menu, "Policy and programs → App content"):
   - **Privacy policy:** `https://qauto-dam.web.app/privacy.html`
   - **App access:** "All or some functionality is restricted". Add
     instructions: name `Operator sign-in`, user name
     `play-reviewer@qauto-dam.firebaseapp.com`, password from
     `secrets/play-reviewer.txt`, and the note: "Sign in with these details.
     The account is an operator in Q-Auto's live inventory. Tap the QR
     button to scan an asset label; the camera is only used for scanning
     and photos of assets."
   - **Ads:** No, the app does not contain ads.
   - **Content rating:** start the questionnaire, category "All other app
     types", answer No to every question. Expected rating: Everyone / 3+.
   - **Target audience:** 18 and over only. Not appealing to children.
   - **News app:** No. **Government app:** No. **Financial features:** none.
     **Health:** none. **Data safety:** see below.
3. **Data safety.** Does the app collect or share user data: Yes. Is all
   data encrypted in transit: Yes. Can users request deletion: Yes, through
   their administrator (accounts are created by administrators; the app has
   no sign-up). Declare, all **collected, not shared, required, for App
   functionality and Account management**, none processed ephemerally:
   - Personal info: Name, Email address, User IDs
   - Photos and videos: Photos (asset photos and hand-over signatures)
   - App activity: Other user-generated content (comments, issues,
     check-outs)
4. **Store listing** ("Grow → Store presence → Main store listing"):
   - App name: `Q Auto DAM`
   - Short description (80 characters at most):
     `Scan, check out and track Q-Auto company assets from your phone.`
   - Full description: the text below.
   - App icon: `graphics/icon-512.png`. Feature graphic:
     `graphics/feature-graphic-1024x500.png`. Phone screenshots: the files
     in `graphics/screenshots/`.
   - App category: Business. Contact email: `support@q-auto.com`.
5. **Test first (recommended).** "Test and release → Testing → Internal
   testing → Create new release", upload `app-release.aab`, accept Play App
   Signing when asked, add yourself as a tester, install from the opt-in
   link and sign in once.
6. **Production.** "Test and release → Production → Create new release",
   add the same bundle from the library (or promote the internal release),
   release notes `First release.`, choose the countries (Qatar at least),
   then "Send for review". Review usually takes a few days for a new app.

### Full description

```
Q Auto DAM is Q-Auto's digital asset manager for the people who handle the company's equipment, vehicles and tools every day.

• Scan an asset's QR label to open it straight away
• See every asset with its status, location, department and who holds it
• Check assets out to a colleague with a due date and an on-screen signature, and check them back in
• Report problems with an asset and follow them until they are resolved
• Run stocktakes and see what is overdue or needs attention today
• Add photos and notes, and see each asset's full history

The app is for Q-Auto staff. Accounts are created by Q-Auto administrators; there is no public sign-up.
```

## After the first upload

- **App signing key for Firebase:** in Play Console, "Test and release →
  App integrity → App signing", copy the SHA-256 of the **app signing key**
  and add it in Firebase console → Project settings → the "Q Auto DAM
  (Operator)" Android app → Add fingerprint. Also register the app for App
  Check (Play Integrity) there before App Check enforcement is ever turned
  on; it is off today, so the app works without this step.
- **Reviewer account:** once the app is approved you can disable
  `play-reviewer@qauto-dam.firebaseapp.com` on the portal's Users page.
  Re-enable it before submitting an update that changes sign-in, or Google
  may reject the update.
