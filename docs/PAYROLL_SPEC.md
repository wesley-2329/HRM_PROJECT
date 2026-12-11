# Payroll v1: specification and assumptions

## Scope

| In v1 | Not yet (v2+) |
|---|---|
| Salary structures per employee, versioned by effective month | Income-tax engine (slabs, regimes, declarations, Form 16, 24Q) |
| Statutory details: PAN, UAN, ESI number, bank account, IFSC, state, tax regime | Loans and advances with recovery schedules |
| Monthly run: Calculate → Approve → Lock, Reopen with reason | Off-cycle runs, full-and-final payroll link |
| Loss of pay, bonus, arrears, reimbursement, other deductions, TDS per month | Automatic loss-of-pay from attendance (HR enters LOP days) |
| PF, ESI, PT, LWF from effective-dated rules | Statutory return files in government formats (ECR text file, ESI upload) |
| Payslips on screen and as PDF; employee sees own payslips after lock | Payslip emails |
| CSV: payroll register, bank transfer file, PF/ESI/PT summary | Multi-entity payroll |

## Calculation rules

- **Proration:** calendar days of the month. Payable days = days in month − LOP days. Each monthly component × payable/total days, rounded to the rupee.
- **One-off earnings** (bonus, arrears, reimbursement) are paid in full and are **not** PF wages.
- **PF:** components marked "PF wage" (Basic, DA, retaining allowance) form PF wages. Employee 12% and employer 12% of PF wages up to the wage ceiling (or of actual wages if "PF on actual" is ticked). Employer share split: EPS 8.33% (always on wages up to the ceiling) and the rest to EPF.
  - Ceiling ₹15,000 until September 2026 and ₹25,000 from **October 2026** (EPFO notification dated 17 Sep 2026). **Confirm the September 2026 treatment with a CA**; change the rule's month in Statutory Rules if needed.
- **ESI:** applies when the employee's fixed monthly gross ≤ ₹21,000. Employee 0.75%, employer 3.25% of gross earned that month, rounded **up** to the rupee.
- **PT and LWF:** no state values are built in. HR enters slabs per state (Payroll Hub → Statutory Rules), optionally limited to certain months (half-yearly states) and with a February amount. Salaries pick a PT state; a missing state shows a warning on the entry.
- **TDS:** a monthly amount on the salary structure, overridable per month. No tax calculation in v1.
- **Labour codes:** a warning (not a block) when wage components are under 50% of gross.

## Rules and history

- Rules are never edited in place; a newer rule with a later month replaces an older one from that month. Rules can be switched off.
- A salary version cannot start in or before a locked month.
- Locked runs are read-only; reopening requires a reason and is kept in the run history. Employees cannot see a reopened month's payslip until it is locked again.

## Access

- All `/api/payroll` management routes are HR-only.
- Employees: `/api/payroll/my/structure`, `/api/payroll/my/payslips` (own data, locked months only) and `/api/payroll/payslips/:id` (own payslip only; anything else answers 404). Bank account numbers are masked for employees.

## Before the first live payroll

1. Enter PT (and LWF where applicable) slabs for every state you pay in, from the state's official notification.
2. Check the PF and ESI default rules with your CA.
3. Run one month in parallel with the current payroll system and match every employee to the rupee.
