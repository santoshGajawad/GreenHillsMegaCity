# Codex Implementation Plan

Read `AGENTS.md` and every file in `specs/` first. Then work in these phases.

## Phase 1 — Review the starter
- Inspect the existing React app.
- Identify any missing requirements and explain the plan.
- Run `npm install` and `npm run build`.

## Phase 2 — Accounting engine
- Move accounting calculations into a pure domain module.
- Use integer paise and largest-remainder allocation.
- Implement deterministic debtor-creditor settlement.
- Add unit tests for every case in `TEST_PLAN.md`.

## Phase 3 — Transaction management
- Add edit support and audit history.
- Add robust validation and duplicate-entry warning.
- Keep actual settlement payments separate from suggested settlements.

## Phase 4 — Reports
- Add year selector and month-by-month block report.
- Add category report and print-friendly report.
- Add XLSX export only if a suitable maintained library is selected; retain CSV export.

## Phase 5 — Production readiness
- Propose authentication, database schema, migrations, roles, backups, and Docker Compose.
- Do not migrate to a hosted backend or deploy without explicit approval.
- Document local setup, tests, backup, restore, and limitations.

## First prompt
"Read AGENTS.md and all Markdown files under specs/. Review the current starter application against them. Do not change code yet. Return a prioritized implementation plan, identify accounting ambiguities, and list build/test commands."
