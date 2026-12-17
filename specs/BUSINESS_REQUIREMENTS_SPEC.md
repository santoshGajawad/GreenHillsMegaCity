# Business Requirements Specification

## Document control

| Item | Description |
| --- | --- |
| Product | Green Hills Mega City Finance Manager |
| Society | Green Hills Mega City |
| Version | 1.0 |
| Status | Draft for society review |
| Currency | Indian Rupees (INR) |

This document describes the current application scope and the business rules reflected in the code. It is not a statement that the app is deployed, approved for statutory accounting, or connected to a live society database. Society decisions that still need confirmation are listed below.

## 1. Purpose and business need

Green Hills Mega City has shared expenses across Blocks A, B, and C. The society needs a consistent way to import or record expense entries, compare the amount paid by each block with that block's allocated share, and prepare settlement suggestions. The application is intended to reduce spreadsheet re-entry and manual calculation errors and make the same approved ledger available to authorized members when hosted.

## 2. Objectives and measures

- Maintain one expense register for common expenses paid by a block on behalf of the society.
- Calculate block shares from the configured number of flats and report block credit or shortfall.
- Show suggested transfers that reconcile the reported block balances.
- Import the society expense workbook or a documented CSV format and export useful records for review.
- In hosted mode, provide authenticated member access and enforce write permissions in the database.
- Preserve an audit record of hosted expense and society-configuration changes.

## 3. Stakeholders and roles

| Role | Business responsibility | Application permissions |
| --- | --- | --- |
| Society member | Review shared expense information and reports | Read ledger and reports; export data |
| Treasurer | Maintain the expense register and review calculations | Add, edit, import, and delete expenses; view expense audit history |
| Committee administrator | Maintain access and society configuration | Treasurer permissions plus change block flat counts; view configuration audit history |
| Hosting/database owner | Operate provider projects and backups | Manage provider settings, users, database, and deployment; should be a trusted society representative |

User accounts are invitation-only in hosted mode. Role assignment is currently done by a trusted database/project administrator, not from an in-app user-management screen. Local browser mode has no sign-in or multi-user permissions.

## 4. Business scope

### In scope

- Common expenses paid by one of the three blocks.
- Expense date, accounting month, paying block, vendor/payee, category, amount, and optional notes.
- Import of the Green Hills expense workbook format and CSV files following the downloadable template.
- Monthly dashboard, block allocation and excess/shortfall reporting, settlement suggestions, and consolidated month-range reporting.
- CSV exports for a reporting month, all recorded months, or selected months; local JSON backup/restore; hosted JSON export.
- Hosted sign-in, shared expense/configuration storage, role-based permissions, and database audit logging when deployment is configured.

### Out of scope

- Resident-level maintenance bills, collections, arrears, or personal account balances.
- Bank accounts, payment initiation, payment gateway, reconciliation, or recording completed inter-block transfers.
- Tax, statutory, or certified accounting advice.
- WhatsApp/SMS notifications, password reset/MFA, and in-app user administration. Private expense receipt uploads were added in a later approved scope change.
- Treating income, advances, reimbursements, or inter-block dues as common expenses without an approved accounting rule.

## 5. Society configuration and accounting rules

Default flat counts are:

| Block | Flats | Default allocation basis |
| --- | ---: | ---: |
| A | 70 | 70 / 215 |
| B | 85 | 85 / 215 |
| C | 60 | 60 / 215 |
| **Total** | **215** | **100%** |

For each report period:

1. Total common expenses are summed from the expense entries in the period.
2. Each block's allocated share is calculated in proportion to its configured flat count.
3. Each block's net position is its recorded payments minus its allocated share.
4. A positive position is shown as receivable/credit; a negative position is shown as payable/shortfall.
5. Settlement suggestions match debtors to creditors. They describe suggested transfers only; they do not record a transfer as paid.

The current configuration applies to all displayed historical months. Changing flat counts therefore recalculates historical allocations. Administrators must obtain society approval before changing counts and preserve a backup. Confirm that equal-per-flat allocation and the expense-only treatment match the society's approved accounting practice before relying on any settlement figure.

## 6. Functional requirements

| ID | Requirement | Current application behavior |
| --- | --- | --- |
| BR-01 | A user can select a reporting month. | Month picker controls dashboard, payments, and monthly report. |
| BR-02 | An authorized operator can record a common expense. | Date, paying block, payee, category, amount, and notes are captured. |
| BR-03 | An authorized operator can correct or remove an expense. | Hosted editors and local users can edit/delete. Hosted updates/deletions are audit logged. |
| BR-04 | An authorized operator can import multiple expense entries. | `.xlsx` society workbook and template-based `.csv` are supported. A confirmed import replaces the current browser's expense ledger. |
| BR-05 | A member can review block balances. | Dashboard and monthly report show paid, allocated share, and net position by block. |
| BR-06 | A member can review suggested settlements. | Monthly and consolidated reports show who is suggested to pay whom and how much. |
| BR-07 | A member can review a selected month range. | Consolidated reports calculate combined positions and show monthly positions/transfers. |
| BR-08 | A user can export relevant records. | Monthly CSV, all-month CSV, selected-month CSV, and JSON data export are available. |
| BR-09 | Browser expense data can be backed up and restored. | JSON backup and restore are available to authorized editors in local and hosted modes. |
| BR-10 | Hosted permissions are enforced by the database. | Active members can read; treasurer/admin can change expenses; admin can change flat counts. |
| BR-11 | Hosted changes have an audit trail. | Database triggers write expense create/update/delete and configuration update history. The audit history is not yet browsable in the app UI. |

## 7. Non-functional requirements

- The interface should work on desktop and mobile, use clear labels, and not use color as the only indicator of credit or due status.
- Hosted access must use HTTPS and authenticated accounts.
- Authorization must be enforced by database row-level security, not only by hiding UI controls.
- Only a publishable/anonymous Supabase key may be included in the browser build. A service-role key must remain private and must never be placed in `VITE_*` variables.
- Hosted monetary entries are stored as integer paise. The treasurer must independently verify imported data and settlement reports before using them to direct payments.
- The society must maintain a regular backup and verify that data can be restored.

## 8. Acceptance criteria

1. All expense entries identify Block A, B, or C as payer.
2. Reports use configured flat counts to calculate each block's share.
3. Credit and due positions are clearly labeled, and suggested transfers are not represented as completed payments.
4. The selected month and consolidated period are reflected in the associated figures and export.
5. A hosted member cannot create, edit, or delete expenses through the application/API; a treasurer/admin can.
6. A non-admin cannot change flat counts through the application/API.
7. Hosted expense and flat-count changes create database audit entries.
8. Local browser data is identified as local and is not described as shared or backed up automatically.

## 9. Assumptions, constraints, and decisions required

- The default society configuration remains A=70, B=85, C=60 until changed by an authorized administrator.
- A block payment in the register represents a common expense paid on behalf of all blocks.
- The society must approve the workbook mapping, which source rows are excluded, the equal-per-flat allocation rule, and settlement timing.
- The sample application has not yet been deployed to a live provider. Cloud mode requires a Supabase project, applied migration, configured accounts and roles, and a Cloudflare Pages deployment.
- Confirm whether all members should see the full expense register and vendor details or only summary reports before production launch.
- Confirm the handling of historical flat-count changes, corrections after month close, and duplicate imports.
- Confirm who is authorized to create/disable accounts and who owns provider billing, backups, and recovery.

## 10. Risks and controls

| Risk | Control / action |
| --- | --- |
| Import replaces previous browser expense records | The confirmation states that the current browser ledger will be replaced; keep a JSON backup if prior entries may be needed. |
| Wrong payer/date/category mapping | Reconcile imported rows with the source workbook before relying on totals. |
| Incorrect allocation basis or flat count | Obtain committee approval and verify configuration before settlement. |
| Member account gains inappropriate access | Invite known users only; assign least privilege; disable departed members promptly. |
| Accidental data loss | Use provider backups plus periodic exports and test restoration. |
| Local data mistaken for shared data | Clearly distinguish local mode from the deployed member portal. |
| Suggested settlement misunderstood as a completed payment | Communicate that the report is guidance only; actual settlement tracking is out of scope. |

## 11. Related documents

- [User Guide](USER_GUIDE.md)
- [Accounting Specification](ACCOUNTING_SPEC.md)
- [Security Specification](SECURITY_SPEC.md)
- [Technical Specification](TECH_SPEC.md)
- [Deployment Guide](../DEPLOYMENT.md)
