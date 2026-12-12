// Run: MONGODB_URI=mongodb://127.0.0.1:27017/hrorbit_test npm test
// Refuses to run against anything but a local database: these tests create and delete records.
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
const SalaryRevisionRequest = require('../models/SalaryRevisionRequest');
const TransferRequest = require('../models/TransferRequest');
const Leave = require('../models/Leave');

let server, base, hr, emp, other;
const users = [
  { id: 'T-HR', email: 't-hr@test.local', role: 'hr', password: 'hrpass123' },
  { id: 'T-EMP', email: 't-emp@test.local', role: 'employee', password: 'emppass123' },
  { id: 'T-OTHER', email: 't-other@test.local', role: 'employee', password: 'otherpass123' }
];

const call = async (method, path, token, body) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
};
const login = async (email, password) => (await call('POST', '/api/auth/login', null, { email, password })).data.token;

before(async () => {
  await require('../config/db')();
  await Employee.deleteMany({ email: /@test\.local$/ });
  for (const u of users) {
    await Employee.create({ ...u, name: u.id, dept: 'Engineering', joined: '2024-01-01', aadhaar: '123412341234', phone: '9999999999', status: 'Approved',
      functionalManagerId: u.id === 'T-OTHER' ? 'T-EMP' : '' });
  }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  hr = await login('t-hr@test.local', 'hrpass123');
  emp = await login('t-emp@test.local', 'emppass123');
  other = await login('t-other@test.local', 'otherpass123');
});

after(async () => {
  await Employee.deleteMany({ email: /@test\.local$/ });
  await mongoose.connection.collection('promotionrequests').deleteMany({ employeeId: /^T-/ });
  await mongoose.connection.collection('piprecords').deleteMany({ employeeId: /^T-/ });
  await mongoose.connection.collection('trainingprograms').deleteMany({ programId: /^T-PRG/ });
  await mongoose.connection.collection('meetings').deleteMany({ title: /^T-MEET/ });
  await mongoose.connection.collection('exitinterviews').deleteMany({ exitId: /^T-EXT/ });
  await SalaryRevisionRequest.deleteMany({ employeeId: /^T-/ });
  await TransferRequest.deleteMany({ employeeId: /^T-/ });
  await Leave.deleteMany({ empId: /^T-/ });
  await mongoose.connection.collection('midyearreviews').deleteMany({ employeeId: /^T-/ });
  server.close();
  await mongoose.disconnect();
});

test('login works for all three test users', () => {
  assert.ok(hr && emp && other);
});

test('employees cannot reach HR-only approval and config routes', async () => {
  const fakeId = '000000000000000000000000';
  const hrOnly = [
    ['PUT', `/api/salary-revisions/${fakeId}/action`],
    ['POST', '/api/salary-revisions'],
    ['GET', '/api/salary-revisions/reports'],
    ['PUT', `/api/performance/promotions/${fakeId}/approve`],
    ['PUT', `/api/performance/increments/${fakeId}/approve`],
    ['POST', '/api/performance/cycles'],
    ['PUT', `/api/performance/annual-reviews/${fakeId}/calibrate`],
    ['GET', '/api/promotions/reports'],
    ['GET', '/api/probation/reports'],
    ['POST', '/api/probation/assign'],
    ['GET', '/api/transfers/history'],
    ['GET', '/api/employees'],
    ['PUT', `/api/leaves/${fakeId}`]
  ];
  for (const [method, path] of hrOnly) {
    const r = await call(method, path, emp, method === 'GET' ? undefined : {});
    assert.strictEqual(r.status, 403, `${method} ${path} returned ${r.status}`);
  }
});

test('employee cannot pick an HR role in recruitment through ?role=', async () => {
  const r = await call('PUT', '/api/recruitment/positions/000000000000000000000000/approve?role=hr_admin', emp, {});
  assert.notStrictEqual(r.status, 200);
  assert.notStrictEqual(r.status, 404); // 404 would mean the role check let us through to the lookup
});

test('salary revision: HR approves once, employee only sees own, decision is validated', async () => {
  const created = await call('POST', '/api/salary-revisions', hr, {
    employeeId: 'T-EMP', revisionType: 'Annual Increment', effectiveDate: '2026-04-01', reason: 'Annual cycle', currentCtc: 600000, revisedCtc: 660000
  });
  assert.strictEqual(created.status, 201, JSON.stringify(created.data));
  const id = created.data._id;

  assert.strictEqual((await call('PUT', `/api/salary-revisions/${id}/action`, hr, {})).status, 400);
  assert.strictEqual((await call('PUT', `/api/salary-revisions/${id}/action`, hr, { decision: 'Approved' })).status, 200);
  assert.strictEqual((await call('PUT', `/api/salary-revisions/${id}/action`, hr, { decision: 'Approved' })).status, 400);

  const own = await call('GET', '/api/salary-revisions', emp);
  assert.ok(own.data.data.every(r => r.employeeId === 'T-EMP'));
  const others = await call('GET', '/api/salary-revisions', other);
  assert.strictEqual(others.data.data.length, 0);

  assert.strictEqual((await call('PUT', `/api/salary-revisions/${id}/acknowledge`, other)).status, 403);
  assert.strictEqual((await call('PUT', `/api/salary-revisions/${id}/acknowledge`, emp)).status, 200);
});

test('transfer: employee may raise only their own; cannot approve it', async () => {
  const eff = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  assert.strictEqual((await call('POST', '/api/transfers', emp, { employeeId: 'T-OTHER', transferType: 'Lateral Transfer', transferReason: 'Professional Growth', effectiveDate: eff })).status, 403);
  const own = await call('POST', '/api/transfers', emp, { employeeId: 'T-EMP', transferType: 'Lateral Transfer', transferReason: 'Professional Growth', effectiveDate: eff });
  assert.strictEqual(own.status, 201, JSON.stringify(own.data));
  assert.strictEqual((await call('PUT', `/api/transfers/${own.data._id}/action`, emp, { decision: 'Approve' })).status, 403);
  assert.strictEqual((await call('PUT', `/api/transfers/${own.data._id}/action`, hr, {})).status, 400);
  assert.strictEqual((await call('PUT', `/api/transfers/${own.data._id}/action`, hr, { decision: 'Approve' })).status, 200);
  // finalising needs a real destination; nothing is filled in for HR
  assert.strictEqual((await call('POST', `/api/transfers/${own.data._id}/process`, hr, { newDepartment: '', newLocation: '' })).status, 400);
  const done = await call('POST', `/api/transfers/${own.data._id}/process`, hr, { newDepartment: 'Engineering', newLocation: 'Chennai Branch' });
  assert.strictEqual(done.status, 200, JSON.stringify(done.data));
});

test('profile update never returns the password hash', async () => {
  const r = await call('PUT', '/api/employees/T-EMP', emp, { blood: 'B+' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.password, undefined);
});

test('register stores email in lowercase so the user can log in', async () => {
  const r = await call('POST', '/api/auth/register', null, {
    name: 'Case Test', email: 'Case.Test@TEST.local', password: 'casepass1', dept: 'Engineering', aadhaar: '111122223333', phone: '9000000000'
  });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  // Self-registered accounts wait for HR approval (REGISTRATION_MODE defaults to approval)
  const pending = await call('POST', '/api/auth/login', null, { email: 'case.test@test.local', password: 'casepass1' });
  assert.strictEqual(pending.status, 403, 'a pending registration cannot sign in');
  assert.strictEqual((await call('PUT', `/api/employees/${r.data.id}/registration`, emp, { decision: 'approve' })).status, 403, 'employees cannot approve');
  assert.strictEqual((await call('PUT', `/api/employees/${r.data.id}/registration`, hr, { decision: 'approve' })).status, 200);
  assert.ok(await login('case.test@test.local', 'casepass1'));
  assert.strictEqual((await call('POST', '/api/auth/register', null, { name: 'x', email: 'case.test@test.local', password: 'casepass1', dept: 'x', aadhaar: '1', phone: '1' })).status, 400);
});

test('five failed sign-ins lock the account for 15 minutes', async () => {
  await Employee.create({ id: 'T-LOCK', email: 't-lock@test.local', password: 'lockpass123', role: 'employee', name: 'T-LOCK', dept: 'Engineering', joined: '2024-01-01', aadhaar: '123412341234', phone: '9999999999', status: 'Approved' });
  for (let i = 0; i < 5; i++) {
    assert.strictEqual((await call('POST', '/api/auth/login', null, { email: 't-lock@test.local', password: 'wrong-' + i })).status, 401);
  }
  const locked = await call('POST', '/api/auth/login', null, { email: 't-lock@test.local', password: 'lockpass123' });
  assert.strictEqual(locked.status, 429, 'correct password is refused while locked');
  await mongoose.connection.collection('loginattempts').deleteMany({ key: 't-lock@test.local' });
  assert.ok(await login('t-lock@test.local', 'lockpass123'), 'works again once the lock is cleared');
});

test('stored bcrypt hash does not work as a password', async () => {
  const u = await Employee.findOne({ id: 'T-EMP' });
  const r = await call('POST', '/api/auth/login', null, { email: 't-emp@test.local', password: u.password });
  assert.strictEqual(r.status, 401);
});

test('leave: employee applies, HR approves, employee is notified', async () => {
  const applied = await call('POST', '/api/leaves', emp, { type: 'Casual', start: '2026-12-01', end: '2026-12-02', reason: 'Family' });
  assert.strictEqual(applied.status, 201, JSON.stringify(applied.data));
  assert.strictEqual((await call('PUT', `/api/leaves/${applied.data._id}`, hr, { status: 'Approved' })).status, 200);
  const notes = await call('GET', '/api/notifications', emp);
  assert.ok(JSON.stringify(notes.data).includes('Approved') || JSON.stringify(notes.data).includes('approved'));
});

test('uploads: an .html file is rejected', async () => {
  const form = new FormData();
  form.append('docName', 'Evil');
  form.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'evil.html');
  const res = await fetch(base + '/api/employees/upload-doc', { method: 'POST', headers: { Authorization: `Bearer ${emp}` }, body: form });
  assert.strictEqual(res.status, 400);
});

test('leave rules: dates, overlap, balance, cancel, revoke', async () => {
  const y = new Date().getUTCFullYear() + 1; // next year: always in the future, own empty balance
  const d = (m, day) => `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  assert.strictEqual((await call('POST', '/api/leaves', other, { type: 'Casual', start: d(3, 5), end: d(3, 4), reason: 'x' })).status, 400, 'end before start');
  assert.strictEqual((await call('POST', '/api/leaves', other, { type: 'Casual', start: d(3, 1), end: d(3, 31), reason: 'x' })).status, 400, 'a month of working days > 12 casual');

  const a = await call('POST', '/api/leaves', other, { type: 'Casual', start: d(3, 2), end: d(3, 4), reason: 'Trip' });
  assert.strictEqual(a.status, 201);
  assert.strictEqual((await call('POST', '/api/leaves', other, { type: 'Sick', start: d(3, 4), end: d(3, 6), reason: 'x' })).status, 400, 'overlap');

  // balance is per year; check the request year by asking the server directly through the helper route
  const bal = await call('GET', '/api/leaves/balance', other);
  assert.strictEqual(bal.status, 200);
  assert.strictEqual(bal.data.balance.Casual.quota, 12);

  // cancel pending
  assert.strictEqual((await call('DELETE', `/api/leaves/${a.data._id}`, emp)).status, 403, 'not owner');
  assert.strictEqual((await call('DELETE', `/api/leaves/${a.data._id}`, other)).status, 200);

  // approve then revoke a future leave
  const b = await call('POST', '/api/leaves', other, { type: 'Earned', start: d(5, 10), end: d(5, 12), reason: 'Wedding' });
  assert.strictEqual((await call('PUT', `/api/leaves/${b.data._id}`, hr, { status: 'Approved' })).status, 200);
  assert.strictEqual((await call('PUT', `/api/leaves/${b.data._id}`, hr, { status: 'Rejected' })).status, 409, 'no re-decision');
  assert.strictEqual((await call('PUT', `/api/leaves/${b.data._id}/revoke`, emp)).status, 403);
  const rv = await call('PUT', `/api/leaves/${b.data._id}/revoke`, hr);
  assert.strictEqual(rv.status, 200);
  assert.strictEqual(rv.data.status, 'Revoked');
  const notes = await call('GET', '/api/notifications', other);
  assert.ok(JSON.stringify(notes.data).includes('revoked'));
});

test('performance: only HR or the reporting manager can recommend; employee needs an employeeId', async () => {
  const body = { employeeId: 'T-OTHER', proposedDesignation: 'Senior Engineer', proposedGrade: 'G5', effectiveDate: '2027-01-01', justification: 'Delivered', currentSalary: 100, proposedSalary: 120 };
  assert.strictEqual((await call('POST', '/api/performance/promotions', emp, {})).status, 400, 'no employee');
  assert.strictEqual((await call('POST', '/api/performance/promotions', other, { ...body, employeeId: 'T-EMP' })).status, 403, 'not their manager');
  const byMgr = await call('POST', '/api/performance/promotions', emp, body);
  assert.ok([200, 201].includes(byMgr.status), 'manager may recommend: ' + JSON.stringify(byMgr.data).slice(0, 200));
  assert.strictEqual((await call('POST', '/api/performance/pip', other, { employeeId: 'T-HR' })).status, 403);
});

test('training: enrolment respects capacity', async () => {
  const P = mongoose.connection.collection('trainingprograms');
  await P.insertOne({ programId: 'T-PRG-1', title: 'T-PRG Capacity', capacity: 1, enrolledEmployees: [], status: 'Scheduled', scheduleDate: new Date(Date.now() + 864e6) });
  assert.strictEqual((await call('POST', '/api/training/programs/T-PRG-1/enroll', emp)).status, 200);
  const full = await call('POST', '/api/training/programs/T-PRG-1/enroll', other);
  assert.strictEqual(full.status, 400, JSON.stringify(full.data));
  assert.match(full.data.message, /full/);
  assert.strictEqual((await call('POST', '/api/training/programs/a.*/enroll', other)).status, 404, 'search text is not a regex');
});

test('exit interview: employee records own; required fields validated', async () => {
  assert.strictEqual((await call('POST', '/api/exit/interview', emp, {})).status, 400);
  const r = await call('POST', '/api/exit/interview', emp, { exitId: 'T-EXT-1', employeeId: 'T-OTHER', overallSatisfactionScore: 3, primaryReason: 'Relocation' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.data));
  assert.strictEqual(r.data.employeeId, 'T-EMP', 'cannot file for someone else');
});

test('engagement dashboard: counts come from the database, no fixed scores', async () => {
  const T = mongoose.connection.collection('helpdesktickets');
  await T.deleteMany({ ticketId: /^T-HD-/ });
  const before = (await call('GET', '/api/engagement/dashboard', hr)).data;
  await T.insertOne({ ticketId: 'T-HD-1', category: 'IT Support', subject: 's', description: 'd', raisedBy: { id: 'T-EMP', name: 'T' }, status: 'Open', dueDate: new Date(Date.now() - 36e5) });
  const after = (await call('GET', '/api/engagement/dashboard', hr)).data;
  assert.strictEqual(after.openHelpdeskTickets, before.openHelpdeskTickets + 1);
  assert.strictEqual(after.overdueHelpdeskTickets, before.overdueHelpdeskTickets + 1);
  assert.ok(!('slaPerformanceScore' in after) && !('employeeEngagementScore' in after));
  await T.deleteMany({ ticketId: /^T-HD-/ });
});

test('demo reset does not exist outside a demo deployment', async () => {
  // This test server is not a Preview deployment and its database is not *_demo, like production.
  assert.strictEqual((await call('POST', '/api/demo/reset', emp)).status, 403, 'employees never');
  assert.strictEqual((await call('POST', '/api/demo/reset', hr)).status, 404, 'HR outside demo: not found');
});

test('budget dashboard and analytics: totals come from stored budget lines only', async () => {
  const B = mongoose.connection.collection('hrbudgets');
  await B.deleteMany({ budgetId: /^T-BDG-/ });
  const before = (await call('GET', '/api/budget/dashboard', hr)).data;
  await B.insertOne({ budgetId: 'T-BDG-1', financialYear: 'FY T', department: 'T-Dept', costCenter: 'CC-T', budgetCategory: 'T-Cat', proposedBudget: 1000, approvedBudget: 800, utilizedBudget: 200 });
  const after = (await call('GET', '/api/budget/dashboard', hr)).data;
  assert.strictEqual(after.kpis.totalBudget - before.kpis.totalBudget, 800);
  assert.strictEqual(after.kpis.totalUtilized - before.kpis.totalUtilized, 200);
  assert.deepStrictEqual(after.charts.departmentUtilization.find(d => d.department === 'T-Dept'), { department: 'T-Dept', budget: 800, actual: 200 });
  assert.ok(after.charts.categoryBreakdown.some(c => c.category === 'T-Cat' && c.budget === 800));
  const fc = (await call('GET', '/api/budget/forecast', hr)).data;
  assert.ok(!fc.forecasts.some(f => f.forecastId === 'FC-101'), 'no built-in sample forecasts');
  await B.deleteMany({ budgetId: /^T-BDG-/ });
});

test('compliance dashboard counts stored due dates; listing documents never creates any', async () => {
  const D = mongoose.connection.collection('duedatetrackers');
  await D.deleteMany({ title: /^T-DUE/ });
  const docsBefore = await mongoose.connection.collection('compliancedocuments').countDocuments();
  await call('GET', '/api/compliance/documents', hr);
  assert.strictEqual(await mongoose.connection.collection('compliancedocuments').countDocuments(), docsBefore, 'GET must not write');
  const before = (await call('GET', '/api/compliance/dashboard', hr)).data.kpis;
  await D.insertMany([
    { title: 'T-DUE-1', dueDate: new Date(Date.now() - 864e5), status: 'Pending' },
    { title: 'T-DUE-2', dueDate: new Date(Date.now() + 3 * 864e5), status: 'Pending' },
    { title: 'T-DUE-3', dueDate: new Date(Date.now() - 864e5), status: 'Completed' }
  ]);
  const after = (await call('GET', '/api/compliance/dashboard', hr)).data.kpis;
  assert.strictEqual(after.overdueItems - before.overdueItems, 1, 'past due and not completed');
  assert.strictEqual(after.upcomingDueDates - before.upcomingDueDates, 1, 'within 15 days');
  assert.strictEqual(after.completedActivities - before.completedActivities, 1);
  assert.notStrictEqual(after.compliancePercentage, '96.8%');
  assert.ok(!('complianceRiskScore' in after));
  await D.deleteMany({ title: /^T-DUE/ });
});

test('recruitment and training dashboards: no invented series or rates', async () => {
  const r = (await call('GET', '/api/recruitment/dashboard', hr)).data;
  const candidates = await mongoose.connection.collection('candidates').countDocuments({ deletedAt: null });
  assert.strictEqual(r.recruitmentFunnel[0].count, candidates, 'Applied = stored candidates');
  assert.strictEqual(r.monthlyHiringTrend.length, 6);
  assert.notDeepStrictEqual(r.monthlyHiringTrend.map(m => m.count), [12, 18, 15, 22, 28, 35]);
  assert.ok(!r.departmentHiring.some(d => d.dept === 'Product Design' && d.vacancies === 3));
  const t = (await call('GET', '/api/training/dashboard', hr)).data;
  assert.ok(!('trainingBudgetUtilization' in t));
  assert.notStrictEqual(t.skillGapClosurePercentage, '88.4%');
});

test('compliance documents: a real file is stored privately and served back byte for byte', async () => {
  const post = async (token, fields, bytes, name) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    if (bytes) fd.append('file', new Blob([bytes]), name);
    const res = await fetch(base + '/api/compliance/documents', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
    return { status: res.status, data: await res.json() };
  };
  const pdf = Buffer.from('%PDF-1.4\nT-DOC test file\n%%EOF');
  const fields = { title: 'T-DOC PF challan', category: 'Challan Receipt' };

  assert.strictEqual((await post(emp, fields, pdf, 'a.pdf')).status, 403, 'employees cannot upload');
  assert.strictEqual((await post(hr, fields)).status, 400, 'a file is required');
  assert.strictEqual((await post(hr, fields, pdf, 'a.html')).status, 400, 'type not on the allow list');
  assert.strictEqual((await post(hr, fields, Buffer.from('<script>alert(1)</script>'), 'a.pdf')).status, 400, 'renamed file');
  assert.strictEqual((await post(hr, { ...fields, category: 'Nope' }, pdf, 'a.pdf')).status, 400, 'unknown category');
  assert.strictEqual((await post(hr, fields, Buffer.alloc(4 * 1024 * 1024 + 1, 0x25), 'big.pdf')).status, 400, 'over 4 MB');

  const made = await post(hr, fields, pdf, 'challan july.pdf');
  assert.strictEqual(made.status, 201);
  assert.strictEqual(made.data.fileName, 'challan july.pdf');
  const url = `${base}/api/compliance/documents/${made.data.docId}/download`;
  assert.strictEqual((await fetch(url)).status, 401, 'no public access');
  assert.strictEqual((await fetch(`${base}/uploads/${made.data.docId}.pdf`)).status, 404, 'not reachable through /uploads');
  const got = await fetch(url, { headers: { Authorization: `Bearer ${hr}` } });
  assert.strictEqual(got.status, 200);
  assert.strictEqual(got.headers.get('content-type'), 'application/pdf');
  assert.strictEqual(got.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(pdf));

  const C = mongoose.connection.collection('compliancedocuments');
  await C.insertOne({ docId: 'T-DOC-LEGACY', title: 'T-DOC legacy', category: 'Challan Receipt' });
  assert.strictEqual((await call('GET', '/api/compliance/documents/T-DOC-LEGACY/preview', hr)).status, 404, 'no generated stand-in PDF');
  await mongoose.connection.collection('compliance_files.files').deleteMany({ filename: new RegExp('^' + made.data.docId) });
  await C.deleteMany({ title: /^T-DOC/ });
});

test('forms: empty required fields are refused, never filled with sample values', async () => {
  const r = await call('POST', '/api/compliance/inspections', hr, { authority: 'T-AUTH', location: 'x', findings: 'y' });
  assert.strictEqual(r.status, 400);
  assert.match(r.data.message, /Inspector name/);
  assert.strictEqual((await call('POST', '/api/compliance/challans/NOPE/pay', hr, {})).status, 400, 'bank reference required');
  assert.strictEqual((await call('POST', '/api/budget/planning', hr, { department: 'T-Dept' })).status, 400);
  const d = (await call('GET', '/api/exit/dashboard', hr)).data;
  const separated = await mongoose.connection.collection('employeeexits').countDocuments({ status: 'Separated' });
  assert.strictEqual(d.kpis.completedExits, separated, 'no fallback figure');
  assert.ok(!('monthlyAttrition' in d.charts));
});

test('exit: certificate only after every required clearance is approved; HR only', async () => {
  const E = mongoose.connection.collection('employeeexits');
  await E.insertOne({ exitId: 'T-EXT-NDC', employeeId: 'T-OTHER', employeeName: 'T-OTHER', department: 'Engineering', joiningDate: new Date('2024-01-01'), resignationDate: new Date(), proposedLwd: new Date(), status: 'Submitted' });
  try {
    let st = (await call('GET', '/api/exit/no-due/T-EXT-NDC', hr)).data;
    assert.strictEqual(st.started, false);
    assert.strictEqual((await call('POST', '/api/exit/no-due/T-EXT-NDC', hr)).status, 409, 'nothing approved yet');
    assert.strictEqual((await call('POST', '/api/exit/clearance/start/T-EXT-NDC', emp)).status, 403);
    st = (await call('POST', '/api/exit/clearance/start/T-EXT-NDC', hr)).data;
    assert.ok(st.required.length > 0 && st.pending.length === st.required.length);
    assert.strictEqual((await call('GET', '/api/exit/no-due/T-EXT-NDC', emp)).status, 404, 'another employee cannot see it');
    assert.strictEqual((await call('GET', '/api/exit/no-due/T-EXT-NDC', other)).status, 200, 'the exiting employee can');
    const [first, ...rest] = st.clearances;
    assert.strictEqual((await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'On Hold' })).status, 400, 'hold needs remarks');
    assert.strictEqual((await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'Rejected', remarks: '   ' })).status, 400, 'blank remarks refused');
    assert.strictEqual((await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'Done' })).status, 400, 'unknown status refused');
    const held = await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'On Hold', remarks: 'Laptop not returned' });
    assert.strictEqual(held.status, 200);
    assert.strictEqual(held.data.remarks, 'Laptop not returned');
    assert.ok((await call('GET', '/api/exit/no-due/T-EXT-NDC', hr)).data.pending.includes(first.departmentName), 'on hold still blocks');
    assert.strictEqual((await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'Rejected', remarks: 'Dues outstanding' })).status, 200);
    await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'Approved' });
    const blocked = await call('POST', '/api/exit/no-due/T-EXT-NDC', hr);
    assert.strictEqual(blocked.status, 409);
    assert.deepStrictEqual(blocked.data.pending, rest.map(c => c.departmentName));
    for (const c of rest) await call('PUT', `/api/exit/clearance/${c.clearanceId}`, emp, { clearanceStatus: 'Approved' });
    assert.strictEqual((await call('POST', '/api/exit/no-due/T-EXT-NDC', hr)).status, 409, 'employee approvals were refused');
    for (const c of rest) await call('PUT', `/api/exit/clearance/${c.clearanceId}`, hr, { clearanceStatus: 'Approved' });
    assert.strictEqual((await call('POST', '/api/exit/no-due/T-EXT-NDC', other)).status, 403, 'employees cannot issue');
    const issued = await call('POST', '/api/exit/no-due/T-EXT-NDC', hr);
    assert.strictEqual(issued.status, 201);
    assert.strictEqual(issued.data.certificate.employeeId, 'T-OTHER');
    assert.strictEqual((await call('PUT', `/api/exit/clearance/${first.clearanceId}`, hr, { clearanceStatus: 'Rejected', remarks: 'x' })).status, 409, 'locked after issue');
  } finally {
    await E.deleteMany({ exitId: 'T-EXT-NDC' });
    await mongoose.connection.collection('departmentclearances').deleteMany({ exitId: 'T-EXT-NDC' });
    await mongoose.connection.collection('noduecertificates').deleteMany({ exitId: 'T-EXT-NDC' });
  }
});

test('compliance documents: HR deletes the record and its stored file; others cannot', async () => {
  const fd = new FormData();
  fd.append('title', 'T-DOC delete me'); fd.append('category', 'Challan Receipt');
  fd.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF')]), 'x.pdf');
  const made = await (await fetch(base + '/api/compliance/documents', { method: 'POST', headers: { Authorization: `Bearer ${hr}` }, body: fd })).json();
  const files = mongoose.connection.collection('compliance_files.files');
  assert.strictEqual(await files.countDocuments({ _id: new mongoose.Types.ObjectId(made.fileId) }), 1);
  assert.strictEqual((await call('DELETE', `/api/compliance/documents/${made.docId}`, emp)).status, 403);
  assert.strictEqual((await call('DELETE', `/api/compliance/documents/${made.docId}`, hr)).status, 200);
  assert.strictEqual(await files.countDocuments({ _id: new mongoose.Types.ObjectId(made.fileId) }), 0, 'file removed');
  assert.strictEqual(await mongoose.connection.collection('compliance_files.chunks').countDocuments({ files_id: new mongoose.Types.ObjectId(made.fileId) }), 0);
  assert.strictEqual((await call('GET', `/api/compliance/documents/${made.docId}`, hr)).status, 404);
  assert.strictEqual((await call('DELETE', `/api/compliance/documents/${made.docId}`, hr)).status, 404, 'second delete');
});

test('resume parser: no invented contacts; duplicates matched on real email/phone only (Bug 075)', async () => {
  const Candidate = require('../models/Candidate');
  const ResumeAnalysis = require('../models/ResumeAnalysis');
  const upload = async (name, email, phone) => {
    const fd = new FormData();
    fd.append('candidateName', name);
    if (email !== undefined) fd.append('email', email);
    if (phone !== undefined) fd.append('phone', phone);
    fd.append('resume', new Blob([Buffer.from('%PDF-1.4\n%%EOF')]), `${name}.pdf`);
    const r = await fetch(base + '/api/recruitment/resumes/upload', { method: 'POST', headers: { Authorization: `Bearer ${hr}` }, body: fd });
    return { status: r.status, data: await r.json() };
  };
  try {
    const a = await upload('T-RES Asha');
    const b = await upload('T-RES Bala');
    assert.strictEqual(a.status, 201);
    assert.strictEqual(a.data.email, '', 'no invented email');
    assert.strictEqual(a.data.phone, '', 'no invented phone');
    assert.strictEqual(b.data.isDuplicate, false, 'two resumes without contacts are not duplicates');

    const c = await upload('T-RES Chitra', 'T-Res.Chitra@Example.org');
    const c2 = await upload('T-RES Chitra again', '  t-res.chitra@example.ORG ');
    assert.strictEqual(c.data.email, 't-res.chitra@example.org', 'email normalised');
    assert.strictEqual(c2.data.isDuplicate, true, 'same email, different case');
    assert.strictEqual(String(c2.data.duplicateCandidateId), String(c.data.candidateId), 'linked to the existing candidate');
    assert.strictEqual(await Candidate.countDocuments({ email: /t-res\.chitra@example\.org/i }), 1, 'no second candidate');

    const d = await upload('T-RES Dev', undefined, '+91 90000-12345');
    const d2 = await upload('T-RES Dev again', undefined, '(900) 001 2345');
    assert.strictEqual(d.data.isDuplicate, false);
    assert.strictEqual(d2.data.isDuplicate, true, 'same phone, different formatting');

    const t = await call('PUT', `/api/recruitment/resumes/${d2.data._id}/trigger-interview`, hr, {});
    assert.strictEqual(t.status, 409, 'no interview on a duplicate row');
  } finally {
    await ResumeAnalysis.deleteMany({ candidateName: /^T-RES/ });
    await Candidate.deleteMany({ name: /^T-RES/ });
  }
});

test('budget transfer is saved, cannot overdraw, and survives two simultaneous requests (Bug 052)', async () => {
  const A = require('../models/BudgetAllocation');
  const mk = (id, dept, fy = 'FY T') => A.create({ allocationId: id, budgetId: 'T-B', financialYear: fy, department: dept, costCenter: 'CC', category: 'Ops', allocatedAmount: 1000, utilizedAmount: 200, remainingAmount: 800 });
  try {
    await mk('T-AL-1', 'Eng'); await mk('T-AL-2', 'Sales'); await mk('T-AL-3', 'Other', 'FY X');
    const go = (tok, body) => call('POST', '/api/budget/allocation/T-AL-1/transfer', tok, { targetAllocationId: 'T-AL-2', reason: 'test', ...body });
    assert.strictEqual((await go(emp, { amount: 100 })).status, 403);
    assert.strictEqual((await go(hr, { amount: 0 })).status, 400);
    assert.strictEqual((await go(hr, { amount: 100, reason: '' })).status, 400);
    assert.strictEqual((await go(hr, { amount: 100, targetAllocationId: 'T-AL-3' })).status, 400, 'different FY');
    const ok = await go(hr, { amount: 300 });
    assert.strictEqual(ok.status, 200);
    const [s, t] = await Promise.all([A.findOne({ allocationId: 'T-AL-1' }), A.findOne({ allocationId: 'T-AL-2' })]);
    assert.deepStrictEqual([s.allocatedAmount, s.remainingAmount, t.allocatedAmount, t.remainingAmount], [700, 500, 1300, 1100], 'saved in the DB');
    // two tabs each moving 400 of the remaining 500: exactly one succeeds
    const both = await Promise.all([go(hr, { amount: 400 }), go(hr, { amount: 400 })]);
    assert.deepStrictEqual(both.map(r => r.status).sort(), [200, 409]);
    assert.strictEqual((await A.findOne({ allocationId: 'T-AL-1' })).remainingAmount, 100, 'never overdrawn');
  } finally {
    await A.deleteMany({ allocationId: /^T-AL-/ });
  }
});

test('F&F settlement: simultaneous approve requests leave exactly one record per exit case (Bug 041)', async () => {
  const E = require('../models/EmployeeExit');
  const F = require('../models/FullFinalSettlement');
  await E.collection.insertOne({ exitId: 'T-EXT-FNF', employeeId: 'T-OTHER', employeeName: 'T-OTHER', department: 'Engineering', joiningDate: new Date('2024-01-01'), resignationDate: new Date(), proposedLwd: new Date(), status: 'F&F Pending' });
  try {
    const body = { exitId: 'T-EXT-FNF', pendingSalary: 50000, leaveEncashmentAmount: 1000, gratuityAmount: 0 };
    const res = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/api/exit/settlement/calculate', hr, body)));
    // repeats are either handled by the route (2xx) or refused by the duplicate-submit guard (409 DUPLICATE_SUBMIT)
    assert.ok(res.every(r => r.status < 300 || (r.status === 409 && r.data.code === 'DUPLICATE_SUBMIT')), JSON.stringify(res.map(r => [r.status, r.data.message])));
    assert.ok(res.some(r => r.status < 300), 'the first request is processed');
    assert.strictEqual(await F.countDocuments({ exitId: 'T-EXT-FNF' }), 1, 'one settlement');
  } finally {
    await E.deleteMany({ exitId: 'T-EXT-FNF' });
    await F.deleteMany({ exitId: 'T-EXT-FNF' });
  }
});

test('duplicate-submit guard: the same create request twice within 5 s runs once', async () => {
  const body = { title: 'T-DUP task ' + Date.now(), project: 'T', priority: 'Low', due: '2026-12-31' };
  const [a, b] = await Promise.all([call('POST', '/api/tasks', emp, body), call('POST', '/api/tasks', emp, body)]);
  const statuses = [a.status, b.status].sort();
  assert.ok(statuses[0] < 300, JSON.stringify([a.data, b.data]));
  assert.strictEqual(statuses[1], 409);
  assert.strictEqual([a, b].find(r => r.status === 409).data.code, 'DUPLICATE_SUBMIT');
  await mongoose.connection.collection('tasks').deleteMany({ title: /^T-DUP task/ });
});

test('recruitment lists: candidate email/phone visible to HR only', async () => {
  const Candidate = require('../models/Candidate');
  await Candidate.create({ name: 'T-CAND Ref', role: 'Engineer', source: 'Employee Referral', stage: 'screening', experience: '3 Years', email: 't-cand@example.org', phone: '9000000001' });
  try {
    const asEmp = (await call('GET', '/api/recruitment/candidates', emp)).data.find(c => c.name === 'T-CAND Ref');
    const asHr = (await call('GET', '/api/recruitment/candidates', hr)).data.find(c => c.name === 'T-CAND Ref');
    assert.ok(asEmp, 'employee still sees referral candidates');
    assert.strictEqual(asEmp.email, undefined); assert.strictEqual(asEmp.phone, undefined);
    assert.strictEqual(asHr.email, 't-cand@example.org');
    assert.ok((await call('GET', '/api/recruitment/resumes', emp)).data.every(r => r.email === undefined && r.phone === undefined));
  } finally { await Candidate.deleteMany({ name: /^T-CAND/ }); }
});

test('PF/ESI profiles and exit assets: employees see only their own', async () => {
  const P = require('../models/EmployeePfProfile');
  const X = require('../models/EmployeeEsiProfile');
  await P.collection.insertMany([{ pfProfileId: 'T-PF-1', employeeId: 'T-EMP', employeeName: 'T-EMP', uan: '100000000001' }, { pfProfileId: 'T-PF-2', employeeId: 'T-OTHER', employeeName: 'T-OTHER', uan: '100000000002' }]);
  await X.collection.insertMany([{ esiProfileId: 'T-ESI-1', employeeId: 'T-EMP' }, { esiProfileId: 'T-ESI-2', employeeId: 'T-OTHER' }]);
  try {
    const pfEmp = (await call('GET', '/api/compliance/pf', emp)).data.profiles.filter(p => /^T-PF/.test(p.pfProfileId));
    assert.deepStrictEqual(pfEmp.map(p => p.employeeId), ['T-EMP']);
    assert.strictEqual((await call('GET', '/api/compliance/pf', hr)).data.profiles.filter(p => /^T-PF/.test(p.pfProfileId)).length, 2);
    const esiEmp = (await call('GET', '/api/compliance/esi', emp)).data.profiles.filter(p => /^T-ESI/.test(p.esiProfileId));
    assert.deepStrictEqual(esiEmp.map(p => p.employeeId), ['T-EMP']);
    assert.strictEqual((await call('GET', '/api/exit/assets', emp)).status, 200);
  } finally {
    await P.collection.deleteMany({ pfProfileId: /^T-PF/ });
    await X.collection.deleteMany({ esiProfileId: /^T-ESI/ });
  }
});

test('company-level budget, compliance, recruitment-cost and audit data is HR only', async () => {
  const hrOnly = [
    '/api/budget/dashboard', '/api/budget/planning', '/api/budget/allocation', '/api/budget/analytics', '/api/budget/forecast',
    '/api/budget/history', '/api/budget/manpower', '/api/budget/recruitment', '/api/budget/welfare', '/api/budget/masters',
    '/api/compliance/dashboard', '/api/compliance/overview', '/api/compliance/calendar', '/api/compliance/challans', '/api/compliance/returns',
    '/api/compliance/due-dates', '/api/compliance/notices', '/api/compliance/inspections', '/api/compliance/documents', '/api/compliance/history',
    '/api/recruitment/dashboard', '/api/recruitment/positions', '/api/recruitment/budgets', '/api/recruitment/costs', '/api/recruitment/audit-logs',
    '/api/audits', '/api/audits/stats', '/api/audits/dashboard', '/api/engagement/audit', '/api/training/audit', '/api/exit/dashboard', '/api/exit/history'
  ];
  for (const p of hrOnly) {
    assert.strictEqual((await call('GET', p, emp)).status, 403, `employee blocked: ${p}`);
    assert.strictEqual((await call('GET', p, hr)).status, 200, `HR allowed: ${p}`);
  }
  // what employees still need keeps working, scoped to them
  for (const p of ['/api/compliance/pf', '/api/compliance/esi', '/api/compliance/pt', '/api/compliance/lwf', '/api/recruitment/requisitions', '/api/recruitment/candidates', '/api/exit/resignations', '/api/salary-revisions']) {
    assert.strictEqual((await call('GET', p, emp)).status, 200, `employee still allowed: ${p}`);
  }
});

test('career portal: employees see open jobs without budget or approval data', async () => {
  const R = require('../models/ManpowerRequisition');
  await R.collection.insertOne({ reqNumber: 'T-REQ-1', jobTitle: 'T-REQ Engineer', department: 'Engineering', status: 'Approved', vacancyCount: 1, annualCtcPerPosition: 900000, totalBudgetEstimated: 900000, costCenter: 'CC-T', approverName: 'Boss', deletedAt: null, createdAt: new Date() });
  try {
    const job = (await call('GET', '/api/recruitment/requisitions', emp)).data.find(r => r.reqNumber === 'T-REQ-1');
    assert.ok(job && job.jobTitle === 'T-REQ Engineer');
    for (const k of ['totalBudgetEstimated', 'costCenter', 'approverName']) assert.strictEqual(job[k], undefined, k);
    const full = (await call('GET', '/api/recruitment/requisitions', hr)).data.find(r => r.reqNumber === 'T-REQ-1');
    assert.strictEqual(full.totalBudgetEstimated, 900000);
  } finally { await R.collection.deleteMany({ reqNumber: /^T-REQ/ }); }
});

test('resume parser: simulated results are labelled and not copied into the candidate profile', async () => {
  const Candidate = require('../models/Candidate');
  const ResumeAnalysis = require('../models/ResumeAnalysis');
  const fd = new FormData();
  fd.append('candidateName', 'T-RES Sim'); fd.append('email', 't-res.sim@example.org');
  fd.append('resume', new Blob([Buffer.from('%PDF-1.4\n%%EOF')]), 'sim.pdf');
  try {
    const a = await (await fetch(base + '/api/recruitment/resumes/upload', { method: 'POST', headers: { Authorization: `Bearer ${hr}` }, body: fd })).json();
    assert.match(a.recruiterRemarks, /Simulated/);
    assert.match(a.extractedText, /not extracted/);
    const c = await Candidate.findById(a.candidateId);
    assert.strictEqual(c.skills, '', 'no generated skills on the candidate');
    assert.strictEqual(c.experience, 'Not stated');
    assert.strictEqual(c.jdMatchScore, 0);
  } finally {
    await ResumeAnalysis.deleteMany({ candidateName: /^T-RES/ });
    await Candidate.deleteMany({ name: /^T-RES/ });
  }
});

test('performance lists: employees see their own records, managers also their reports, HR everyone (Bug 078)', async () => {
  // T-EMP and T-OTHER (who reports to T-EMP) each submit a self assessment; only subject/rating/comments are sent.
  for (const [token, label] of [[emp, 'T-EMP'], [other, 'T-OTHER']]) {
    const r = await call('POST', '/api/performance/mid-year-reviews', token, { reviewPeriod: `T-SELF ${label}`, selfRating: 4, employeeComments: 'ok' });
    assert.strictEqual(r.status, 201, JSON.stringify(r.data));
    assert.strictEqual(r.data.employeeId, label);
    assert.strictEqual(r.data.department, 'Engineering');
  }
  const ids = async (token) => (await call('GET', '/api/performance/mid-year-reviews', token)).data
    .filter(r => /^T-SELF/.test(r.reviewPeriod)).map(r => r.employeeId).sort();
  assert.deepStrictEqual(await ids(other), ['T-OTHER']);
  assert.deepStrictEqual(await ids(emp), ['T-EMP', 'T-OTHER']);
  assert.deepStrictEqual(await ids(hr), ['T-EMP', 'T-OTHER']);
  // the other lists and the dashboard use the same scope: nothing outside T-OTHER's own records
  for (const path of ['goals', 'annual-reviews', 'promotions', 'increments', 'pip']) {
    const r = await call('GET', `/api/performance/${path}`, other);
    assert.strictEqual(r.status, 200);
    assert.ok(r.data.every(x => x.employeeId === 'T-OTHER'), `${path} leaked ${r.data.map(x => x.employeeId)}`);
  }
});

test('a request that arrives while the database link is down waits for the reconnect instead of 503 (Bug 077)', async () => {
  await mongoose.connection.close();
  assert.notStrictEqual(mongoose.connection.readyState, 1);
  const r = await call('GET', '/api/leaves', emp);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual(mongoose.connection.readyState, 1);
});

test('leave: two simultaneous approvals -> one succeeds, the other gets 409; one notification (Bug 079)', async () => {
  const Notification = require('../models/Notification');
  const applied = await call('POST', '/api/leaves', other, { type: 'Casual', start: '2026-12-21', end: '2026-12-21', reason: 'T-079' });
  assert.strictEqual(applied.status, 201, JSON.stringify(applied.data));
  const before = await Notification.countDocuments({ empId: 'T-OTHER', title: 'Leave request Approved' });
  const both = await Promise.all([1, 2].map(() => call('PUT', `/api/leaves/${applied.data._id}`, hr, { status: 'Approved' })));
  assert.deepStrictEqual(both.map(r => r.status).sort(), [200, 409]);
  assert.strictEqual(await Notification.countDocuments({ empId: 'T-OTHER', title: 'Leave request Approved' }), before + 1);
  assert.strictEqual((await call('PUT', `/api/leaves/${applied.data._id}`, hr, { status: 'Rejected' })).status, 409, 'decided leave cannot be changed');
});

test('employee designation must contain letters, on create and on update (Bug 081)', async () => {
  const bad = await call('PUT', '/api/employees/T-OTHER', hr, { role: '987623450755' });
  assert.strictEqual(bad.status, 400);
  assert.match(bad.data.message, /must contain letters/);
  assert.strictEqual((await Employee.findOne({ id: 'T-OTHER' })).role, 'employee', 'not saved');
  const create = await call('POST', '/api/employees', hr, { name: 'T-081', email: 't-081@test.local', dept: 'Engineering', role: '12345', joined: '2024-01-01' });
  assert.strictEqual(create.status, 400);
  assert.strictEqual(await Employee.countDocuments({ email: 't-081@test.local' }), 0);
});

test('org history lists: employees see only their own records, HR sees all', async () => {
  const D = require('../models/DesignationHistory');
  await D.create([{ employeeId: 'T-EMP', employeeName: 'T-EMP', oldDesignation: 'A', newDesignation: 'B' }, { employeeId: 'T-OTHER', employeeName: 'T-OTHER', oldDesignation: 'A', newDesignation: 'C' }]);
  try {
    for (const path of ['/api/org/designation-history', '/api/org/transfer-history', '/api/org/reporting-history']) {
      const r = await call('GET', path, emp);
      assert.strictEqual(r.status, 200, path);
      assert.ok(r.data.every(x => x.employeeId === 'T-EMP'), `${path} leaks other employees`);
    }
    const mine = await call('GET', '/api/org/designation-history', emp);
    assert.strictEqual(mine.data.length, 1);
    const all = await call('GET', '/api/org/designation-history', hr);
    assert.ok(all.data.filter(x => /^T-/.test(x.employeeId)).length >= 2);
  } finally { await D.deleteMany({ employeeId: /^T-/ }); }
});

test('leave policy: HR sets quotas, weekends and holidays; leave days skip them; employees cannot change it', async () => {
  const LeaveSettings = require('../models/LeaveSettings');
  const y = new Date().getUTCFullYear() + 1;
  // find a Monday in June next year so the expected counts are exact
  let mon = new Date(Date.UTC(y, 5, 1)); while (mon.getUTCDay() !== 1) mon = new Date(mon.getTime() + 864e5);
  const day = (offset) => new Date(mon.getTime() + offset * 864e5).toISOString().slice(0, 10);
  try {
    const policy = { quotas: { Casual: 5, Sick: 12, Earned: 15 }, weekendDays: [0, 6], holidays: [{ date: day(2), name: 'T-Holiday' }] };
    assert.strictEqual((await call('PUT', '/api/leaves/settings', emp, policy)).status, 403, 'employee cannot edit');
    assert.strictEqual((await call('PUT', '/api/leaves/settings', hr, { ...policy, quotas: { Casual: -1, Sick: 1, Earned: 1 } })).status, 400);
    assert.strictEqual((await call('PUT', '/api/leaves/settings', hr, { ...policy, holidays: [{ date: 'x', name: '' }] })).status, 400);
    assert.strictEqual((await call('PUT', '/api/leaves/settings', hr, policy)).status, 200);
    const seen = await call('GET', '/api/leaves/settings', emp);
    assert.strictEqual(seen.data.holidays[0].name, 'T-Holiday', 'employees can read the holiday list');

    // Mon..Sun = 7 calendar days; minus Sat, Sun and the Wednesday holiday = 4 working days
    const a = await call('POST', '/api/leaves', other, { type: 'Casual', start: day(0), end: day(6), reason: 'T-policy' });
    assert.strictEqual(a.status, 201, JSON.stringify(a.data));
    const bal = await call('GET', `/api/leaves/balance?year=${y}`, other);
    assert.deepStrictEqual([bal.data.balance.Casual.quota, bal.data.balance.Casual.pending, bal.data.balance.Casual.available], [5, 4, 1]);
    // only a weekend: nothing to take
    const wk = await call('POST', '/api/leaves', other, { type: 'Sick', start: day(12), end: day(13), reason: 'T-policy' });
    assert.strictEqual(wk.status, 400);
    assert.match(wk.data.message, /weekends or holidays/);
    // 2 more casual working days would exceed the quota of 5
    assert.strictEqual((await call('POST', '/api/leaves', other, { type: 'Casual', start: day(7), end: day(8), reason: 'T-policy' })).status, 400);
  } finally {
    await LeaveSettings.deleteMany({});
    await Leave.deleteMany({ reason: 'T-policy' });
  }
});

test('reports export: HR gets CSV files; employees are refused; dates validated; formulas neutralised', async () => {
  assert.strictEqual((await call('GET', '/api/reports/export/employees', emp)).status, 403);
  assert.strictEqual((await call('GET', '/api/reports/export/leave?from=2026-02-01&to=2026-01-01', hr)).status, 400);
  assert.strictEqual((await call('GET', '/api/reports/export/attendance', hr)).status, 400);
  assert.strictEqual((await call('GET', '/api/reports/export/nope', hr)).status, 404);
  const list = await call('GET', '/api/reports/export/employees', hr);
  assert.strictEqual(list.status, 200);
  assert.match(list.headers.get('content-type'), /text\/csv/);
  assert.match(list.headers.get('content-disposition'), /attachment; filename="employees_/);
  assert.ok(list.data.includes('T-OTHER'), 'test employee listed');
  assert.ok(!/password/i.test(list.data), 'no password column');
  const head = await call('GET', '/api/reports/export/headcount', hr);
  assert.match(head.data, /All departments/);
  const { toCsv } = require('../routes/reports');
  assert.strictEqual(toCsv(['p'], [['+91 90000 00001'], ['-5'], ['+cmd|x']]), "﻿p\r\n+91 90000 00001\r\n-5\r\n'+cmd|x\r\n", 'phones stay readable; formula-like text is neutralised');
  assert.strictEqual(toCsv(['a'], [['=HYPERLINK("x")'], ['Smith, J']]), '﻿a\r\n"\'=HYPERLINK(""x"")"\r\n"Smith, J"\r\n');
});

test('unexpected server errors: user gets an error ID, not internal details; one structured log line with that ID', async () => {
  const realFind = Leave.find, realLog = console.error;
  const logged = [];
  Leave.find = () => { throw new Error('internal detail: secret-ish text'); };
  console.error = (line) => logged.push(String(line));
  try {
    const r = await call('GET', '/api/leaves?email=someone@example.com', emp);
    assert.strictEqual(r.status, 500);
    assert.match(r.data.errorId, /^[0-9a-f]{8}$/);
    assert.ok(!JSON.stringify(r.data).includes('secret-ish'), 'internal message not sent to the user');
    const line = JSON.parse(logged.find(l => l.includes(r.data.errorId)));
    assert.deepStrictEqual([line.status, line.method, line.path, line.user], [500, 'GET', '/api/leaves', 'T-EMP']);
    assert.ok(!logged.join(' ').includes('someone@example.com'), 'query string not logged');
  } finally {
    Leave.find = realFind; console.error = realLog;
  }
});

test('health: strict mode answers 200 when the database is connected (for uptime monitors)', async () => {
  const r = await call('GET', '/api/health?strict=1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.database, 'connected');
});

test('bulk import: preview validates every row, saves only valid new rows, skips duplicates, sets opening leave (B1)', async () => {
  const row = (n, extra = {}) => ({ name: `T-IMP ${n}`, email: `t-imp${n}@test.local`, phone: '98765 43210', aadhaar: '1234 5678 9012', department: 'Engineering', designation: 'Developer', joined: '2025-01-15', gender: 'Female', ...extra });
  const rows = [
    row(1, { casual_used: '3' }),
    row(2),
    row(3, { phone: '123' }),                     // bad phone
    row(4, { designation: 'hr' }),                // would grant HR access
    row(1),                                       // same email again in the file
    row(5, { email: 't-emp@test.local' })         // already an employee
  ];
  try {
    assert.strictEqual((await call('POST', '/api/employees/import', emp, { rows })).status, 403, 'HR only');
    const preview = await call('POST', '/api/employees/import', hr, { rows, dryRun: true });
    assert.strictEqual(preview.status, 200);
    assert.deepStrictEqual(preview.data.summary, { total: 6, ok: 2, duplicates: 2, errors: 2 });
    assert.deepStrictEqual(preview.data.results.map(r => r.status), ['ok', 'ok', 'error', 'error', 'duplicate', 'duplicate']);
    assert.match(preview.data.results[2].message, /phone/);
    assert.strictEqual(await Employee.countDocuments({ email: /^t-imp/ }), 0, 'preview saves nothing');

    const done = await call('POST', '/api/employees/import', hr, { rows, dryRun: false });
    assert.strictEqual(done.status, 201);
    assert.strictEqual(done.data.created.length, 2);
    assert.ok(done.data.created.every(c => c.tempPassword && c.id.startsWith('EMP-')));
    const saved = await Employee.findOne({ email: 't-imp1@test.local' });
    assert.strictEqual(saved.role, 'Developer');
    assert.notStrictEqual(saved.password, done.data.created[0].tempPassword, 'password stored hashed');
    const tok = await login('t-imp1@test.local', done.data.created[0].tempPassword);
    assert.ok(tok, 'imported employee can log in with the one-time password');
    const bal = await call('GET', '/api/leaves/balance', tok);
    assert.strictEqual(bal.data.balance.Casual.used, 3, 'opening leave counted');
    assert.strictEqual(await Employee.countDocuments({ email: /^t-imp/ }), 2);
  } finally {
    await Employee.deleteMany({ email: /^t-imp/ });
  }
});
