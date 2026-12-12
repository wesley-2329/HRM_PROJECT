// Payroll API: role access, full run lifecycle, own-data access.
// Run: MONGODB_URI=mongodb://127.0.0.1:27017/hrorbit_test npm test   (CI starts a MongoDB service)
const { test, before, after } = require('node:test');
const assert = require('node:assert');

const uri = process.env.MONGODB_URI || '';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) {
  console.error('Refusing to run: set MONGODB_URI to a LOCAL test database.');
  process.exit(1);
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.NODE_ENV = 'test';

const mongoose = require('mongoose');
const app = require('../server');
const Employee = require('../models/Employee');

let server, base, hr, emp, other;
const MONTH = '2026-11';
const users = [
  { id: 'P-HR', email: 'p-hr@test.local', role: 'hr', password: 'hrpass123' },
  { id: 'P-EMP', email: 'p-emp@test.local', role: 'employee', password: 'emppass123' },
  { id: 'P-OTHER', email: 'p-other@test.local', role: 'employee', password: 'otherpass123' }
];

const call = async (method, path, token, body) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};
const login = async (email, password) => (await call('POST', '/api/auth/login', null, { email, password })).data.token;

const cleanup = async () => {
  const db = mongoose.connection;
  await Employee.deleteMany({ email: /@test\.local$/ });
  await db.collection('salarystructures').deleteMany({ employeeId: /^P-/ });
  await db.collection('payrollprofiles').deleteMany({ employeeId: /^P-/ });
  await db.collection('payrollentries').deleteMany({});
  await db.collection('payrollruns').deleteMany({});
  await db.collection('payrollrules').deleteMany({ state: 'Testland' });
  await db.collection('taxdeclarations').deleteMany({ employeeId: /^P-/ });
  await db.collection('loans').deleteMany({ employeeId: /^P-/ });
};

before(async () => {
  await require('../config/db')();
  await cleanup();
  for (const u of users) {
    await Employee.create({ ...u, name: u.id, dept: 'Engineering', joined: '2024-01-01', aadhaar: '123412341234', phone: '9999999999', status: 'Approved' });
  }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  hr = await login('p-hr@test.local', 'hrpass123');
  emp = await login('p-emp@test.local', 'emppass123');
  other = await login('p-other@test.local', 'otherpass123');
});

after(async () => {
  await cleanup();
  server.close();
  await mongoose.disconnect();
});

const structure = (employeeId, basic) => ({
  employeeId, effectiveFrom: '2026-01', ctcAnnual: basic * 24,
  components: [{ name: 'Basic', monthly: basic, pfWage: true }, { name: 'HRA', monthly: basic * 0.4 }, { name: 'Special Allowance', monthly: basic * 0.6 }],
  pfApplicable: true, esiApplicable: true, ptState: 'Testland', tdsMonthly: 0
});

test('employees cannot reach HR payroll routes', async () => {
  for (const [m, p] of [['GET', '/api/payroll/runs'], ['GET', '/api/payroll/structures'], ['GET', '/api/payroll/rules'],
    ['POST', '/api/payroll/runs'], ['POST', '/api/payroll/structures'], ['PUT', '/api/payroll/profiles/P-EMP']]) {
    const r = await call(m, p, emp, {});
    assert.strictEqual(r.status, 403, `${m} ${p} should be HR only, got ${r.status}`);
  }
});

test('HR sets up PT slabs, structures and bank details', async () => {
  let r = await call('POST', '/api/payroll/rules', hr, { type: 'PT', state: 'Testland', effectiveFrom: '2025-04', slabs: [{ min: 0, max: 24999, amount: 0 }, { min: 25000, max: '', amount: 200 }] });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  r = await call('POST', '/api/payroll/structures', hr, structure('P-EMP', 15000));
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  r = await call('POST', '/api/payroll/structures', hr, structure('P-OTHER', 10000));
  assert.strictEqual(r.status, 201);
  r = await call('PUT', '/api/payroll/profiles/P-EMP', hr, { pan: 'ABCDE1234F', accountNumber: '123456789012', ifsc: 'SBIN0001234', bankName: 'SBI' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  r = await call('PUT', '/api/payroll/profiles/P-OTHER', hr, { ifsc: 'BAD' });
  assert.strictEqual(r.status, 400);
});

test('run lifecycle: calculate, edit LOP, approve, lock, payslip visibility', async () => {
  let r = await call('POST', '/api/payroll/runs', hr, { month: MONTH });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  const runId = r.data._id;
  assert.strictEqual((await call('POST', '/api/payroll/runs', hr, { month: MONTH })).status, 409, 'one run per month');

  r = await call('GET', `/api/payroll/runs/${runId}`, hr);
  const mine = r.data.entries.find(e => e.employeeId === 'P-EMP');
  const theirs = r.data.entries.find(e => e.employeeId === 'P-OTHER');
  assert.ok(mine && theirs);
  assert.strictEqual(mine.gross, 30000);
  assert.strictEqual(mine.net, 30000 - 1800 - 200);          // PF 12% of 15,000, PT 200
  assert.strictEqual(theirs.gross, 20000);
  assert.ok(theirs.deductions.some(d => d.code === 'ESI'));     // 20,000 <= 21,000

  r = await call('PUT', `/api/payroll/runs/${runId}/entries/${mine._id}`, hr, { lopDays: 3 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual(r.data.entry.gross, 27000);

  // Not released yet: the employee sees nothing
  assert.deepStrictEqual((await call('GET', '/api/payroll/my/payslips', emp)).data, []);
  assert.strictEqual((await call('GET', `/api/payroll/payslips/${mine._id}`, emp)).status, 404);

  assert.strictEqual((await call('POST', `/api/payroll/runs/${runId}/lock`, hr)).status, 409, 'must approve first');
  assert.strictEqual((await call('POST', `/api/payroll/runs/${runId}/approve`, hr)).status, 200);
  assert.strictEqual((await call('PUT', `/api/payroll/runs/${runId}/entries/${mine._id}`, hr, { lopDays: 1 })).status, 409, 'approved run is read-only');
  assert.strictEqual((await call('POST', `/api/payroll/runs/${runId}/lock`, hr)).status, 200);

  const slips = (await call('GET', '/api/payroll/my/payslips', emp)).data;
  assert.strictEqual(slips.length, 1);
  assert.strictEqual(slips[0].employeeId, 'P-EMP');
  assert.strictEqual(slips[0].bank.accountNumber, 'XXXX9012', 'account number masked for employees');
  assert.strictEqual((await call('GET', `/api/payroll/payslips/${theirs._id}`, emp)).status, 404, 'cannot read another employee payslip');
  assert.strictEqual((await call('GET', `/api/payroll/payslips/${theirs._id}`, other)).status, 200);

  // Structures cannot be back-dated into a locked month
  assert.strictEqual((await call('POST', '/api/payroll/structures', hr, { ...structure('P-EMP', 16000), effectiveFrom: MONTH })).status, 409);

  // Reopen needs a reason
  assert.strictEqual((await call('POST', `/api/payroll/runs/${runId}/reopen`, hr, { reason: '' })).status, 400);
  assert.strictEqual((await call('POST', `/api/payroll/runs/${runId}/reopen`, hr, { reason: 'Correct arrears' })).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/payroll/my/payslips', emp)).data, [], 'reopened month is hidden again');
});

test('employee sees only their own salary structure', async () => {
  const r = await call('GET', '/api/payroll/my/structure', emp);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.structure.employeeId, 'P-EMP');
  assert.strictEqual(r.data.profile.accountNumber, 'XXXX9012');
});

test('automatic TDS, declarations and the annual tax statement', async () => {
  // P-OTHER moves to automatic TDS from December with a salary of 1,50,000 a month
  let r = await call('POST', '/api/payroll/structures', hr, { ...structure('P-OTHER', 75000), effectiveFrom: '2026-12', tdsMode: 'auto' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  assert.strictEqual(r.data.tdsMode, 'auto');

  // Employees can only write their own declaration; HR can write anyone's
  assert.strictEqual((await call('PUT', '/api/payroll/declarations/P-OTHER', other, { sec80C: 1 })).status, 403);
  assert.strictEqual((await call('PUT', '/api/payroll/my/declaration', other, { sec80C: -5 })).status, 400);
  r = await call('PUT', '/api/payroll/my/declaration', other, { financialYear: '2026-27', sec80C: 150000 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual((await call('GET', '/api/payroll/declarations/P-OTHER?fy=2026-27', hr)).data.sec80C, 150000);
  assert.strictEqual((await call('GET', '/api/payroll/my/declaration?fy=2026-27', emp)).data, null, 'no leakage of another declaration');

  r = await call('POST', '/api/payroll/runs', hr, { month: '2026-12' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  const runId = r.data._id;
  const entry = (await call('GET', `/api/payroll/runs/${runId}`, hr)).data.entries.find(e => e.employeeId === 'P-OTHER');
  assert.strictEqual(entry.tdsSource, 'auto');
  assert.strictEqual(entry.taxProjection.regime, 'new');
  assert.strictEqual(entry.taxProjection.monthsLeft, 4);
  // Projected: 20,000 (November) + 1,50,000 x 4 = 6,20,000 -> below 12 lakh -> no tax (80C is ignored in the new regime)
  assert.strictEqual(entry.taxProjection.projectedGross, 620000);
  assert.strictEqual(entry.deductions.find(d => d.code === 'TDS')?.amount || 0, 0);

  // A typed TDS amount still wins over the automatic one
  r = await call('PUT', `/api/payroll/runs/${runId}/entries/${entry._id}`, hr, { tdsOverride: 1000 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual(r.data.entry.tdsSource, 'override');
  assert.strictEqual(r.data.entry.deductions.find(d => d.code === 'TDS').amount, 1000);

  // Tax statement counts only locked months: December is not locked yet, November was reopened
  r = await call('GET', '/api/payroll/my/tax-statement?fy=2026-27', other);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.employee.id, 'P-OTHER');
  assert.strictEqual(r.data.monthsIncluded, 0);
  assert.strictEqual((await call('GET', '/api/payroll/tax-statement/P-OTHER', emp)).status, 403);
  await call('DELETE', `/api/payroll/runs/${runId}`, hr);
});

test('loans are recovered through payroll; LOP suggestions and quarterly TDS export', async () => {
  assert.strictEqual((await call('POST', '/api/payroll/loans', emp, { employeeId: 'P-EMP', principal: 5000, instalment: 3000, startMonth: '2027-01' })).status, 403);
  assert.strictEqual((await call('POST', '/api/payroll/loans', hr, { employeeId: 'P-EMP', principal: 5000, instalment: 6000, startMonth: '2027-01' })).status, 400);
  let r = await call('POST', '/api/payroll/loans', hr, { employeeId: 'P-EMP', kind: 'Advance', principal: 5000, instalment: 3000, startMonth: '2027-01', reason: 'Medical' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  const loanId = r.data._id;

  r = await call('POST', '/api/payroll/runs', hr, { month: '2027-01' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  const runId = r.data._id;
  let entry = (await call('GET', `/api/payroll/runs/${runId}`, hr)).data.entries.find(e => e.employeeId === 'P-EMP');
  assert.strictEqual(entry.deductions.find(d => d.code === 'LOAN')?.amount, 3000);

  const sg = await call('GET', `/api/payroll/runs/${runId}/lop-suggestions`, hr);
  assert.strictEqual(sg.status, 200);
  assert.ok(sg.data.some(x => x.employeeId === 'P-EMP' && Number.isFinite(x.lopDays)));

  await call('POST', `/api/payroll/runs/${runId}/approve`, hr);
  await call('POST', `/api/payroll/runs/${runId}/lock`, hr);
  const mine = (await call('GET', '/api/payroll/my/loans', emp)).data;
  assert.strictEqual(mine.length, 1);
  assert.strictEqual(mine[0].balance, 2000);
  assert.deepStrictEqual((await call('GET', '/api/payroll/my/loans', other)).data, []);

  r = await call('GET', '/api/payroll/tds-quarter?fy=2026-27&quarter=Q4', hr);
  assert.strictEqual(r.status, 200);
  assert.match(String(r.data), /P-EMP/);
  assert.strictEqual((await call('PUT', `/api/payroll/loans/${loanId}/status`, hr, { status: 'Closed' })).status, 400, 'note required');
  assert.strictEqual((await call('PUT', `/api/payroll/loans/${loanId}/status`, hr, { status: 'Closed', note: 'Paid in cash' })).status, 200);
  await call('POST', `/api/payroll/runs/${runId}/reopen`, hr, { reason: 'test cleanup' });
  await call('DELETE', `/api/payroll/runs/${runId}`, hr);
});
