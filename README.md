# Pandu

**A teacher's class records, attendance, schedule, lessons and student app in one place.**

Pandu has two parts:

- **The teacher app** (Windows desktop): class records that compute grades the school's way, attendance, schedule and tasks, syllabus, materials and a question bank, reports, announcements, assignments and messages. It works offline; everything is stored on the teacher's computer and synced when online.
- **The student website** (phone-friendly, on Vercel): students join each class with its code and their student number, read announcements, download materials, see **only their own** published grades and attendance, hand in work and chat with the teacher.

Every new teacher gets a 30-day free trial at sign-up, with no card. After it, Basic stays free and student features need the ₱299 monthly subscription. A teacher who subscribes during the trial keeps the remaining free days: checkout asks Polar to hold the first charge until the trial ends.

### Polar billing

Create a fixed recurring monthly product in Polar at ₱299 with no free trial configured (the app manages the trial), visibility Private, and the organization's default tax behavior set to Inclusive. Set `POLAR_TEACHER_PRODUCT_ID`, `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY` in Vercel. The Polar token needs checkout write, customer read, and customer session write access. Point a raw Polar webhook for `customer.state_changed` at `/api/polar-webhook` and apply `supabase/schema.sql` before enabling checkout. Applying the schema keeps existing access: accounts the administrator made free become complimentary, trials from Pandu 1.0.7 and earlier run to their original end date without a charge, and paid periods stay. Use **Make complimentary** on `/admin` to give a teacher student features at no charge.

A daily Vercel reminder job (9:00 AM Philippine time) sends one email when a free trial enters its last seven days: teachers who subscribed are told when their card is charged, and everyone else that nothing is charged and how to subscribe. It runs once a day because Vercel's Hobby plan doesn't allow more frequent cron jobs. Chats are end-to-end encrypted (`src/shared/e2ee.js`); each person unlocks them with a 6-digit chat PIN, guarded by `api/e2ee-pin.js`. Set `PIN_PEPPER` in Vercel to a long random secret (at least 32 characters) before anyone turns on encrypted chat, and never change it afterwards, or everyone's PIN stops working. Emails go through Brevo. Configure `CRON_SECRET`, `BREVO_API_KEY` (restricted key with Transactional email access) and `BILLING_EMAIL_FROM`, such as `E-Pandu <you@gmail.com>`, using a sender verified in Brevo. Until you authenticate your own domain in Brevo, it shows a Brevo address in place of a free Gmail address. Each daily run uses the key, so Brevo's 90-day inactivity expiry doesn't disable it; the key's own expiry date still applies. Polar can also send its built-in reminder three days before the trial ends.

For a sandbox deployment, set `POLAR_ENV=sandbox` and `POLAR_SUPABASE_URL` to a separate test project. Configure the test app to use that project's public settings and the sandbox Vercel site. Keep secrets in Vercel. Check a sandbox checkout, webhook delivery, renewal, and cancellation before enabling live payments.

## Download

Get the newest direct-download installer from [Releases](../../releases/latest): the `-setup.exe` or `.msi`.

### Microsoft Store

Reserve **E-Pandu** in Partner Center. Under Product identity, copy **Package/Identity/Name**, **Package/Identity/Publisher** and **Package/Properties/PublisherDisplayName** into GitHub Actions variables `EPANDU_STORE_PACKAGE_NAME`, `EPANDU_STORE_PUBLISHER` and `EPANDU_STORE_PUBLISHER_DISPLAY_NAME`. Set `EPANDU_STORE_PRODUCT_ID` to the Store product ID for the in-app update link.

Run **E-Pandu Store package** with **Require the registered Partner Center package identity** selected. Upload its MSIX to Partner Center. Builds without a Partner Center identity produce a `-preview.msix` for package validation. Store installations receive updates from Microsoft Store.

Use the deployed `/privacy.html` page as the listing's privacy URL. The Win32 desktop package needs `runFullTrust` to use Tauri and store the teacher's SQLite data and files locally. In certification notes, provide a dedicated synthetic teacher login and describe how to test Basic and an enabled subscription without making a real payment. Verify the Store-signed installation through a flight before publishing to everyone.

## How the parts connect

```
Teacher app (Tauri + Rust + SQLite, offline)  ──sync──►  Supabase (Postgres + Auth + Storage)  ◄──  Student website (Vercel)
```

- The teacher's full records stay on their computer. Only what students need goes to the cloud: classes, class lists, announcements and files, assignments, **published** grade snapshots, and messages.
- Privacy is enforced in the database with row level security (`supabase/schema.sql`): teachers see only their classes; students see only classes they joined and only their own grades, work and private messages. An ended trial or subscription blocks changes from that teacher.

## Setting up the cloud (once)

1. Supabase → SQL Editor → paste `supabase/schema.sql` → Run. (Running it again is safe.)
2. Supabase → Authentication → Sign In / Providers → Email: turn off **Confirm email** (optional, makes sign-up instant).
3. Vercel → import this repository. `vercel.json` builds the student website; the admin page is at `/admin`.
4. GitHub → Settings → Secrets and variables → Actions → add `TAURI_SIGNING_PRIVATE_KEY` so installed copies update themselves, and `WEB3FORMS_KEY` (from web3forms.com) to also get each feedback and payment request by email.

The Supabase address and publishable key are in `src/shared/config.js` (the publishable key is meant to be public).

## Development

```bash
npm install
npm run tauri dev                 # teacher desktop app
npm run bridge & npm run dev      # teacher app in a browser at http://localhost:5174/?devaccount
npm run web:dev                   # student website at http://localhost:5175
npm run test:rust                 # local store tests
node tests/e2e.mjs                # teacher app end to end (bridge + dev running)
node tests/web-e2e.mjs            # student website with a pretend cloud
# database rules, on a local PostgreSQL:
cat supabase/test/stubs.sql supabase/schema.sql supabase/test/policies.sql | psql -v ON_ERROR_STOP=1 -d test
```

Layout: `src/` teacher app (plain JavaScript: `views.js` screens, `main.js` actions, `cloud.js` account and sync, `grades.js` computation), `src-tauri/` local store and desktop shell, `web/` student website and admin page, `supabase/` database schema and its tests.

## Releasing

Pushing to `main` builds the Windows installers and attaches them to the release for the version in `src-tauri/tauri.conf.json`. Raise the version (also in `Cargo.toml` and `package.json`), edit `RELEASE_NOTES.md` and `UPDATE_NOTES.md`, and installed copies offer the update. Vercel redeploys the student website on every push.

Developed by Fatima Reedzqha Asaad.
