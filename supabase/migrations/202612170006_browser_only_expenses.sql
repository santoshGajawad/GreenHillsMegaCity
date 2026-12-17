-- Expense records now live in each member's browser storage only.
-- Keep existing rows intact, but prevent application API roles from reading or
-- writing the expense ledger and its detailed audit history through PostgREST.
revoke all privileges on table public.expenses from public, anon, authenticated;
revoke all privileges on table public.expense_audit_log from public, anon, authenticated;
