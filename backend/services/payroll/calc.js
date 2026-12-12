// Payroll calculation engine. Pure functions only: no database, no clock, no globals.
// Every rate comes from the rules passed in, so a change in law is a data change, not a code change.
//
// Conventions (documented in docs/PAYROLL_SPEC.md):
// - Month is 'YYYY-MM'. Proration uses calendar days of that month.
// - Monthly component amounts are prorated by payable days; one-off additions (bonus, arrears,
//   reimbursement) are not prorated and are outside PF wages.
// - Amounts are rounded to the nearest rupee; ESI is rounded up (ESIC practice).

const round = (n) => Math.round(Number(n) || 0);
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

const daysInMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

const isValidMonth = (month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''));

// Pick the rule in force for a month: the latest effectiveFrom that is <= month.
const ruleFor = (rules, type, month, match = () => true) => (rules || [])
  .filter(r => r.type === type && r.active !== false && r.effectiveFrom <= month && match(r))
  .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0] || null;

const ptFor = (rules, state, month, gross) => {
  if (!state) return { amount: 0, rule: null };
  const rule = ruleFor(rules, 'PT', month, r => String(r.state).toLowerCase() === String(state).toLowerCase());
  if (!rule) return { amount: 0, rule: null, missing: true };
  const monthNo = Number(month.slice(5, 7));
  if (Array.isArray(rule.months) && rule.months.length && !rule.months.includes(monthNo)) return { amount: 0, rule };
  const slab = (rule.slabs || []).find(s => gross >= num(s.min) && (s.max === null || s.max === undefined || gross <= num(s.max)));
  if (!slab) return { amount: 0, rule };
  const amount = monthNo === 2 && slab.febAmount !== undefined && slab.febAmount !== null ? num(slab.febAmount) : num(slab.amount);
  return { amount: round(amount), rule };
};

/**
 * @param {object} p
 * @param {string} p.month                'YYYY-MM'
 * @param {object} p.structure            { components:[{code,name,monthly,pfWage,esiWage}], pfApplicable, pfOnActual,
 *                                          esiApplicable, ptState, lwfState, tdsMonthly }
 * @param {object} [p.inputs]             { lopDays, bonus, arrears, reimbursement, otherDeductions, tdsOverride }
 * @param {Array}  p.rules                [{ type:'PF'|'ESI'|'PT'|'LWF', effectiveFrom:'YYYY-MM', ... }]
 */
const calculateEntry = ({ month, structure, inputs = {}, rules }) => {
  if (!isValidMonth(month)) throw new Error(`Invalid payroll month "${month}"; use YYYY-MM.`);
  const warnings = [];
  const totalDays = daysInMonth(month);
  const lopDays = Math.min(Math.max(num(inputs.lopDays), 0), totalDays);
  const payableDays = totalDays - lopDays;
  const factor = payableDays / totalDays;

  const components = (structure?.components || []).filter(c => num(c.monthly) > 0);
  if (!components.length) warnings.push('Salary structure has no components.');

  const earnings = components.map(c => ({
    code: c.code, name: c.name, fixed: round(c.monthly), amount: round(num(c.monthly) * factor),
    pfWage: !!c.pfWage
  }));
  const oneOffs = [
    ['BONUS', 'Bonus', inputs.bonus], ['ARREARS', 'Arrears', inputs.arrears], ['REIMB', 'Reimbursement', inputs.reimbursement]
  ].filter(([, , v]) => num(v) > 0).map(([code, name, v]) => ({ code, name, fixed: 0, amount: round(v), pfWage: false, oneOff: true }));
  const allEarnings = [...earnings, ...oneOffs];

  const fixedGross = earnings.reduce((s, e) => s + e.fixed, 0);
  const gross = allEarnings.reduce((s, e) => s + e.amount, 0);
  const pfWages = earnings.filter(e => e.pfWage).reduce((s, e) => s + e.amount, 0);
  const fixedPfWages = earnings.filter(e => e.pfWage).reduce((s, e) => s + e.fixed, 0);

  // Labour codes: wages (basic + DA + retaining allowance) should be at least 50% of remuneration.
  if (fixedGross > 0 && fixedPfWages / fixedGross < 0.5) {
    warnings.push(`Wage components are ${Math.round((fixedPfWages / fixedGross) * 100)}% of gross; the labour codes expect at least 50%.`);
  }

  const deductions = [];
  const employer = [];

  // Provident Fund
  if (structure?.pfApplicable) {
    const pf = ruleFor(rules, 'PF', month);
    if (!pf) warnings.push(`No PF rule in force for ${month}; PF not calculated.`);
    else {
      const capped = Math.min(pfWages, num(pf.wageCeiling));
      const base = structure.pfOnActual ? pfWages : capped;
      const employeePf = round(base * num(pf.employeeRate) / 100);
      const employerTotal = round(base * num(pf.employerRate) / 100);
      const eps = round(capped * num(pf.epsRate) / 100);
      deductions.push({ code: 'PF', name: 'Provident Fund (employee)', amount: employeePf, base });
      employer.push({ code: 'EPS', name: 'Pension (EPS)', amount: Math.min(eps, employerTotal), base: capped });
      employer.push({ code: 'EPF_ER', name: 'Provident Fund (employer)', amount: Math.max(employerTotal - eps, 0), base });
    }
  }

  // Employees' State Insurance: eligibility on the fixed monthly gross
  if (structure?.esiApplicable) {
    const esi = ruleFor(rules, 'ESI', month);
    if (!esi) warnings.push(`No ESI rule in force for ${month}; ESI not calculated.`);
    else if (fixedGross <= num(esi.wageLimit)) {
      deductions.push({ code: 'ESI', name: 'ESI (employee)', amount: Math.ceil(gross * num(esi.employeeRate) / 100), base: gross });
      employer.push({ code: 'ESI_ER', name: 'ESI (employer)', amount: Math.ceil(gross * num(esi.employerRate) / 100), base: gross });
    }
  }

  // Professional Tax (state slabs)
  const pt = ptFor(rules, structure?.ptState, month, gross);
  if (pt.missing) warnings.push(`No Professional Tax slabs set up for ${structure.ptState}; PT not deducted.`);
  if (pt.amount > 0) deductions.push({ code: 'PT', name: `Professional Tax (${structure.ptState})`, amount: pt.amount });

  // Labour Welfare Fund (state, specific months)
  if (structure?.lwfState) {
    const lwf = ruleFor(rules, 'LWF', month, r => String(r.state).toLowerCase() === String(structure.lwfState).toLowerCase());
    const monthNo = Number(month.slice(5, 7));
    if (lwf && (!lwf.months?.length || lwf.months.includes(monthNo))) {
      if (num(lwf.employeeAmount) > 0) deductions.push({ code: 'LWF', name: 'Labour Welfare Fund (employee)', amount: round(lwf.employeeAmount) });
      if (num(lwf.employerAmount) > 0) employer.push({ code: 'LWF_ER', name: 'Labour Welfare Fund (employer)', amount: round(lwf.employerAmount) });
    }
  }

  // Income tax: the caller passes the month's TDS (fixed amount, typed override, or from the tax engine)
  const tds = round(inputs.tdsOverride !== undefined && inputs.tdsOverride !== null && inputs.tdsOverride !== '' ? inputs.tdsOverride : structure?.tdsMonthly);
  if (tds > 0) deductions.push({ code: 'TDS', name: 'Income Tax (TDS)', amount: tds });
  if (num(inputs.otherDeductions) > 0) deductions.push({ code: 'OTHER', name: inputs.otherDeductionsLabel || 'Other deductions', amount: round(inputs.otherDeductions) });
  // Loan and advance recoveries (worked out by the caller from the loan schedule)
  for (const r of inputs.recoveries || []) {
    if (num(r.amount) > 0) deductions.push({ code: 'LOAN', name: r.name || 'Loan recovery', amount: round(r.amount), loanId: String(r.loanId || '') });
  }

  const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);
  const net = gross - totalDeductions;
  if (net < 0) warnings.push('Deductions exceed earnings; net pay is negative.');

  return {
    month, totalDays, lopDays, payableDays,
    earnings: allEarnings, deductions, employer,
    fixedGross, gross, pfWages, totalDeductions, net,
    employerCost: gross + employer.reduce((s, e) => s + e.amount, 0),
    warnings
  };
};

// Default national rules. PT and LWF are state-specific and are entered by HR.
// Values as published (EPF Scheme, ESIC); EPF wage ceiling raised to 25,000 by notification of
// 17 Sep 2026: first full wage month treated here as October 2026 (confirm September with your CA).
const DEFAULT_RULES = [
  { type: 'PF', effectiveFrom: '2000-01', wageCeiling: 15000, employeeRate: 12, employerRate: 12, epsRate: 8.33, note: 'EPF: 12% / 12%, EPS 8.33% on wages up to the ceiling' },
  { type: 'PF', effectiveFrom: '2026-10', wageCeiling: 25000, employeeRate: 12, employerRate: 12, epsRate: 8.33, note: 'EPF wage ceiling raised to 25,000 (notified 17 Sep 2026). Confirm September 2026 treatment with your CA.' },
  { type: 'ESI', effectiveFrom: '2019-07', wageLimit: 21000, employeeRate: 0.75, employerRate: 3.25, note: 'ESI: 0.75% employee, 3.25% employer, gross up to 21,000' }
];

module.exports = { calculateEntry, daysInMonth, isValidMonth, ruleFor, ptFor, DEFAULT_RULES, round };
