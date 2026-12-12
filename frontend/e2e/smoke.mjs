// UI smoke test: renders the built app with a mocked API (no backend or database needed) and checks that
// key screens of both portals load without JavaScript errors and show real content.
// Run: npm run build && npm run test:ui   (uses Chromium from `npx playwright install chromium`,
// or set CHROME_PATH to a local Chrome).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert';

const PORT = 4179;
const BASE = `http://localhost:${PORT}`;
const hrUser = { _id: 'a1', id: 'EMP-1001', name: 'Venkat', role: 'hr', email: 'hr@x.in', dept: 'HR', status: 'Approved' };
const empUser = { _id: 'a2', id: 'EMP-0002', name: 'Aditya Kumar', role: 'employee', email: 'aditya@x.in', dept: 'Engineering', status: 'Approved' };
const entry = { _id: 'e1', runId: 'r1', month: '2026-11', employeeId: 'EMP-0002', employeeName: 'Aditya Kumar', dept: 'Engineering', totalDays: 30, lopDays: 0, payableDays: 30,
  gross: 30000, totalDeductions: 2000, net: 28000, employerCost: 31800, warnings: [], inputs: {},
  earnings: [{ code: 'BASIC', name: 'Basic', amount: 15000 }, { code: 'HRA', name: 'HRA', amount: 15000 }],
  deductions: [{ code: 'PF', name: 'Provident Fund (employee)', amount: 1800 }, { code: 'PT', name: 'Professional Tax', amount: 200 }], employer: [] };
const run = { _id: 'r1', month: '2026-11', status: 'Calculated', totals: { employees: 1, gross: 30000, deductions: 2000, net: 28000, employerCost: 31800 }, skipped: [], history: [] };

const mock = (user) => (path) => {
  if (path.endsWith('/auth/me')) return user;
  if (path.endsWith('/payroll/runs')) return [run];
  if (path.endsWith('/payroll/runs/r1')) return { run, entries: [entry] };
  if (path.endsWith('/payroll/my/structure')) return { structure: { effectiveFrom: '2026-04', components: [{ code: 'BASIC', name: 'Basic', monthly: 15000, pfWage: true }, { code: 'HRA', name: 'HRA', monthly: 15000 }], pfApplicable: true }, profile: null };
  if (path.endsWith('/payroll/my/payslips')) return [entry];
  if (path.endsWith('/payroll/loans')) return [{ _id: 'l1', employeeId: 'EMP-0002', employeeName: 'Aditya Kumar', kind: 'Advance', principal: 20000, instalment: 5000, startMonth: '2026-11', status: 'Active', recovered: 5000, balance: 15000, reason: 'Medical' }];
  if (path.endsWith('/payroll/my/loans')) return [{ _id: 'l1', kind: 'Advance', principal: 20000, instalment: 5000, startMonth: '2026-11', status: 'Active', recovered: 5000, balance: 15000 }];
  if (path.endsWith('/payroll/runs/r1/lop-suggestions')) return [{ entryId: 'e1', employeeId: 'EMP-0002', employeeName: 'Aditya Kumar', currentLop: 0, workingDays: 20, counted: 8, present: 6, leave: 1, holidays: 1, absentDates: ['2026-11-06'], lopDays: 1 }];
  if (path.includes('/payroll/my/declaration')) return { financialYear: '2026-27', sec80C: 150000 };
  if (path.includes('/payroll/my/tax-statement')) return { financialYear: '2026-27', monthsIncluded: 1, grossSalary: 30000, standardDeduction: 75000, ptDeduction: 0, deductionsTotal: 0, taxableIncome: 0, tax: { total: 0 }, tdsDeducted: 0, tdsByMonth: [{ month: '2026-11', gross: 30000, tds: 0 }], note: 'Built from locked payroll months only.' };
  return null;
};

const startServer = () => new Promise((resolve, reject) => {
  const p = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const t = setTimeout(() => reject(new Error('vite preview did not start')), 20000);
  p.stdout.on('data', d => { if (String(d).includes(String(PORT))) { clearTimeout(t); resolve(p); } });
  p.on('error', reject);
});

const check = async (browser, { name, user, path, expect, steps = [] }, width = 1366) => {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const m = mock(user)(new URL(route.request().url()).pathname);
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'X-Data-Source': 'live' }, body: JSON.stringify(m ?? (route.request().method() === 'GET' ? [] : {})) });
  });
  await page.addInitScript(u => { localStorage.setItem('token', 'mock'); localStorage.setItem('cached_user', JSON.stringify(u)); }, user);
  await page.goto(BASE + path, { waitUntil: 'load', timeout: 20000 });
  await page.waitForTimeout(1500);
  for (const s of steps) { await s(page); await page.waitForTimeout(800); }
  for (const text of expect) await page.getByText(text, { exact: false }).first().waitFor({ timeout: 8000 });
  assert.deepStrictEqual(errors, [], `${name} @${width}px threw: ${errors.join(' | ')}`);
  await page.close();
  console.log(`ok - ${name} @${width}px`);
};

const server = await startServer();
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
let failed = 0;
const cases = [
  { name: 'login page', user: null, path: '/login', expect: ['Sign'] },
  { name: 'HR payroll runs', user: hrUser, path: '/hr/payroll-management', expect: ['Run payroll', 'November 2026'] },
  { name: 'HR payroll run detail', user: hrUser, path: '/hr/payroll-management', expect: ['Aditya Kumar', 'Net pay'],
    steps: [async p => { await p.getByRole('button', { name: 'Open', exact: true }).first().click(); }] },
  { name: 'HR loss of pay from attendance', user: hrUser, path: '/hr/payroll-management', expect: ['Working days counted', 'Apply to 1 employee'],
    steps: [async p => { await p.getByRole('button', { name: 'Open', exact: true }).first().click(); }, async p => { await p.getByRole('button', { name: /Loss of pay from attendance/ }).click(); }] },
  { name: 'HR loans tab', user: hrUser, path: '/hr/payroll-management', expect: ['Loans and salary advances', '₹15,000'],
    steps: [async p => { await p.getByRole('tab', { name: /Loans/ }).click(); }] },
  { name: 'HR TDS and Form 16 tab', user: hrUser, path: '/hr/payroll-management', expect: ['Quarterly TDS', 'Form 16 (Part B)'],
    steps: [async p => { await p.getByRole('tab', { name: /TDS/ }).click(); }] },
  { name: 'employee payroll', user: empUser, path: '/employee/RU1QLTAwMDI/emp-payroll', expect: ['My salary structure', 'My payslips', 'November 2026', 'My loans and advances', 'Download Form 16 Part B'] }
];
for (const c of cases) {
  for (const w of [1366, 390]) {
    try {
      if (!c.user) { // login page: no stored session
        const page = await browser.newPage({ viewport: { width: w, height: 900 } });
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.route('**/api/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
        await page.goto(BASE + c.path, { waitUntil: 'load', timeout: 20000 });
        assert.deepStrictEqual(errors, [], `${c.name} threw: ${errors.join(' | ')}`);
        await page.close(); console.log(`ok - ${c.name} @${w}px`);
      } else await check(browser, c, w);
    } catch (e) { failed++; console.error(`not ok - ${c.name} @${w}px: ${e.message.split('\n')[0]}`); }
  }
}
// Every module of both portals with empty data: none may fall into the error screen
const hrMods = 'dashboard employee-management org-structure attendance-leave payroll-management document-vault recruitment-ats performance-appraisal training-competency employee-experience hr-budgeting statutory-compliance compliance-calendar exit-management policy-repository approval-matrix action-closure observation-tracker internal-audit hr-audit notification-system reports-analytics settings-profile hr-profile hr-tickets onboarding-workflow'.split(' ');
const empMods = 'emp-dashboard emp-attendance emp-payroll emp-engagement emp-helpdesk emp-learning emp-meetings emp-notifications emp-pip emp-policies emp-profile emp-reports emp-settings emp-tasks exit-management recruitment statutory-compliance'.split(' ');
for (const [user, paths] of [[hrUser, hrMods.map(m => '/hr/' + m).concat(['/organization'])], [empUser, empMods.map(m => '/employee/RU1QLTAwMDI/' + m)]]) {
  for (const path of paths) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/**', r => { const p = new URL(r.request().url()).pathname; r.fulfill({ status: 200, contentType: 'application/json', headers: { 'X-Data-Source': 'live' }, body: JSON.stringify(p.endsWith('/auth/me') ? user : (r.request().method() === 'GET' ? [] : {})) }); });
    await page.addInitScript(u => { localStorage.setItem('token', 'mock'); localStorage.setItem('cached_user', JSON.stringify(u)); }, user);
    try {
      await page.goto(BASE + path, { waitUntil: 'load', timeout: 20000 });
      await page.waitForTimeout(1500);
      const crashed = await page.getByText('Something went wrong').count();
      assert.ok(!crashed && !errors.length, `${path}: ${crashed ? 'error screen' : ''} ${errors.join(' | ')}`);
      console.log(`ok - module ${path}`);
    } catch (e) { failed++; console.error(`not ok - module ${path}: ${e.message.split('\n')[0]}`); }
    await page.close();
  }
}
await browser.close();
try { process.kill(-server.pid); } catch { server.kill(); }
if (failed) { console.error(`${failed} UI check(s) failed`); process.exit(1); }
console.log('all UI checks passed');
process.exit(0);
