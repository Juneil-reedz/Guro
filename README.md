# Pandu

**A teacher's class records, attendance, schedule, lessons and student app in one place.**

Pandu has two parts:

- **The teacher app** (Windows desktop): class records that compute grades the school's way, attendance, schedule and tasks, syllabus, materials and a question bank, reports, announcements, assignments and messages. It works offline; everything is stored on the teacher's computer and synced when online.
- **The student website** (phone-friendly, on Vercel): students join each class with its code and their student number, read announcements, download materials, see **only their own** published grades and attendance, hand in work and chat with the teacher.

Teachers get a 30-day free trial, then ₱299 a month. The administrator manages subscriptions on `/admin`.

### Pandu Free for Windows

Pandu Free uses the same Pandu sign-in. An internet connection is required to create an account or sign in. On that Windows account, Pandu Free remembers the signed-in teacher so they can reopen the app offline. Signing out requires signing in online again.

The Free edition keeps its own local class records, files, profile, and backups. It includes gradebooks, attendance, class notes, assignments, lessons, tasks, and reports. The paid desktop edition connects to the student website and uses a separate data folder. Signing in to both editions does not copy records between them.

`npm run free:build` builds the Free frontend. On Windows, `npm run free:desktop` builds the separate executable. The **Build Pandu Free** workflow produces that executable and a preview MSIX. To build the Store submission package, dispatch the workflow with the package name, publisher identity, and publisher display name from Partner Center.

### Polar billing

Create a fixed recurring monthly product named Pandu Teacher Pro in Polar at ₱299. Pandu runs the trial itself. Set `POLAR_TEACHER_PRODUCT_ID`, `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY` in Vercel. The Polar token needs checkout write, customer read, and customer session write access. Point a raw Polar webhook for `customer.state_changed` at `/api/polar-webhook` and apply `supabase/schema.sql` before enabling checkout.

For a sandbox deployment, set `POLAR_ENV=sandbox` and `POLAR_SUPABASE_URL` to a separate test project. Configure the test app to use that project's public settings and the sandbox Vercel site. Keep secrets in Vercel. Check a sandbox checkout, webhook delivery, renewal, and cancellation before enabling live payments.

## Download

Get the newest installer from [Releases](../../releases/latest): `Guro_x.y.z_x64-setup.exe` (recommended) or the `.msi`.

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
