# Payroll: specification and assumptions (v1, v2 income tax, v3)

## Scope

| In v1 | Not yet (v2+) |
|---|---|
| Salary structures per employee, versioned by effective month | 24Q filing itself (done in the government RPU/FVU tool or by the CA) |
| Statutory details: PAN, UAN, ESI number, bank account, IFSC, state, tax regime | Interest on loans (loans are interest-free; perquisite value not computed) |
| Monthly run: Calculate → Approve → Lock, Reopen with reason | Off-cycle runs, full-and-final payroll link |
| Loss of pay (typed, or suggested from attendance), bonus, arrears, reimbursement, other deductions | Half-day and late-mark rules in loss of pay |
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
- **TDS:** each salary structure chooses *Fixed amount each month* (v1 behaviour) or *Calculate from tax rules* (v2). A TDS amount typed on a month's entry always wins. See "Income tax (v2)" below.
- **Labour codes:** a warning (not a block) when wage components are under 50% of gross.

## Rules and history

- Rules are never edited in place; a newer rule with a later month replaces an older one from that month. Rules can be switched off.
- A salary version cannot start in or before a locked month.
- Locked runs are read-only; reopening requires a reason and is kept in the run history. Employees cannot see a reopened month's payslip until it is locked again.

## Access

- All `/api/payroll` management routes are HR-only.
- Employees: `/api/payroll/my/structure`, `/api/payroll/my/payslips` (own data, locked months only) and `/api/payroll/payslips/:id` (own payslip only; anything else answers 404). Bank account numbers are masked for employees.

## Income tax (v2)

Engine: `backend/services/payroll/tax.js` (pure functions, unit-tested in `test/unit/payroll.tax.test.js` with hand-worked figures).

- **Rules are data** (`TaxRule` collection, seeded on first use from `DEFAULT_TAX_RULES`): slabs, standard deduction, section 87A rebate limit and amount, marginal relief, 4% cess, surcharge tiers, old-regime deduction caps. Each rule has a regime and the first month it applies (`2025-04`). When the Budget changes slabs, add a new rule from the new April; past months keep their old rule.
- **FY 2026-27 defaults.** Budget 2026 did not change the slabs, so the FY 2025-26 rules apply.
  - New regime (default): nil up to ₹4 lakh, then 5/10/15/20/25% in ₹4-lakh steps, 30% above ₹24 lakh; ₹75,000 standard deduction; rebate up to ₹60,000 when taxable income is ≤ ₹12 lakh, with marginal relief just above.
  - Old regime: nil up to ₹2.5 lakh, 5% to ₹5 lakh, 20% to ₹10 lakh, 30% above; ₹50,000 standard deduction; rebate up to ₹12,500 when taxable income is ≤ ₹5 lakh; 80C ≤ ₹1.5 lakh, 80CCD(1B) ≤ ₹50,000, home-loan interest ≤ ₹2 lakh, professional tax ≤ ₹2,500.
- **Monthly TDS** = (tax on projected annual income − TDS already deducted this year, including a previous employer's) ÷ months left including this one. Projected income = salary paid earlier this year + this month + fixed monthly gross × remaining months + previous employer's salary. The working is stored on the entry (`taxProjection`) and HR sees it under "How TDS was calculated" in the Adjust dialog.
- **Declarations** (`TaxDeclaration`, one per employee per financial year): employees fill their own in My Payroll; HR can fill anyone's through the API. In the new regime only previous-employer figures count.
- **Annual tax statement** (`GET /api/payroll/my/tax-statement`, HR: `/tax-statement/:employeeId`): salary, deductions, taxable income, tax and TDS by month, built only from locked months. This is the data for Form 16 Part B; Part A comes from TRACES.
- **Not covered:** senior-citizen slabs, surcharge marginal relief, other income heads, perquisite valuation, section 89 arrears relief, the 24Q return file. Surcharge cases show a warning to check with a CA.

## v3: attendance, loans, quarterly TDS, Form 16

- **Loss of pay from attendance** (`services/payroll/lop.js`): in an open run, *Loss of pay from attendance* lists each employee's working days, clock-ins, approved leave and absences. A working day (not a weekend day or holiday from the leave policy) between joining and today with no clock-in and no approved leave is suggested as LOP. HR ticks who to apply; the entries are recalculated.
- **Loans and advances** (`Loan` model, `services/payroll/loans.js`): amount, monthly instalment, start month. Each run deducts the instalment (or the smaller remainder) as a `LOAN` line. The balance is worked out from the lines of locked months, so a reopened month never leaves a wrong balance. Close (repaid or written off) or cancel needs a note. Employees see their own loans in My Payroll.
- **Quarterly TDS** (`GET /api/payroll/tds-quarter?fy=2026-27&quarter=Q3`): CSV of employee, PAN, month, salary and TDS from locked months, for the return-preparation utility or the CA. Months not locked are listed at the end.
- **Form 16 Part B PDF**: from the annual tax statement, for HR (TDS & Form 16 tab) and for the employee (My Payroll). Part A comes from TRACES.

## Before the first live payroll

1. Enter PT (and LWF where applicable) slabs for every state you pay in, from the state's official notification.
2. Check the PF and ESI default rules with your CA.
3. Have the CA check the income-tax defaults and one employee per regime before switching structures to *Calculate from tax rules*.
4. Run one month in parallel with the current payroll system and match every employee to the rupee.
