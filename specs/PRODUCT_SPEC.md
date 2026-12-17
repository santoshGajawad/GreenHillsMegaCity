# Product Specification — Green Hills Mega City Finance Manager

## Goal
Build an open-source web application for managing shared monthly expenses across three residential blocks. It replaces spreadsheet-based manual calculations with consistent entry, reporting, and settlement calculations.

## Society configuration
- Block A: 70 flats
- Block B: 85 flats
- Block C: 60 flats
- Total: 215 flats
- Flat counts must be configurable by an authorized administrator in a future multi-user release.

## Core workflows
1. Select an accounting month.
2. Record each common expense payment: date, paying block, vendor/payee, category, amount, notes, and an optional private receipt attachment (PDF, JPG, PNG, HEIC, or HEIF) in the shared portal.
2a. Import multiple common expenses from the Green Hills Mega City expense workbook or a CSV file.
3. View all entries for a month and correct mistakes with an audit trail in the production release.
4. View each block's flat count, allocation percentage, allocated share, actual paid amount, and net receivable/payable.
5. View suggested inter-block settlement transfers (who pays whom and how much).
6. Export monthly and yearly reports to CSV/XLSX and maintain JSON backups.

## Navigation
- Dashboard
- Payments & Expenses
- Reports & Settlement
- Settings & Backup

## Reports
- Monthly block-wise summary
- Month-by-month yearly summary
- Expense category summary
- Expense register with date, payer block, vendor, category, and amount
- Excess/shortfall report
- Settlement instructions
- Optional future filters by block, category, and date range

## Non-goals for MVP
- Resident-level maintenance billing or collections
- Bank integration or payment gateway
- Automatic bank reconciliation
- Tax/accounting compliance certification
- WhatsApp/SMS notifications

## Acceptance criteria
- All three blocks can be selected as the paying block for every expense.
- The total of block allocations equals the common expense total, subject only to documented paise rounding.
- Net block positions sum to zero within the rounding tolerance.
- Settlement transfers reconcile all positive and negative positions.
- User can navigate to any month with entries and export that month's detail.
- Data persists after browser refresh in the local-only MVP.
