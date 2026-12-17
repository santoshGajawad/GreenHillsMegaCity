# Public member portal deployment

Recommended layout for this repository: GitHub Pages serves the static React application; Supabase provides PostgreSQL, password sign-in, and database row-level security. The browser uses only the Supabase project URL and publishable key. **Never put a `service_role` key in `VITE_*` variables or frontend source.**

## 1. Create the Supabase project

1. Create a Supabase project at <https://supabase.com/dashboard> and save its database password in your password manager.
2. In **SQL Editor**, run `supabase/migrations/202612170001_shared_finance.sql` once.
3. In **Project Settings → API**, copy the Project URL and the publishable key (or legacy `anon` key). Do not copy the `service_role` secret.
4. In **Authentication → Providers / Settings**, enable Email and password, turn off public sign-ups, and set the site's production URL and redirect URL. This application only supports invitation-based password access; password reset and MFA are not implemented yet.
5. In **Authentication → Users**, add the initial administrator user and set a temporary password. Copy that user's UUID. Then run this SQL, replacing the placeholder with the UUID:

   ```sql
   insert into public.app_members (user_id, role)
   values ('REPLACE-WITH-AUTH-USER-UUID', 'admin');
   ```

6. The administrator can create users from **Authentication → Users** and assign each user's role using SQL:

   ```sql
   insert into public.app_members (user_id, role)
   values ('REPLACE-WITH-AUTH-USER-UUID', 'member');
   -- Allowed roles: member, treasurer, admin
   ```

   Members can read the ledger; treasurers and admins can add, edit, and delete expenses; admins can also update the block flat counts. Role changes are limited to a trusted project administrator and are not offered in the public UI.

## 2. Configure and build

For a local cloud-connected preview, create `.env.local` (never commit it) using `.env.example` and set:

```dotenv
VITE_APP_MODE=cloud
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Then run `npm install`, `npm run build`, and `npm run preview`. Keep `VITE_APP_MODE=local` for the isolated browser-only development version.

## 3. Deploy the website

This repository includes `.github/workflows/deploy-pages.yml`. A push to `main` builds the Vite app with `VITE_APP_MODE=cloud` and publishes `dist` to GitHub Pages. For a Free GitHub account, the repository must be public for Pages to be available.

1. In **Repository > Settings > Secrets and variables > Actions > Variables**, add:
   - `VITE_SUPABASE_URL`: the Supabase Project URL.
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable key (or legacy anon key).
2. In **Repository > Settings > Pages**, set the build/deployment source to **GitHub Actions**.
3. Push or merge a commit to `main`, or manually run **Actions > Build and deploy member portal > Run workflow**.
4. Wait for the build and deploy jobs to finish successfully. The project site URL is `https://santoshgajawad.github.io/GreenHillsMegaCity/`.
5. In Supabase **Authentication > URL Configuration**, set the Site URL to that address. Add it to allowed redirect URLs if redirect-based authentication is enabled later.

The publishable key is included in the built frontend and is expected to be public; database row-level security and invitation-only sign-in protect records. Never put a Supabase `service_role` key in repository variables, `VITE_*` variables, or frontend source.

## 4. Apply the database migration

The repository's Supabase GitHub integration must have **Deploy to production** enabled for the `main` branch to apply new SQL migrations automatically. Otherwise run `supabase/migrations/202612170001_shared_finance.sql` once in the Supabase SQL Editor. Confirm that the `expenses`, `app_members`, and `society_config` tables exist before inviting members. If the migration fails, review the Supabase integration's deployment logs or SQL Editor error before publishing the portal.

## Data, permissions, and launch checklist

- Data is stored in a shared PostgreSQL ledger; logged-in members have read access. RLS enforces permissions server-side. Expense inserts, changes, and deletions are written to `expense_audit_log` by a database trigger.
- Money is stored as integer paise. Existing local browser data does not automatically transfer to Supabase. Before loading real records, compare an approved import with the spreadsheet, keep a JSON/CSV export, and have the treasurer verify settlement reports.
- The Pages workflow runs on `main` and is configured for the production Supabase project. Do not add pull-request deployments that use the live finance database; use a separate test project for previews.
- Use HTTPS, invite only known members, enforce strong passwords, and remove departed members by setting `active = false` in `app_members`.
- Supabase Free projects may pause after inactivity and do not have automatic daily backups. For a finance ledger, use a paid plan with backups and periodically download and verify an export. Check current provider pricing before signup.
- This setup does not yet include password reset/MFA, an in-app user administration page, audit history browsing, tested restore automation, or a separate server API. Do not treat deployment as ready for real accounting until the treasurer verifies the import and backup/restore process.
