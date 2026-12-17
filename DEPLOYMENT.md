# Green Hills Mega City member portal

The Vite React application is deployed as a static site (Vercel or GitHub Pages). Supabase provides PostgreSQL, invitation-only password sign-in, private Storage, and row-level security (RLS). The browser uses only a Supabase project URL and publishable/legacy anon key. Never place a Supabase secret or `service_role` key in frontend variables or source.

## Configure Supabase

Expense rows are browser-local in hosted mode. Supabase is used for authentication, member roles, shared block configuration, and private receipt storage. Expense data does not sync between browsers or members.

1. In **SQL Editor**, apply migrations `202612170001_shared_finance.sql`, `202612170002_auth_guardrails.sql`, `202612170003_private_expense_receipts.sql`, `202612170005_revoke_public_guest_reports.sql`, and `202612170006_browser_only_expenses.sql` in that order. Do **not** apply `202612170004_public_guest_reports.sql`; it is superseded. Migration 006 revokes browser API access to expense rows and expense audit history without deleting existing rows. Guest preview loads no expense records.
2. In **Project Settings > API**, copy the Project URL and publishable key (or legacy `anon` key). Do not use an `sb_secret_` or `service_role` key in the browser.
3. In **Authentication > Providers / Settings**, enable Email and password, turn off public sign-ups, require strong passwords, and set the production Site URL and allowed redirect URL. Password reset and MFA are not implemented in this app yet.
4. In **Authentication > Users**, create the initial administrator account, set a temporary password, and copy the user's UUID. Add the admin role with SQL:

   ```sql
   insert into public.app_members (user_id, role)
   values ('REPLACE-WITH-AUTH-USER-UUID', 'admin');
   ```

5. Create other accounts in **Authentication > Users** and assign each UUID one of `member`, `treasurer`, or `admin` in `public.app_members`. Only a trusted Supabase project administrator should change roles.

Expense rows are stored only in each browser and do not sync between members or devices. Treasurers and admins can edit the current browser expenses; members remain read-only. Supabase authenticates accounts, enforces member roles, stores shared block configuration, and hosts private receipt files. Only admins can change block flat counts.

## Local development

Copy `.env.example` to `.env.local` and enter the values from Supabase:

```dotenv
VITE_APP_MODE=cloud
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

In PowerShell, run `npm.cmd install` and `npm.cmd run dev`. Use `VITE_APP_MODE=local` with the Vite dev server for isolated, browser-only development. A production build fails closed unless cloud mode and valid Supabase settings are configured.

## GitHub Pages deployment

The workflow in `.github/workflows/deploy-pages.yml` builds cloud mode and publishes `dist` when `main` changes.

1. In **Repository > Settings > Secrets and variables > Actions > Variables**, configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
2. In **Repository > Settings > Pages**, select **GitHub Actions** as the build/deployment source.
3. Push to `main` and wait for the workflow build and deploy jobs to succeed. The member portal is at `https://santoshgajawad.github.io/GreenHillsMegaCity/`.
4. Set the Supabase Auth Site URL to that address and add it to allowed redirect URLs.

The publishable key is expected to be present in the frontend bundle; RLS protects database records. Never expose a Supabase secret or `service_role` key.

## Vercel deployment

For a Vercel project connected to this repository, set the following in **Project Settings > Environment Variables** for the Production environment (and Preview only if those builds should access a separate, non-production Supabase project):

```dotenv
VITE_APP_MODE=cloud
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Use `npm run build` as the build command and `dist` as the output directory. Do not add a Supabase secret or `service_role` key. Apply all migrations listed above, then push the code to the branch configured for Vercel Production and wait for its build/deployment to complete. Vite embeds `VITE_` variables during the build, so changing an environment variable also requires a fresh deployment. Add the exact Vercel site URL to Supabase Auth **Site URL** and **Redirect URLs**.

Before rollout, confirm all migrations ran successfully. Test expense import and backup/restore in the browser. Test a small PDF or image upload with a treasurer account, then verify a member can view (but cannot upload) the receipt.

## Security and data notes

- Session tokens are scoped to per-tab `sessionStorage`, not persistent `localStorage`; sessions are cleared on sign-out or expiry. The app accepts HTTPS Supabase URLs in production and rejects secret/service-role keys.
- Membership is rechecked when the tab returns to focus and periodically. Supabase remains the authorization boundary for account, configuration, and receipt access. Expense entries stay in the current browser and are not database-backed or automatically synchronized.
- Set `active = false` in `app_members` to revoke a departed member's database access. Do not point preview builds at the live finance database.
- Browser expense data does not transfer between users or devices. Export JSON backups regularly. Existing database expense records are preserved by migration 006 but are no longer read by the application.
- Password reset, MFA, in-app user administration, audit-history browsing, and tested restore automation are not included. Use database backups and test restores before relying on the ledger for real accounting.
