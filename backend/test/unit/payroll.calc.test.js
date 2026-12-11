// Unit tests for the payroll engine (no database). Numbers are worked out by hand in the comments.
const { test } = require('node:test');
const assert = require('node:assert');
const { calculateEntry, DEFAULT_RULES, daysInMonth } = require('../../services/payroll/calc');

const structure = (overrides = {}) => ({
  components: [
    { code: 'BASIC', name: 'Basic', monthly: 15000, pfWage: true },
    { code: 'HRA', name: 'HRA', monthly: 6000 },
    { code: 'SPECIAL', name: 'Special Allowance', monthly: 9000 }
  ],
  pfApplicable: true, esiApplicable: true, ptState: 'Karnataka', tdsMonthly: 0,
  ...overrides
});
const PT_KA = { type: 'PT', state: 'Karnataka', effectiveFrom: '2023-04', slabs: [{ min: 0, max: 24999, amount: 0 }, { min: 25000, max: null, amount: 200 }] };
const rules = [...DEFAULT_RULES, PT_KA];
const amt = (list, code) => (list.find(x => x.code === code) || {}).amount || 0;

test('days in month', () => {
  assert.strictEqual(daysInMonth('2026-02'), 28);
  assert.strictEqual(daysInMonth('2028-02'), 29);
  assert.strictEqual(daysInMonth('2026-12'), 31);
});

test('30,000 salary, full month, Nov 2026: PF on 15,000 basic, no ESI, PT 200', () => {
  const r = calculateEntry({ month: '2026-11', structure: structure(), rules });
  assert.strictEqual(r.gross, 30000);
  assert.strictEqual(amt(r.deductions, 'PF'), 1800);       // 12% of 15,000 (below 25,000 ceiling)
  assert.strictEqual(amt(r.deductions, 'ESI'), 0);         // gross 30,000 > 21,000
  assert.strictEqual(amt(r.deductions, 'PT'), 200);
  assert.strictEqual(r.net, 28000);
  assert.strictEqual(amt(r.employer, 'EPS'), 1250);        // 8.33% of 15,000 = 1,249.5 -> 1,250
  assert.strictEqual(amt(r.employer, 'EPF_ER'), 550);      // 1,800 - 1,250
  assert.deepStrictEqual(r.warnings, []);                  // basic is exactly 50%
});

test('PF wage ceiling: 15,000 before Oct 2026, 25,000 from Oct 2026', () => {
  const s = structure({ components: [{ code: 'BASIC', name: 'Basic', monthly: 40000, pfWage: true }, { code: 'HRA', name: 'HRA', monthly: 20000 }], esiApplicable: false, ptState: '' });
  assert.strictEqual(amt(calculateEntry({ month: '2026-08', structure: s, rules }).deductions, 'PF'), 1800); // 12% of 15,000
  assert.strictEqual(amt(calculateEntry({ month: '2026-11', structure: s, rules }).deductions, 'PF'), 3000); // 12% of 25,000
  const onActual = calculateEntry({ month: '2026-11', structure: { ...s, pfOnActual: true }, rules });
  assert.strictEqual(amt(onActual.deductions, 'PF'), 4800);  // 12% of 40,000
  assert.strictEqual(amt(onActual.employer, 'EPS'), 2083);   // EPS stays on the ceiling: 8.33% of 25,000
  assert.strictEqual(amt(onActual.employer, 'EPF_ER'), 4800 - 2083);
});

test('ESI applies at or below 21,000 and rounds up', () => {
  const s = structure({ components: [{ code: 'BASIC', name: 'Basic', monthly: 10000, pfWage: true }, { code: 'HRA', name: 'HRA', monthly: 8000 }], ptState: '' });
  const r = calculateEntry({ month: '2026-11', structure: s, rules });
  assert.strictEqual(amt(r.deductions, 'ESI'), 135);  // 0.75% of 18,000
  assert.strictEqual(amt(r.employer, 'ESI_ER'), 585); // 3.25% of 18,000
  const odd = calculateEntry({ month: '2026-11', structure: { ...s, components: [{ code: 'BASIC', name: 'Basic', monthly: 10001, pfWage: true }] }, rules });
  assert.strictEqual(amt(odd.deductions, 'ESI'), 76);  // 75.0075 rounds up
});

test('loss of pay prorates by calendar days', () => {
  const r = calculateEntry({ month: '2026-11', structure: structure(), inputs: { lopDays: 3 }, rules }); // 30 days
  assert.strictEqual(r.payableDays, 27);
  assert.strictEqual(r.gross, 27000);                    // 30,000 x 27/30
  assert.strictEqual(amt(r.deductions, 'PF'), 1620);     // 12% of 13,500
  assert.strictEqual(amt(r.deductions, 'PT'), 200);      // gross 27,000 still in the 25,000+ slab
});

test('one-off bonus is paid in full and kept out of PF wages', () => {
  const r = calculateEntry({ month: '2026-11', structure: structure(), inputs: { bonus: 5000, tdsOverride: 1000 }, rules });
  assert.strictEqual(r.gross, 35000);
  assert.strictEqual(amt(r.deductions, 'PF'), 1800);
  assert.strictEqual(amt(r.deductions, 'TDS'), 1000);
  assert.strictEqual(r.net, 35000 - 1800 - 200 - 1000);
});

test('PT half-yearly months and February amount', () => {
  const half = { type: 'PT', state: 'Tamil Nadu', effectiveFrom: '2024-04', months: [9, 3], slabs: [{ min: 0, max: null, amount: 1000 }] };
  const s = structure({ ptState: 'Tamil Nadu', esiApplicable: false });
  assert.strictEqual(amt(calculateEntry({ month: '2026-11', structure: s, rules: [...rules, half] }).deductions, 'PT'), 0);
  assert.strictEqual(amt(calculateEntry({ month: '2027-03', structure: s, rules: [...rules, half] }).deductions, 'PT'), 1000);
  const feb = { type: 'PT', state: 'X', effectiveFrom: '2024-01', slabs: [{ min: 0, max: null, amount: 200, febAmount: 300 }] };
  assert.strictEqual(amt(calculateEntry({ month: '2027-02', structure: { ...s, ptState: 'X' }, rules: [feb] }).deductions, 'PT'), 300);
});

test('warnings: missing PT slabs and basic below 50%', () => {
  const s = structure({ ptState: 'Goa', components: [{ code: 'BASIC', name: 'Basic', monthly: 9000, pfWage: true }, { code: 'SPECIAL', name: 'Special', monthly: 21000 }] });
  const r = calculateEntry({ month: '2026-11', structure: s, rules });
  assert.ok(r.warnings.some(w => w.includes('Goa')));
  assert.ok(r.warnings.some(w => w.includes('50%')));
});

test('rejects a bad month', () => {
  assert.throws(() => calculateEntry({ month: '2026-13', structure: structure(), rules }), /Invalid payroll month/);
});
