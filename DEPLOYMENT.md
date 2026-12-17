# Green Hills Mega City member portal

GitHub Pages hosts the static React application. Supabase provides PostgreSQL, invitation-only password sign-in, and row-level security (RLS). The browser uses only a Supabase project URL and publishable/legacy anon key. Never place a Supabase secret or `service_role` key in frontend variables or source.

## Configure Supabase

1. In **SQL Editor**, run `supabase/migrations/202612170001_shared_finance.sql`, then `supabase/migrations/202612170002_auth_guardrails.sql`. The second migration adds restrictive active-membership policies, reasserts least-privilege grants, and bounds database inputs.
2. In **Project Settings > API**, copy the Project URL and publishable key (or legacy `anon` key). Do not use an `sb_secret_` or `service_role` key in the browser.
3. In **Authentication > Providers / Settings**, enable Email and password, turn off public sign-ups, require strong passwords, and set the production Site URL and allowed redirect URL. Password reset and MFA are not implemented in this app yet.
4. In **Authentication > Users**, create the initial administrator account, set a temporary password, and copy the user's UUID. Add the admin role with SQL:

   ```sql
   insert into public.app_members (user_id, role)
   values ('REPLACE-WITH-AUTH-USER-UUID', 'admin');
   ```

5. Create other accounts in **Authentication > Users** and assign each UUID one of `member`, `treasurer`, or `admin` in `public.app_members`. Only a trusted Supabase project administrator should change roles.

Members can read the ledger. Treasurers and admins can add, edit, and delete expenses. Only admins can change block flat counts. RLS and database policies enforce these permissions; UI button visibility is only a convenience.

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

## Security and data notes

- Session tokens are scoped to per-tab `sessionStorage`, not persistent `localStorage`; sessions are cleared on sign-out or expiry. The app accepts HTTPS Supabase URLs in production and rejects secret/service-role keys.
- Membership is rechecked when the tab returns to focus and periodically. The database remains the authorization boundary for every read and write.
- Set `active = false` in `app_members` to revoke a departed member's database access. Do not point preview builds at the live finance database.
- Existing browser-only entries do not automatically transfer to Supabase. Preserve a backup and have the treasurer verify imports and settlement reports against the approved source.
- Password reset, MFA, in-app user administration, audit-history browsing, and tested restore automation are not included. Use database backups and test restores before relying on the ledger for real accounting.
