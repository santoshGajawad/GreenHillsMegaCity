# Codex Project Instructions

Read every relevant document in `specs/` before implementing a feature. Treat `PRODUCT_SPEC.md`, `ACCOUNTING_SPEC.md`, `DATA_MODEL.md`, `UX_SPEC.md`, `TECH_SPEC.md`, `SECURITY_SPEC.md`, and `TEST_PLAN.md` as the source of truth.

## Working rules
- Explain the plan before making broad changes.
- Implement in small, reviewable phases.
- Do not silently change accounting rules or flat counts.
- Keep all money calculations in INR and avoid floating-point drift; use integer paise or a decimal-safe approach for production accounting.
- Add tests for every accounting rule and settlement calculation.
- Never fabricate transactions or claim sample data is real.
- Do not add authentication secrets, API keys, or real resident personal data to source control.
- Preserve an audit trail for edits/deletions in any multi-user production version.
- Run the production build and tests after changes; report failures honestly.
- Ask before destructive operations, migrations, external integrations, or production deployment.
- This starter currently uses browser localStorage. Do not describe it as multi-user, backed up, secure for production, or cloud-synced.
