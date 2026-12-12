// Income-tax (TDS on salary) engine. Pure functions: no database, no clock.
// Rates live in tax rules (data), selected by financial year and regime.
//
// Method (the usual employer projection):
//   projected annual salary = salary already paid this financial year
//                           + this month's salary
//                           + this month's fixed salary x remaining months after this one
//   taxable income = projected salary - standard deduction - allowed deductions (old regime only)
//   annual tax = slab tax - rebate (with marginal relief where the regime has it) + surcharge + 4% cess
//   this month's TDS = (annual tax - TDS already deducted this year) / months left including this one
//
// Not covered (documented in docs/PAYROLL_SPEC.md): senior-citizen slabs, marginal relief on surcharge,
// income from other heads, perquisite valuation, arrears relief (section 89).

const r0 = (n) => Math.round(Number(n) || 0);
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

// Financial year of a payroll month: '2026-11' -> { label: '2026-27', start: '2026-04', end: '2027-03' }
const financialYear = (month) => {
  const [y, m] = month.split('-').map(Number);
  const startYear = m >= 4 ? y : y - 1;
  return { label: `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`, start: `${startYear}-04`, end: `${startYear + 1}-03`, startYear };
};

// Months left in the financial year including this one: April = 12 ... March = 1
const monthsLeft = (month) => {
  const m = Number(month.slice(5, 7));
  return m >= 4 ? 16 - m : 4 - m;
};

const slabTax = (income, slabs) => {
  let tax = 0;
  for (const s of slabs) {
    const lo = num(s.from), hi = s.upTo === null || s.upTo === undefined ? Infinity : num(s.upTo);
    if (income > lo) tax += (Math.min(income, hi) - lo) * num(s.rate) / 100;
  }
  return tax;
};

const surchargeRate = (income, tiers) => {
  let rate = 0;
  for (const t of tiers || []) if (income > num(t.above)) rate = num(t.rate);
  return rate;
};

// Annual tax on a taxable income under one rule. Returns the parts for the tax statement.
const annualTax = (taxable, rule) => {
  const income = Math.max(0, r0(taxable));
  const base = slabTax(income, rule.slabs || []);
  let rebate = 0;
  if (income <= num(rule.rebateLimit)) rebate = Math.min(base, num(rule.rebateMax));
  let afterRebate = base - rebate;
  // Marginal relief: just above the rebate limit, tax may not exceed the income above that limit
  if (rule.marginalRelief && income > num(rule.rebateLimit)) {
    afterRebate = Math.min(afterRebate, income - num(rule.rebateLimit));
  }
  const sRate = surchargeRate(income, rule.surcharge);
  const surcharge = afterRebate * sRate / 100;
  const cess = (afterRebate + surcharge) * num(rule.cessRate ?? 4) / 100;
  return {
    taxable: income, slabTax: r0(base), rebate: r0(base - afterRebate), surcharge: r0(surcharge), surchargeRate: sRate,
    cess: r0(cess), total: r0(afterRebate + surcharge + cess)
  };
};

// Deductions the old regime allows, capped where the law sets a simple cap.
const allowedDeductions = (declaration = {}, rule) => {
  if (rule.regime !== 'old') return { total: 0, lines: [] };
  const caps = rule.deductionCaps || {};
  const lines = [
    ['sec80C', 'Section 80C (PF, PPF, ELSS, LIC, tuition, principal)'],
    ['sec80D', 'Section 80D (health insurance)'],
    ['sec80CCD1B', 'Section 80CCD(1B) (NPS)'],
    ['hraExemption', 'HRA exemption (as worked out from rent receipts)'],
    ['homeLoanInterest', 'Home loan interest (section 24)'],
    ['otherDeductions', 'Other deductions declared']
  ].map(([key, name]) => {
    const declared = Math.max(0, num(declaration[key]));
    const cap = caps[key];
    return { key, name, declared, allowed: cap === undefined || cap === null ? declared : Math.min(declared, num(cap)) };
  }).filter(l => l.declared > 0);
  return { total: lines.reduce((s, l) => s + l.allowed, 0), lines };
};

/**
 * Monthly TDS for one employee.
 * @param {object} p
 * @param {string} p.month                 'YYYY-MM'
 * @param {number} p.currentGross          this month's taxable gross (after loss of pay, incl. one-offs)
 * @param {number} p.fixedMonthlyGross     fixed monthly gross used for the remaining months
 * @param {number} p.currentPt             professional tax this month
 * @param {object} p.ytd                   { gross, tds, pt } already paid/deducted earlier this financial year
 * @param {object} p.declaration           { previousEmployerIncome, previousEmployerTds, sec80C, ... }
 * @param {object} p.rule                  tax rule for the employee's regime and this financial year
 */
const monthlyTds = ({ month, currentGross, fixedMonthlyGross, currentPt = 0, ytd = {}, declaration = {}, rule }) => {
  if (!rule) return { tds: 0, warning: 'No income-tax rule for this financial year and regime.' };
  const left = monthsLeft(month);
  const projectedGross = num(ytd.gross) + num(currentGross) + num(fixedMonthlyGross) * (left - 1) + num(declaration.previousEmployerIncome);
  const projectedPt = num(ytd.pt) + num(currentPt); // PT for later months is not projected (state-dependent)
  const deductions = allowedDeductions(declaration, rule);
  const ptDeduction = rule.regime === 'old' ? Math.min(projectedPt, 2500) : 0;
  const taxable = Math.max(0, projectedGross - num(rule.standardDeduction) - ptDeduction - deductions.total);
  const tax = annualTax(taxable, rule);
  const already = num(ytd.tds) + num(declaration.previousEmployerTds);
  const due = Math.max(0, tax.total - already);
  const warnings = [];
  if (tax.surchargeRate > 0) warnings.push('Income above ₹50 lakh: surcharge applied without marginal relief; check with your CA.');
  return {
    tds: r0(due / left),
    projection: {
      financialYear: financialYear(month).label, regime: rule.regime, monthsLeft: left,
      projectedGross: r0(projectedGross), standardDeduction: num(rule.standardDeduction), ptDeduction: r0(ptDeduction),
      deductions: deductions.lines, deductionsTotal: r0(deductions.total), ...tax, alreadyDeducted: r0(already)
    },
    warnings
  };
};

// Tax rules as data. Sources and dates in docs/PAYROLL_SPEC.md. Budget 2026 made no change to the
// FY 2025-26 slabs, so the same rules apply to FY 2026-27 (effectiveFrom = first month they apply).
const DEFAULT_TAX_RULES = [
  {
    regime: 'new', effectiveFrom: '2025-04', standardDeduction: 75000, rebateLimit: 1200000, rebateMax: 60000, marginalRelief: true, cessRate: 4,
    slabs: [
      { from: 0, upTo: 400000, rate: 0 }, { from: 400000, upTo: 800000, rate: 5 }, { from: 800000, upTo: 1200000, rate: 10 },
      { from: 1200000, upTo: 1600000, rate: 15 }, { from: 1600000, upTo: 2000000, rate: 20 }, { from: 2000000, upTo: 2400000, rate: 25 },
      { from: 2400000, upTo: null, rate: 30 }
    ],
    surcharge: [{ above: 5000000, rate: 10 }, { above: 10000000, rate: 15 }, { above: 20000000, rate: 25 }],
    note: 'New regime (default), FY 2025-26 onwards; unchanged by Budget 2026.'
  },
  {
    regime: 'old', effectiveFrom: '2025-04', standardDeduction: 50000, rebateLimit: 500000, rebateMax: 12500, marginalRelief: false, cessRate: 4,
    slabs: [
      { from: 0, upTo: 250000, rate: 0 }, { from: 250000, upTo: 500000, rate: 5 }, { from: 500000, upTo: 1000000, rate: 20 },
      { from: 1000000, upTo: null, rate: 30 }
    ],
    surcharge: [{ above: 5000000, rate: 10 }, { above: 10000000, rate: 15 }, { above: 20000000, rate: 25 }, { above: 50000000, rate: 37 }],
    deductionCaps: { sec80C: 150000, sec80D: 100000, sec80CCD1B: 50000, homeLoanInterest: 200000 },
    note: 'Old regime (individuals below 60). Deductions as declared by the employee, capped at the statutory limits.'
  }
];

const taxRuleFor = (rules, regime, month) => {
  const fyStart = financialYear(month).start;
  return (rules || [])
    .filter(r => r.regime === regime && r.active !== false && r.effectiveFrom <= fyStart)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0] || null;
};

module.exports = { financialYear, monthsLeft, slabTax, annualTax, allowedDeductions, monthlyTds, DEFAULT_TAX_RULES, taxRuleFor };
