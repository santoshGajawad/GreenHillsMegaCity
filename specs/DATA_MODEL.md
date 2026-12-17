# Data Model

## Society configuration
- `id`
- `name`
- `currency` (INR)
- `blocks[]`: code, display name, flat count, active flag

## Expense transaction
- `id` (UUID)
- `society_id`
- `transaction_date` (ISO date)
- `accounting_month` (YYYY-MM)
- `paid_by_block_id`
- `vendor_or_payee`
- `category`
- `amount_paise` (integer)
- `description` / `notes`
- `receipt_path` (nullable; relative path in the private Supabase `expense-receipts` bucket)
- `created_at`, `created_by`, `updated_at`, `updated_by`

## Settlement (calculated; not a payment record)
- `month`
- `from_block_id`
- `to_block_id`
- `amount_paise`
- `calculation_version`

## Future payment/settlement record
If the society later wants to track actual settlement payments, keep them separate from the calculated settlement suggestions. Store payment date, payer block, receiver block, amount, reference, and status. Never alter the original expense ledger to represent a transfer.

## Persistence
- Local MVP: browser localStorage only, with JSON export/import.
- Production: relational database (PostgreSQL or SQLite for a single-server deployment), migrations, backups, authentication, authorization, and audit log.
