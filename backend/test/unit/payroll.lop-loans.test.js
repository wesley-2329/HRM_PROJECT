const { test } = require('node:test');
const assert = require('node:assert');
const { suggestLop } = require('../../services/payroll/lop');
const { recoveredByLoan, recoveriesFor, loanStatus } = require('../../services/payroll/loans');
const { calculateEntry } = require('../../services/payroll/calc');

test('LOP: absent working days only, skipping weekends, holidays, leave and future days', () => {
  // November 2026: 1 Nov is a Sunday. Sat/Sun off -> 21 working days; 2 Nov is a holiday -> 20.
  const r = suggestLop({
    month: '2026-11', today: '2026-11-10', joined: '2024-01-01',
    holidays: [{ date: '2026-11-02', name: 'Holiday' }],
    punchDates: ['2026-11-03', '2026-11-04', '2026-11-09'],
    leaves: [{ start: '2026-11-05', end: '2026-11-05' }]
  });
  assert.strictEqual(r.workingDays, 20);
  // Counted up to 10 Nov: 3,4,5,6,9,10 -> present 3, leave 1, absent 6 Nov and 10 Nov
  assert.deepStrictEqual(r.absentDates, ['2026-11-06', '2026-11-10']);
  assert.strictEqual(r.lopDays, 2);
});

test('LOP: days before joining are not counted as absence', () => {
  const r = suggestLop({ month: '2026-11', today: '2026-11-30', joined: '2026-11-25', punchDates: ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30'] });
  assert.strictEqual(r.lopDays, 0);
});

test('loans: instalment, last smaller instalment, and nothing once repaid', () => {
  const loan = { _id: 'L1', kind: 'Loan', principal: 25000, instalment: 10000, startMonth: '2026-10', status: 'Active' };
  let rec = recoveredByLoan([]);
  assert.deepStrictEqual(recoveriesFor([loan], '2026-09', rec), [], 'not before the start month');
  assert.strictEqual(recoveriesFor([loan], '2026-10', rec)[0].amount, 10000);
  rec = recoveredByLoan([{ deductions: [{ code: 'LOAN', loanId: 'L1', amount: 10000 }] }, { deductions: [{ code: 'LOAN', loanId: 'L1', amount: 10000 }] }]);
  assert.strictEqual(recoveriesFor([loan], '2026-12', rec)[0].amount, 5000);
  assert.deepStrictEqual(loanStatus(loan, rec), { recovered: 20000, balance: 5000, instalmentsLeft: 1 });
  rec = recoveredByLoan([{ deductions: [{ code: 'LOAN', loanId: 'L1', amount: 25000 }] }]);
  assert.deepStrictEqual(recoveriesFor([loan], '2027-01', rec), []);
});

test('calculator adds loan recovery lines to deductions', () => {
  const r = calculateEntry({ month: '2026-11', structure: { components: [{ code: 'BASIC', name: 'Basic', monthly: 30000 }] }, inputs: { recoveries: [{ loanId: 'L1', name: 'Loan recovery', amount: 5000 }] }, rules: [] });
  const line = r.deductions.find(d => d.code === 'LOAN');
  assert.strictEqual(line.amount, 5000);
  assert.strictEqual(line.loanId, 'L1');
  assert.strictEqual(r.net, 25000);
});
