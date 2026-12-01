# Hosting the Admin portal

The portal is a static site (`npm run build` writes `dist/`). It is meant for
Firebase Hosting in the `qauto-dam` project, on its own site so it does not
collide with anything else the project hosts.

**Set up on 2026-12-02.** The site is live at
<https://qauto-dam-admin.web.app>, the config below is in `firebase.json` and
`.firebaserc`, and steps 1 to 3 do not need repeating. To release a new
version, go to step 5. The steps are kept as a record and for setting up
another environment.

## 1. Create the site

```sh
firebase hosting:sites:create qauto-dam-admin --project qauto-dam
```

It will be served at `https://qauto-dam-admin.web.app`. If the name is taken,
pick another and use it everywhere below.

## 2. Point a deploy target at it

`.firebaserc` (repo root), next to the existing `projects` block:

```json
{
  "projects": { "default": "qauto-dam" },
  "targets": {
    "qauto-dam": {
      "hosting": { "admin": ["qauto-dam-admin"] }
    }
  }
}
```

## 3. Add the hosting block

`firebase.json` (repo root), as a new top-level key:

```json
"hosting": [
  {
    "target": "admin",
    "public": "admin-portal/dist",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [{ "source": "**", "destination": "/index.html" }],
    "headers": [
      {
        "source": "**",
        "headers": [
          {
            "key": "Content-Security-Policy",
            "value": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://firebasestorage.googleapis.com https://*.firebasestorage.app; font-src 'self'; connect-src 'self' data: https://*.googleapis.com https://*.cloudfunctions.net https://*.firebasestorage.app https://www.google.com/recaptcha/; frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
          },
          { "key": "X-Content-Type-Options", "value": "nosniff" },
          { "key": "X-Frame-Options", "value": "DENY" },
          { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
          { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=()" },
          { "key": "Strict-Transport-Security", "value": "max-age=31536000; includeSubDomains" }
        ]
      },
      {
        "source": "/index.html",
        "headers": [{ "key": "Cache-Control", "value": "no-cache" }]
      },
      {
        "source": "/assets/**",
        "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
      }
    ]
  }
]
```

What the headers do:

- **Content-Security-Policy** limits the page to its own scripts plus what
  Firebase needs: Auth, Firestore, Storage and App Check under
  `*.googleapis.com`, the callable functions under `*.cloudfunctions.net`,
  item photos from Firebase Storage, and reCAPTCHA for App Check.
  `style-src 'unsafe-inline'` is needed for inline `style` attributes (the
  table's row positions, toasts). `frame-ancestors 'none'` stops the portal
  being framed by another site.
- `'wasm-unsafe-eval'` and `data:` in `connect-src` are for the PDF engine
  (reports and QR labels): its layout code is WebAssembly, loaded from an
  embedded `data:` URL. This allows WebAssembly to compile; it does not allow
  JavaScript `eval`.
- `index.html` is never cached, so a release is picked up on the next load.
  Files under `/assets/` have content hashes in their names and are cached
  for a year.
- When QR label printing lands (Phase 3) the camera stays off; if a scanner is
  ever added to the portal, `Permissions-Policy` needs `camera=(self)`.

Once this block exists, a bare `firebase deploy` also deploys the portal.
Keep using `--only` (as the root README does) so each part ships on purpose.

## 4. Allow the domain

Firebase console, project `qauto-dam`:

- **Authentication → Settings → Authorized domains:** add
  `qauto-dam-admin.web.app` (and any custom domain).
- **App Check**, if enforced: add the same domains to the reCAPTCHA v3 key,
  and build with `VITE_RECAPTCHA_SITE_KEY` set (in `.env.production.local` or
  the build environment).

## 5. Deploy

```sh
cd admin-portal && npm run build && cd ..
firebase deploy --only hosting:admin --project qauto-dam
```

For a release candidate, a preview channel gives a temporary URL without
touching the live site:

```sh
firebase hosting:channel:deploy rc --only admin --project qauto-dam --expires 7d
```

(The preview domain also needs adding to Auth's authorized domains to sign in
on it.)

## 6. Check it

The Content-Security-Policy has not been exercised against production: the
emulators run without it. After the first deploy, sign in on the live site
with the browser console open and click through every page. A blocked request
shows up there as a CSP violation naming the directive to widen.
