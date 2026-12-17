# Security and Privacy Specification

- Local MVP data stays in the browser profile and is not shared between devices or users.
- Do not enter bank credentials, card data, Aadhaar, PAN, or unnecessary resident personal information.
- Hosted member editing and account data must require authentication and server-side role checks. Guest mode is an empty UI preview and must not read or write Supabase data. Do not grant anonymous access to expenses, notes, receipts, member accounts, or audit history.
- Treasurer can create and edit transactions; committee admins can manage configuration; residents may receive read-only published reports if explicitly enabled.
- Use HTTPS, secure cookies, CSRF protection where applicable, rate limiting, input validation, and least-privilege database credentials.
- Keep an immutable audit history for financial changes in production.
- Back up the database and test restoration regularly.
- Do not expose receipt files publicly; use authorization-controlled downloads.
- Log security events without logging secrets or sensitive personal data.
