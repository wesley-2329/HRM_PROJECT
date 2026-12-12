// Income-tax engine tests. Every expected figure is worked out by hand in the comment beside it.
const { test } = require('node:test');
const assert = require('node:assert');
const { annualTax, monthlyTds, financialYear, monthsLeft, DEFAULT_TAX_RULES, taxRuleFor } = require('../../services/payroll/tax');

const NEW = taxRuleFor(DEFAULT_TAX_RULES, 'new', '2026-11');
const OLD = taxRuleFor(DEFAULT_TAX_RULES, 'old', '2026-11');

test('financial year and months left', () => {
  assert.deepStrictEqual([financialYear('2026-11').label, financialYear('2027-02').label, financialYear('2026-04').start], ['2026-27', '2026-27', '2026-04']);
  assert.deepStrictEqual([monthsLeft('2026-04'), monthsLeft('2026-11'), monthsLeft('2027-03')], [12, 5, 1]);
  assert.ok(NEW && OLD, 'FY 2026-27 rules found');
});

test('new regime: salary of 12.75 lakh pays no tax (12 lakh taxable, full rebate)', () => {
  const t = annualTax(1275000 - 75000, NEW); // slab tax 20,000 + 40,000 = 60,000, rebate 60,000
  assert.strictEqual(t.slabTax, 60000);
  assert.strictEqual(t.total, 0);
});

test('new regime: marginal relief just above 12 lakh', () => {
  const t = annualTax(1225000, NEW); // slab 63,750, capped at 25,000 above the limit; cess 1,000
  assert.strictEqual(t.total, 26000);
});

test('new regime: 19.25 lakh taxable', () => {
  // 20,000 + 40,000 + 60,000 + 65,000 (3.25 lakh at 20%) = 1,85,000; cess 7,400
  assert.strictEqual(annualTax(1925000, NEW).total, 192400);
});

test('old regime with 80C and 80D', () => {
  const r = monthlyTds({ month: '2026-04', currentGross: 1000000 / 12, fixedMonthlyGross: 1000000 / 12, ytd: {}, declaration: { sec80C: 200000, sec80D: 25000 }, rule: OLD });
  // taxable = 10,00,000 - 50,000 - 1,50,000 (80C capped) - 25,000 = 7,75,000
  // tax = 12,500 + 55,000 = 67,500; cess 2,700 -> 70,200; April: 12 months -> 5,850
  assert.strictEqual(r.projection.taxable, 775000);
  assert.strictEqual(r.projection.total, 70200);
  assert.strictEqual(r.tds, 5850);
});

test('monthly TDS from April, and recalculated mid-year from what was already deducted', () => {
  const april = monthlyTds({ month: '2026-04', currentGross: 150000, fixedMonthlyGross: 150000, rule: NEW });
  // projected 18,00,000 - 75,000 = 17,25,000: 1,45,000 tax + 5,800 cess = 1,50,800; /12 = 12,567
  assert.strictEqual(april.projection.total, 150800);
  assert.strictEqual(april.tds, 12567);
  const nov = monthlyTds({ month: '2026-11', currentGross: 150000, fixedMonthlyGross: 150000, ytd: { gross: 1050000, tds: 12567 * 7 }, rule: NEW });
  // due 1,50,800 - 87,969 = 62,831 over 5 months = 12,566
  assert.strictEqual(nov.tds, 12566);
});

test('no tax below the rebate limit, and previous employer TDS counts', () => {
  assert.strictEqual(monthlyTds({ month: '2026-04', currentGross: 100000, fixedMonthlyGross: 100000, rule: NEW }).tds, 0);
  const r = monthlyTds({ month: '2026-10', currentGross: 150000, fixedMonthlyGross: 150000, ytd: { gross: 0, tds: 0 }, declaration: { previousEmployerIncome: 900000, previousEmployerTds: 150800 }, rule: NEW });
  assert.strictEqual(r.tds, 0, 'tax already fully deducted by the previous employer');
});
