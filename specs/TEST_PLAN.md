# Test Plan

## Accounting unit tests
1. Default flat counts total 215.
2. Allocation percentages total 100% within precision.
3. Allocated block shares reconcile exactly to total expense at paise precision.
4. A block paying exactly its allocated share has zero net position.
5. Positive net position is a receivable; negative is payable.
6. Net positions sum to zero.
7. Two-party settlement produces the expected transfer.
8. Three-party settlement produces complete, balanced transfers.
9. No expenses produces zero balances and no transfers.
10. Invalid zero/negative amounts and invalid flat counts are rejected.

## UI/integration tests
- Create an expense for each block.
- Expense appears only in the correct accounting month.
- Delete requires confirmation.
- Month selector changes dashboard and reports.
- CSV export contains only the selected month's entries and properly escapes commas/quotes.
- JSON backup can be restored; malformed backup is rejected.
- Mobile layout remains navigable.

## Manual acceptance
Compare one month with the treasurer's approved source spreadsheet and verify all block totals, shares, excess amounts, and settlement instructions before using real money.
