# Green Hills Mega City Finance Manager

Open-source starter application for monthly common-expense accounting across three residential blocks.

## Initial configuration
- Block A: 70 flats
- Block B: 85 flats
- Block C: 60 flats
- Total: 215 flats
- Currency: INR

## Run locally

Prerequisites: Node.js 20 LTS (or a currently supported Node.js LTS) and VS Code.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://127.0.0.1:5173`).

Build for production:

```bash
npm run build
npm run preview
```

## Codex workflow
1. Open this folder in VS Code.
2. Open the Codex sidebar and sign in.
3. Ensure Codex can read `AGENTS.md` and the complete `specs/` folder.
4. Paste the first prompt from `specs/CODEX_TASKS.md`.
5. Review the plan, then ask Codex to implement Phase 2, Phase 3, and so on separately.
6. Review every diff and run the build/tests before accepting changes.

## Local and hosted modes
- With `VITE_APP_MODE=local` (the default), data stays in this browser's localStorage and does not sync across people or devices.
- An invitation-only shared portal is prepared with Supabase password sign-in, a shared PostgreSQL expense ledger, role-based database policies, integer-paise storage, and an expense audit log. Configure it using [DEPLOYMENT.md](DEPLOYMENT.md) and the SQL migration in `supabase/migrations/`.
- CSV and Green Hills Mega City Excel expense import, JSON backup/restore in local mode, and monthly/consolidated CSV exports are included. Use the downloadable CSV template in Payments & Expenses for CSV imports.
- Password reset/MFA, in-app account management, and XLSX export are not included. Private PDF/JPG/PNG/HEIC/HEIF receipts are supported in the shared portal after applying the receipt Storage migration; see `DEPLOYMENT.md`.
- The accounting model assumes entries are common expenses paid by a block on behalf of all blocks. Confirm the source spreadsheet's accounting convention before using settlement figures.

## Specification documents
See `specs/` for the [Business Requirements Specification](specs/BUSINESS_REQUIREMENTS_SPEC.md), [User Guide](specs/USER_GUIDE.md), product, accounting, data model, UX, technical, security, test, and Codex implementation specifications. `AGENTS.md` gives project-wide instructions to Codex.

## License
MIT. See `LICENSE`.
