# Security and Privacy Specification

- Local MVP data stays in the browser profile and is not shared between devices or users.
- Do not enter bank credentials, card data, Aadhaar, PAN, or unnecessary resident personal information.
- Hosted member editing requires authentication and role checks. Guest mode is an empty UI preview and must not read or write Supabase data. Expense records are browser-local for all users and are never sent to Supabase. Do not grant anonymous access to receipts, member accounts, or audit history.
- Treasurer can create and edit transactions; committee admins can manage configuration; residents may receive read-only published reports if explicitly enabled.
- Use HTTPS, secure cookies, CSRF protection where applicable, rate limiting, input validation, and least-privilege database credentials.
- Existing database expense/audit rows are preserved but browser API roles have no access after migration 006. New app expense edits are not database-audited because expense records remain in local browser storage.
- Back up the database and test restoration regularly.
- Do not expose receipt files publicly; use authorization-controlled downloads.
- Log security events without logging secrets or sensitive personal data.
