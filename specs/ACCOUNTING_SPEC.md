# Accounting Rules

## Default allocation basis
Shared common expenses are allocated equally per flat, using the configured flat count per block.

| Block | Flats | Share |
|---|---:|---:|
| A | 70 | 70 / 215 = 32.5581395% |
| B | 85 | 85 / 215 = 39.5348837% |
| C | 60 | 60 / 215 = 27.9069767% |

## Monthly calculation
For a selected month:
- `total_expenses` = sum of all common expense entries in that month.
- `block_paid[b]` = sum of entries whose `paid_by_block` is block `b`.
- `block_share[b]` = `total_expenses * flats[b] / total_flats`.
- `net_position[b]` = `block_paid[b] - block_share[b]`.
- Positive net means the block has paid more than its allocated share and is a creditor.
- Negative net means the block has paid less than its allocated share and is a debtor.

## Settlement algorithm
Create a debtor list from negative net positions and a creditor list from positive net positions. Match the first debtor to the first creditor for the minimum of their remaining balances. Continue until both lists are exhausted. Display each transfer as `Block X pays Block Y ₹amount`.

## Rounding and reconciliation
- Production calculations must use integer paise or a decimal library, not binary floating-point arithmetic.
- Allocate rounding remainder deterministically so block shares sum exactly to total expenses. Suggested method: calculate exact paise shares, round down each, then distribute remaining paise by largest fractional remainder (stable tie-break A, B, C).
- Settlement transfers must sum to total debtor balances and total creditor balances. If a residual paise exists, expose it as a rounding adjustment, never silently discard it.
- If total configured flats is zero, block allocation cannot be calculated; prevent saving that configuration.

## Important accounting boundary
The MVP records common expenses paid directly by a block on behalf of the society. It does not treat maintenance collections, advances, reimbursements, or transfers between bank accounts as common expenses. Add those as separate transaction types only after confirming the spreadsheet's exact accounting convention.

## Example
If common expenses total ₹215,000, the allocated shares are A ₹70,000, B ₹85,000, C ₹60,000. If A paid ₹100,000, B paid ₹75,000, and C paid ₹40,000, A is due ₹30,000, B owes ₹10,000, and C owes ₹20,000. Settlement: B pays A ₹10,000; C pays A ₹20,000.
