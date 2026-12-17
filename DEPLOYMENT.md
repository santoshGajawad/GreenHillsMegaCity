# Public member portal deployment

Recommended layout: Cloudflare Pages serves the static React application; Supabase provides PostgreSQL, password sign-in, and database row-level security. The browser uses only the Supabase project URL and publishable key. **Never put a `service_role` key in `VITE_*` variables or frontend source.**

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

1. Push this repository to a private GitHub repository controlled by the society.
2. In Cloudflare Pages, create a project from that repository. Use build command `npm run build` and output directory `dist`.
3. Add the three variables above in the Pages project's **Settings → Environment variables** for Production (and Preview only if you want test deployments connected to a separate test database).
4. Trigger a new production deployment after adding the variables. Set Supabase Auth's Site URL to the resulting `https://<project>.pages.dev` address and add it to allowed redirect URLs.
5. The Cloudflare Pages `*.pages.dev` URL is the member endpoint to share after a successful deploy. Add a custom domain later if desired.

## Data, permissions, and launch checklist

- Data is stored in a shared PostgreSQL ledger; logged-in members have read access. RLS enforces permissions server-side. Expense inserts, changes, and deletions are written to `expense_audit_log` by a database trigger.
- Money is stored as integer paise. Existing local browser data does not automatically transfer to Supabase. Before loading real records, compare an approved import with the spreadsheet, keep a JSON/CSV export, and have the treasurer verify settlement reports.
- Never use a live finance database for Cloudflare Preview deployments. Use a separate test Supabase project or leave preview builds unconfigured.
- Use HTTPS, invite only known members, enforce strong passwords, and remove departed members by setting `active = false` in `app_members`.
- Supabase Free projects may pause after inactivity and do not have automatic daily backups. For a finance ledger, use a paid plan with backups and periodically download and verify an export. Check current provider pricing before signup.
- This setup does not yet include password reset/MFA, an in-app user administration page, audit history browsing, tested restore automation, or a separate server API. Do not treat deployment as ready for real accounting until the treasurer verifies the import and backup/restore process.
