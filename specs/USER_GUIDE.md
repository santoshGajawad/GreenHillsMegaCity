# Green Hills Mega City Finance Manager - User Guide

## 1. Before you start

The application has two modes:

- **Local mode:** data is stored only in the current browser profile on this computer. It is not shared with other members. Use JSON backup regularly.
- **Hosted mode:** invited members sign in; Supabase verifies their roles. Expenses are stored only in that browser and do not sync. Guest mode can upload an expense file and view its reports using a separate browser-only guest ledger.

The hosted portal is not active until the provider setup in [DEPLOYMENT.md](../DEPLOYMENT.md) is complete. Do not use a local URL such as `127.0.0.1:5173` as the member link; it works only on the computer running the app.

## 2. Access and permissions

In hosted mode, accounts are invitation-only:

- **Member:** view the ledger, dashboards, and reports; export records.
- **Treasurer:** member access plus add, edit, import, and delete expenses.
- **Admin:** treasurer access plus change block flat counts.
- **Guest:** no account required; can upload an Excel or CSV expense file and view dashboard and reports. Guest uploads are saved in a separate ledger in this browser only. Guests cannot manually add, edit, or delete individual rows, and no expense records are sent to Supabase.

If you can sign in but see a membership message, ask the administrator to add your account to the society and assign a role. The app currently has no self-signup, password-reset, MFA, or in-app role-management screen. Sign out using the button at the bottom of the left navigation.

## 3. Dashboard

1. Choose the reporting month using the **Reporting month** control.
2. Review total common expenses, total flats, and the number of blocks in credit.
3. In **Block-wise monthly position**, compare paid amounts, allocated shares, and net positions.
4. Review **Settlement guidance** for suggested transfers.

A positive net position is receivable (the block paid more than its share). A negative position is payable (the block paid less than its share). A suggestion is not confirmation that anyone has paid.

## 4. Record or edit an expense

These controls are available to treasurers/admins in hosted mode and to anyone using local mode. In hosted mode, expense records remain in the current browser.

### Add an expense

1. Open **Payments & expenses**.
2. Enter the expense date and the block that paid.
3. Enter the vendor/payee, category, amount in INR, and optional notes.
4. Select **Save expense**. The application assigns the accounting month from the date.

### Edit an expense

1. Find the entry in its reporting month.
2. Select **Edit** beside it. The entry details appear in the form.
3. Make corrections and select **Save changes**, or choose **Cancel edit**.

Expense edits are stored in the current browser and are not written to the Supabase expense audit table.

### Delete an expense

Select the **X** beside the entry and confirm. Deletion affects only this browser and cannot be recovered unless you have a backup.

## 5. Import expenses from Excel or CSV

Import is available to local users, hosted treasurers/admins, and guests. In guest mode, the uploaded file replaces the guest-only browser ledger and never changes member data.

1. Open **Payments & expenses** and select **Choose expense file**.
2. Choose a supported `.xlsx` workbook in the Green Hills expense-register format or a CSV file.
3. For CSV, use **Download CSV template** and include the required columns: `Date`, `Paid by block`, `Vendor / Payee`, `Category`, and `Amount (INR)`. `Notes` is optional. Payer values are A, B, or C. Dates may be ISO (`YYYY-MM-DD`) or day/month/year (`DD/MM/YYYY`).
4. Review the confirmation, including any rows that will be skipped, then confirm the import.
5. Compare the imported entries and totals with the source spreadsheet.

The sample-workbook importer ignores income/credit rows and inter-block dues or transfer rows. It reports excluded rows where applicable. Each confirmed import replaces all expense records currently saved in this browser, so import a workbook containing the complete period you want to keep.

## 6. Reports and exports

### Reports & settlement

Select the reporting month to see the block-wise allocation, amounts paid, excess/shortfall, settlement suggestions, and expense details. Select **Export selected month CSV** to download that month's entries.

### Consolidated reports

1. Open **Consolidated reports**.
2. Choose **From month** and **To month**, or select **Show all months**.
3. Review total expenses, combined block positions, and consolidated suggested transfers for the chosen period.
4. Review the month-by-month positions and settlements below the consolidated results.
5. Use **Export all months** for the complete ledger, or select months in **Export selected months** and choose **Export selected**.

The consolidated transfer suggestions balance the chosen period as a whole. They are separate from the per-month suggestions and are not records of completed transfers.

## 7. Block counts and historical reports

Open **Settings & backup** to see current flat counts. Only an administrator can change them in hosted mode. If counts are changed, reports for all months recalculate using the new counts. Confirm the change with the committee and keep a backup first.

## 8. Backups

- **Local mode:** use **Download full JSON backup** to save expenses and block configuration. **Restore JSON backup** replaces current local data; verify the file before restoring. **Clear all expense data** asks for confirmation; a backup is optional.
- **Hosted mode:** **Download full JSON backup** exports this browser's expense records. Treasurers/admins can use **Clear expense records** to reset this browser before another import. No backup is required, and existing Supabase records are not deleted. Browser data does not sync; retain backups if you may need to restore it.

Store backup files in a society-controlled location with access limited to trusted representatives. Do not email or post financial exports in a public channel.

## 9. Accounting interpretation

The application allocates common expenses equally per flat using the current block counts (defaults A=70, B=85, C=60). It assumes each expense was paid by a block on behalf of the society. It does not treat maintenance income, advances, reimbursements, or inter-block transfers as common expenses. Confirm these rules with the treasurer before using calculated settlement amounts.

## 10. Troubleshooting

| Issue | What to check |
| --- | --- |
| Cannot sign in | Confirm the account was invited, email/password are correct, and the administrator assigned an active role. |
| Signed in but membership is required | Ask an administrator to add the account's user ID to `app_members` with role `member`, `treasurer`, or `admin`. |
| Cannot add/edit/delete | Members have read-only access. Ask the administrator to assign treasurer or admin permissions if appropriate. |
| Hosted portal says setup is required | The deployment is missing `VITE_APP_MODE=cloud`, the Supabase project URL, or the publishable key. The deployment owner must configure these in the hosting settings and rebuild. |
| Expense file is rejected | Use the CSV template or confirm the workbook has the expected Green Hills register columns and valid dates, block, payee, category, and positive amount. |
| Imported totals look wrong | Check excluded rows and reconcile every imported entry with the source workbook. The importer may skip income, inter-block entries, missing dates, or unmapped blocks. |
| A settlement differs from the society's expectation | Confirm the period, flat counts, expense-only accounting rule, and source data with the treasurer. Treat the result as a suggestion until reviewed. |

For public hosting, account creation, first-admin setup, environment variables, and deployment, follow [DEPLOYMENT.md](../DEPLOYMENT.md). Never expose the Supabase `service_role` key in the browser or send it to members.
