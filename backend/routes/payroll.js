// Payroll v1: salary structures, statutory rules, monthly runs, payslips.
// HR manages everything; an employee can read only their own structure and their payslips from locked runs.
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Employee = require('../models/Employee');
const SalaryStructure = require('../models/SalaryStructure');
const PayrollProfile = require('../models/PayrollProfile');
const PayrollRule = require('../models/PayrollRule');
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const { protect, adminOnly } = require('../middleware/auth');
const { calculateEntry, isValidMonth, DEFAULT_RULES } = require('../services/payroll/calc');
const { monthlyTds, financialYear, taxRuleFor, annualTax, allowedDeductions, DEFAULT_TAX_RULES } = require('../services/payroll/tax');
const TaxRule = require('../models/TaxRule');
const TaxDeclaration = require('../models/TaxDeclaration');
const Loan = require('../models/Loan');
const Leave = require('../models/Leave');
const Timesheet = require('../models/Timesheet');
const LeaveSettings = require('../models/LeaveSettings');
const { recoveredByLoan, recoveriesFor, loanStatus } = require('../services/payroll/loans');
const { suggestLop } = require('../services/payroll/lop');
const { validate } = require('../utils/validators');

const actor = (req) => req.user?.name || req.user?.email || 'HR';
const myId = (req) => String(req.user?.id || '');
const mask = (acct) => (acct ? `XXXX${String(acct).slice(-4)}` : '');
const num = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));
const bad = (res, message, status = 400) => res.status(status).json({ message });

// Malformed ids answer 404 instead of a database cast error
for (const p of ['id', 'entryId', 'loanId']) {
  router.param(p, (req, res, next, value) => (mongoose.isValidObjectId(value) ? next() : res.status(404).json({ message: 'Not found' })));
}

// ---------- Rules ----------

// The national PF and ESI rules are created on first use, so a new company can run payroll at once.
// They are ordinary documents: HR can add a newer rule when the law changes.
const ensureDefaultRules = async () => {
  const count = await PayrollRule.countDocuments({ type: { $in: ['PF', 'ESI'] } });
  if (count === 0) await PayrollRule.insertMany(DEFAULT_RULES.map(r => ({ ...r, createdBy: 'system default' })));
};
const loadRules = async () => {
  await ensureDefaultRules();
  return PayrollRule.find({ active: true }).lean();
};

router.get('/rules', protect, adminOnly, async (req, res, next) => {
  try {
    await ensureDefaultRules();
    res.json(await PayrollRule.find().sort({ type: 1, state: 1, effectiveFrom: -1 }).lean());
  } catch (e) { next(e); }
});

const cleanRule = (b) => {
  const r = { type: b.type, effectiveFrom: b.effectiveFrom, state: (b.state || '').trim(), note: (b.note || '').slice(0, 500) };
  if (!['PF', 'ESI', 'PT', 'LWF'].includes(r.type)) return { error: 'Rule type must be PF, ESI, PT or LWF.' };
  if (!isValidMonth(r.effectiveFrom)) return { error: 'Effective from must be a month like 2026-10.' };
  if (['PT', 'LWF'].includes(r.type) && !r.state) return { error: 'State is required for PT and LWF rules.' };
  const nonNeg = (k) => { const v = Number(b[k]); if (!Number.isFinite(v) || v < 0) throw new Error(`${k} must be a number of 0 or more.`); return v; };
  try {
    if (r.type === 'PF') Object.assign(r, { wageCeiling: nonNeg('wageCeiling'), employeeRate: nonNeg('employeeRate'), employerRate: nonNeg('employerRate'), epsRate: nonNeg('epsRate') });
    if (r.type === 'ESI') Object.assign(r, { wageLimit: nonNeg('wageLimit'), employeeRate: nonNeg('employeeRate'), employerRate: nonNeg('employerRate') });
    if (r.type === 'PT') {
      if (!Array.isArray(b.slabs) || !b.slabs.length) return { error: 'Add at least one PT slab.' };
      r.slabs = b.slabs.map(s => ({
        min: Number(s.min) || 0,
        max: s.max === '' || s.max === null || s.max === undefined ? null : Number(s.max),
        amount: Number(s.amount) || 0,
        febAmount: s.febAmount === '' || s.febAmount === null || s.febAmount === undefined ? null : Number(s.febAmount)
      }));
      if (r.slabs.some(s => [s.min, s.amount, s.max ?? 0, s.febAmount ?? 0].some(v => !Number.isFinite(v) || v < 0))) return { error: 'PT slab values must be numbers of 0 or more.' };
    }
    if (r.type === 'LWF') Object.assign(r, { employeeAmount: nonNeg('employeeAmount'), employerAmount: nonNeg('employerAmount') });
  } catch (e) { return { error: e.message }; }
  if (Array.isArray(b.months) && b.months.length) {
    r.months = b.months.map(Number).filter(m => m >= 1 && m <= 12);
  }
  return { rule: r };
};

router.post('/rules', protect, adminOnly, async (req, res, next) => {
  try {
    const { rule, error } = cleanRule(req.body || {});
    if (error) return bad(res, error);
    const created = await PayrollRule.create({ ...rule, createdBy: actor(req) });
    res.status(201).json(created);
  } catch (e) { next(e); }
});

// Rules are never edited in place (old months must keep their rule); they can be switched off.
router.put('/rules/:id/active', protect, adminOnly, async (req, res, next) => {
  try {
    const rule = await PayrollRule.findByIdAndUpdate(req.params.id, { active: !!req.body.active }, { new: true });
    if (!rule) return bad(res, 'Rule not found', 404);
    res.json(rule);
  } catch (e) { next(e); }
});

// ---------- Salary structures and payroll profiles ----------

const currentStructure = (employeeId, month) => SalaryStructure
  .findOne({ employeeId, effectiveFrom: { $lte: month } })
  .sort({ effectiveFrom: -1 }).lean();

const thisMonth = () => new Date().toISOString().slice(0, 7);

router.get('/structures', protect, adminOnly, async (req, res, next) => {
  try {
    const month = isValidMonth(req.query.month) ? req.query.month : thisMonth();
    const employees = await Employee.find({ status: 'Approved' }).select('id name dept designation role').lean();
    const all = await SalaryStructure.find({ effectiveFrom: { $lte: month } }).sort({ effectiveFrom: -1 }).lean();
    const latest = new Map();
    for (const s of all) if (!latest.has(s.employeeId)) latest.set(s.employeeId, s);
    const profiles = new Map((await PayrollProfile.find().lean()).map(p => [p.employeeId, p]));
    res.json(employees.map(e => ({
      employee: e,
      structure: latest.get(e.id) || null,
      profile: profiles.get(e.id) || null
    })));
  } catch (e) { next(e); }
});

router.get('/structures/:employeeId/history', protect, adminOnly, async (req, res, next) => {
  try {
    res.json(await SalaryStructure.find({ employeeId: req.params.employeeId }).sort({ effectiveFrom: -1 }).lean());
  } catch (e) { next(e); }
});

// Create a salary version (a revision is a new version with a later month).
router.post('/structures', protect, adminOnly, async (req, res, next) => {
  try {
    const b = req.body || {};
    const employee = await Employee.findOne({ id: b.employeeId }).select('id name').lean();
    if (!employee) return bad(res, 'Choose an existing employee.');
    if (!isValidMonth(b.effectiveFrom)) return bad(res, 'Effective from must be a month like 2026-12.');
    const components = (Array.isArray(b.components) ? b.components : [])
      .map(c => ({ code: String(c.code || c.name || '').trim().toUpperCase().replace(/\s+/g, '_').slice(0, 20), name: String(c.name || '').trim(), monthly: Number(c.monthly), pfWage: !!c.pfWage }))
      .filter(c => c.name);
    if (!components.length) return bad(res, 'Add at least one salary component.');
    if (components.some(c => !Number.isFinite(c.monthly) || c.monthly < 0)) return bad(res, 'Component amounts must be numbers of 0 or more.');
    if (new Set(components.map(c => c.code)).size !== components.length) return bad(res, 'Each component needs a different name.');
    const tds = Number(b.tdsMonthly || 0);
    if (!Number.isFinite(tds) || tds < 0) return bad(res, 'Monthly TDS must be 0 or more.');

    const doc = {
      employeeId: employee.id, employeeName: employee.name, effectiveFrom: b.effectiveFrom,
      ctcAnnual: Number(b.ctcAnnual) || 0, components,
      pfApplicable: b.pfApplicable !== false, pfOnActual: !!b.pfOnActual, esiApplicable: b.esiApplicable !== false,
      ptState: String(b.ptState || '').trim(), lwfState: String(b.lwfState || '').trim(),
      tdsMonthly: tds, tdsMode: b.tdsMode === 'auto' ? 'auto' : 'manual', remarks: String(b.remarks || '').slice(0, 500), createdBy: actor(req)
    };
    // Locked months are history: a version may not start in or before a locked month.
    const locked = await PayrollRun.findOne({ status: 'Locked', month: { $gte: doc.effectiveFrom } }).select('month').lean();
    if (locked) return bad(res, `Payroll for ${locked.month} is locked. Start this salary version after that month.`, 409);
    const saved = await SalaryStructure.findOneAndUpdate(
      { employeeId: doc.employeeId, effectiveFrom: doc.effectiveFrom }, doc, { upsert: true, new: true, runValidators: true }
    );
    res.status(201).json(saved);
  } catch (e) { next(e); }
});

router.put('/profiles/:employeeId', protect, adminOnly, async (req, res, next) => {
  try {
    const b = req.body || {};
    const employee = await Employee.findOne({ id: req.params.employeeId }).select('id').lean();
    if (!employee) return bad(res, 'Employee not found', 404);
    const errors = validate({
      PAN: ['pan', b.pan], UAN: ['uan', b.uan], IFSC: ['ifsc', b.ifsc], 'Account number': ['bankAccount', b.accountNumber]
    });
    const first = Object.values(errors)[0];
    if (first) return res.status(400).json({ message: first, errors });
    const fields = ['pan', 'uan', 'esiNumber', 'bankName', 'accountNumber', 'ifsc', 'workState', 'taxRegime'];
    const update = { updatedBy: actor(req) };
    for (const f of fields) if (b[f] !== undefined) update[f] = String(b[f]).trim();
    if (update.taxRegime && !['new', 'old'].includes(update.taxRegime)) return bad(res, 'Tax regime must be new or old.');
    const saved = await PayrollProfile.findOneAndUpdate({ employeeId: employee.id }, update, { upsert: true, new: true, runValidators: true });
    res.json(saved);
  } catch (e) { next(e); }
});

// ---------- Runs ----------

const ENTRY_INPUTS = ['lopDays', 'bonus', 'arrears', 'reimbursement', 'otherDeductions'];

const ensureTaxRules = async () => {
  if (await TaxRule.countDocuments() === 0) await TaxRule.insertMany(DEFAULT_TAX_RULES.map(r => ({ ...r, createdBy: 'system default' })));
};
const loadTaxRules = async () => { await ensureTaxRules(); return TaxRule.find({ active: true }).lean(); };

// Salary, PF, PT and TDS already paid to this employee earlier in the same financial year
const yearToDate = async (employeeId, month, excludeRunId) => {
  const fy = financialYear(month);
  const earlier = await PayrollEntry.find({ employeeId, month: { $gte: fy.start, $lt: month }, ...(excludeRunId ? { runId: { $ne: excludeRunId } } : {}) })
    .select('gross deductions').lean();
  const pick = (e, code) => (e.deductions || []).filter(d => d.code === code).reduce((t, d) => t + (d.amount || 0), 0);
  return {
    gross: earlier.reduce((t, e) => t + (e.gross || 0), 0),
    tds: earlier.reduce((t, e) => t + pick(e, 'TDS'), 0),
    pt: earlier.reduce((t, e) => t + pick(e, 'PT'), 0)
  };
};

// Calculate one entry. With tdsMode 'auto' (and no TDS typed for this month) the TDS comes from the tax engine.
const calcFor = async (entryInputs, structure, month, rules, ctx = {}) => {
  const inputs = { ...(entryInputs || {}), recoveries: ctx.recoveries || [] };
  const typed = inputs.tdsOverride !== undefined && inputs.tdsOverride !== null && inputs.tdsOverride !== '';
  if (structure?.tdsMode !== 'auto' || typed) {
    const result = calculateEntry({ month, structure, inputs, rules });
    return { ...result, tdsSource: typed ? 'override' : (Number(structure?.tdsMonthly) > 0 ? 'manual' : 'none'), taxProjection: null };
  }
  // First pass without TDS to get this month's gross and PT, then the tax engine, then the final pass.
  const first = calculateEntry({ month, structure: { ...structure, tdsMonthly: 0 }, inputs, rules });
  const regime = ctx.profile?.taxRegime === 'old' ? 'old' : 'new';
  const rule = taxRuleFor(ctx.taxRules || [], regime, month);
  const fixedMonthlyGross = (structure.components || []).reduce((t, c) => t + (Number(c.monthly) || 0), 0);
  const ytd = ctx.ytd || { gross: 0, tds: 0, pt: 0 };
  const pt = (first.deductions.find(d => d.code === 'PT') || {}).amount || 0;
  const tax = monthlyTds({ month, currentGross: first.gross, fixedMonthlyGross, currentPt: pt, ytd, declaration: ctx.declaration || {}, rule });
  const result = calculateEntry({ month, structure: { ...structure, tdsMonthly: 0 }, inputs: { ...inputs, tdsOverride: tax.tds }, rules });
  return { ...result, warnings: [...result.warnings, ...(tax.warning ? [tax.warning] : []), ...(tax.warnings || [])], tdsSource: 'auto', taxProjection: tax.projection || null };
};

// Locked payroll entries' loan lines -> amount recovered per loan
const lockedLoanEntries = async (filter = {}) => {
  const locked = await PayrollRun.find({ status: 'Locked' }).select('_id').lean();
  return PayrollEntry.find({ ...filter, runId: { $in: locked.map(r => r._id) }, 'deductions.code': 'LOAN' }).select('employeeId month deductions').lean();
};
const employeeRecoveries = async (employeeId, month) => {
  const loans = await Loan.find({ employeeId, status: 'Active', startMonth: { $lte: month } }).lean();
  if (!loans.length) return [];
  // Earlier months count whether or not they are locked yet, so two open months never recover the same balance twice
  const earlier = await PayrollEntry.find({ employeeId, month: { $lt: month }, 'deductions.code': 'LOAN' }).select('deductions').lean();
  return recoveriesFor(loans, month, recoveredByLoan(earlier));
};
// Everything an entry calculation needs beyond the structure: loan recoveries, and the tax context when TDS is automatic
const entryContext = async (employeeId, month, runId, profile, structure, taxRules) => ({
  recoveries: await employeeRecoveries(employeeId, month),
  ...(structure.tdsMode === 'auto' ? await taxContext(employeeId, month, runId, profile, taxRules) : {})
});

const taxContext = async (employeeId, month, runId, profile, taxRules) => {
  const fy = financialYear(month).label;
  const [ytd, declaration] = await Promise.all([
    yearToDate(employeeId, month, runId),
    TaxDeclaration.findOne({ employeeId, financialYear: fy }).lean()
  ]);
  return { ytd, declaration: declaration || {}, profile, taxRules };
};

const refreshTotals = async (run) => {
  const entries = await PayrollEntry.find({ runId: run._id }).select('gross totalDeductions net employerCost').lean();
  run.totals = {
    employees: entries.length,
    gross: entries.reduce((s, e) => s + (e.gross || 0), 0),
    deductions: entries.reduce((s, e) => s + (e.totalDeductions || 0), 0),
    net: entries.reduce((s, e) => s + (e.net || 0), 0),
    employerCost: entries.reduce((s, e) => s + (e.employerCost || 0), 0)
  };
};

// (Re)calculate every approved employee for the run's month. Existing HR inputs are kept.
const calculateRun = async (run) => {
  const rules = await loadRules();
  const taxRules = await loadTaxRules();
  const employees = await Employee.find({ status: 'Approved' }).select('id name dept designation role joined').lean();
  const profiles = new Map((await PayrollProfile.find().lean()).map(p => [p.employeeId, p]));
  const existing = new Map((await PayrollEntry.find({ runId: run._id }).lean()).map(e => [e.employeeId, e]));
  const skipped = [];
  const keep = new Set();
  for (const emp of employees) {
    if (emp.role === 'hr' && !(await SalaryStructure.exists({ employeeId: emp.id }))) continue; // HR admin login without salary
    if (emp.joined && String(emp.joined).slice(0, 7) > run.month) { skipped.push({ employeeId: emp.id, name: emp.name, reason: 'Joins after this month' }); continue; }
    const structure = await currentStructure(emp.id, run.month);
    if (!structure) { skipped.push({ employeeId: emp.id, name: emp.name, reason: 'No salary structure for this month' }); continue; }
    const prev = existing.get(emp.id);
    const inputs = prev?.inputs || {};
    const p = profiles.get(emp.id) || {};
    const result = await calcFor(inputs, structure, run.month, rules, await entryContext(emp.id, run.month, run._id, p, structure, taxRules));
    await PayrollEntry.findOneAndUpdate(
      { runId: run._id, employeeId: emp.id },
      {
        runId: run._id, month: run.month, employeeId: emp.id, employeeName: emp.name, dept: emp.dept,
        designation: emp.designation || '', structureId: structure._id, inputs, ...result,
        bank: { bankName: p.bankName || '', accountNumber: p.accountNumber || '', ifsc: p.ifsc || '' },
        statutory: { pan: p.pan || '', uan: p.uan || '', esiNumber: p.esiNumber || '' }
      },
      { upsert: true, new: true }
    );
    keep.add(emp.id);
  }
  // Employees no longer eligible (e.g. structure removed) drop out of an unlocked run
  await PayrollEntry.deleteMany({ runId: run._id, employeeId: { $nin: [...keep] } });
  run.skipped = skipped;
  await refreshTotals(run);
};

router.get('/runs', protect, adminOnly, async (req, res, next) => {
  try { res.json(await PayrollRun.find().sort({ month: -1 }).lean()); } catch (e) { next(e); }
});

router.get('/runs/:id', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id).lean();
    if (!run) return bad(res, 'Payroll run not found', 404);
    const entries = await PayrollEntry.find({ runId: run._id }).sort({ employeeName: 1 }).lean();
    res.json({ run, entries });
  } catch (e) { next(e); }
});

router.post('/runs', protect, adminOnly, async (req, res, next) => {
  try {
    const month = req.body?.month;
    if (!isValidMonth(month)) return bad(res, 'Choose a month like 2026-12.');
    if (month > thisMonth()) return bad(res, 'Payroll can only be run for the current or a past month.');
    if (await PayrollRun.exists({ month })) return bad(res, `A payroll run for ${month} already exists. Open it instead.`, 409);
    let run;
    try {
      run = await PayrollRun.create({ month, createdBy: actor(req), history: [{ action: 'Created and calculated', by: actor(req) }] });
    } catch (e) {
      if (e.code === 11000) return bad(res, `A payroll run for ${month} already exists. Open it instead.`, 409);
      throw e;
    }
    await calculateRun(run);
    await run.save();
    res.status(201).json(run);
  } catch (e) { next(e); }
});

const mustBeEditable = (run, res) => {
  if (!run) { bad(res, 'Payroll run not found', 404); return false; }
  if (run.status !== 'Calculated') { bad(res, `This run is ${run.status}. Reopen it to make changes.`, 409); return false; }
  return true;
};

router.post('/runs/:id/recalculate', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id);
    if (!mustBeEditable(run, res)) return;
    await calculateRun(run);
    run.history.push({ action: 'Recalculated', by: actor(req) });
    await run.save();
    res.json(run);
  } catch (e) { next(e); }
});

// HR inputs for one employee in one month: loss of pay, bonus, arrears, reimbursement, other deductions, TDS.
router.put('/runs/:id/entries/:entryId', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id);
    if (!mustBeEditable(run, res)) return;
    const entry = await PayrollEntry.findOne({ _id: req.params.entryId, runId: run._id });
    if (!entry) return bad(res, 'Employee entry not found in this run', 404);
    const b = req.body || {};
    const inputs = { ...(entry.toObject().inputs || {}) };
    for (const k of ENTRY_INPUTS) {
      if (b[k] === undefined) continue;
      const v = Number(b[k] === '' ? 0 : b[k]);
      if (!Number.isFinite(v) || v < 0) return bad(res, `${k} must be a number of 0 or more.`);
      inputs[k] = v;
    }
    if (inputs.lopDays > entry.totalDays) return bad(res, `Loss of pay cannot exceed ${entry.totalDays} days.`);
    if (b.tdsOverride !== undefined) {
      const t = num(b.tdsOverride);
      if (t !== undefined && (!Number.isFinite(t) || t < 0)) return bad(res, 'TDS must be 0 or more.');
      inputs.tdsOverride = t === undefined ? null : t;
    }
    if (b.otherDeductionsLabel !== undefined) inputs.otherDeductionsLabel = String(b.otherDeductionsLabel).slice(0, 60);
    if (b.note !== undefined) inputs.note = String(b.note).slice(0, 300);

    const structure = await SalaryStructure.findById(entry.structureId).lean();
    if (!structure) return bad(res, 'The salary structure for this entry no longer exists. Recalculate the run.', 409);
    const profile = await PayrollProfile.findOne({ employeeId: entry.employeeId }).lean();
    const ctx = await entryContext(entry.employeeId, run.month, run._id, profile, structure, await loadTaxRules());
    const result = await calcFor(inputs, structure, run.month, await loadRules(), ctx);
    Object.assign(entry, { inputs, ...result });
    await entry.save();
    await refreshTotals(run);
    await run.save();
    res.json({ entry, totals: run.totals });
  } catch (e) { next(e); }
});

router.post('/runs/:id/approve', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findOneAndUpdate(
      { _id: req.params.id, status: 'Calculated' },
      { status: 'Approved', approvedBy: actor(req), approvedAt: new Date(), $push: { history: { action: 'Approved', by: actor(req) } } },
      { new: true }
    );
    if (!run) return bad(res, 'Only a calculated run can be approved (it may already be approved).', 409);
    res.json(run);
  } catch (e) { next(e); }
});

router.post('/runs/:id/lock', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findOneAndUpdate(
      { _id: req.params.id, status: 'Approved' },
      { status: 'Locked', lockedBy: actor(req), lockedAt: new Date(), $push: { history: { action: 'Locked; payslips released', by: actor(req) } } },
      { new: true }
    );
    if (!run) return bad(res, 'Approve the run before locking it.', 409);
    res.json(run);
  } catch (e) { next(e); }
});

router.post('/runs/:id/reopen', protect, adminOnly, async (req, res, next) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) return bad(res, 'Give a reason for reopening (at least 5 characters).');
    const run = await PayrollRun.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ['Approved', 'Locked'] } },
      { status: 'Calculated', $push: { history: { action: 'Reopened', by: actor(req), reason: reason.slice(0, 300) } } },
      { new: true }
    );
    if (!run) return bad(res, 'Only an approved or locked run can be reopened.', 409);
    res.json(run);
  } catch (e) { next(e); }
});

router.delete('/runs/:id', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id);
    if (!mustBeEditable(run, res)) return;
    await PayrollEntry.deleteMany({ runId: run._id });
    await run.deleteOne();
    res.json({ message: `Payroll run for ${run.month} deleted.` });
  } catch (e) { next(e); }
});

// ---------- Exports (CSV) ----------

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // stop spreadsheet formula injection
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const sendCsv = (res, name, header, rows) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send([header, ...rows].map(r => r.map(csvCell).join(',')).join('\n'));
};
const line = (list, code) => (list || []).find(x => x.code === code)?.amount || 0;

router.get('/runs/:id/export/:kind', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id).lean();
    if (!run) return bad(res, 'Payroll run not found', 404);
    const entries = await PayrollEntry.find({ runId: run._id }).sort({ employeeName: 1 }).lean();
    const kind = req.params.kind;
    if (kind === 'register') {
      return sendCsv(res, `payroll-register-${run.month}.csv`,
        ['Employee ID', 'Name', 'Department', 'Days', 'LOP days', 'Payable days', 'Gross', 'PF', 'ESI', 'PT', 'LWF', 'TDS', 'Other deductions', 'Total deductions', 'Net pay', 'Employer PF+EPS', 'Employer ESI', 'Employer cost'],
        entries.map(e => [e.employeeId, e.employeeName, e.dept, e.totalDays, e.lopDays, e.payableDays, e.gross,
          line(e.deductions, 'PF'), line(e.deductions, 'ESI'), line(e.deductions, 'PT'), line(e.deductions, 'LWF'), line(e.deductions, 'TDS'), line(e.deductions, 'OTHER'),
          e.totalDeductions, e.net, line(e.employer, 'EPS') + line(e.employer, 'EPF_ER'), line(e.employer, 'ESI_ER'), e.employerCost]));
    }
    if (kind === 'bank') {
      if (run.status === 'Calculated') return bad(res, 'Approve the run before downloading the bank file.', 409);
      const missing = entries.filter(e => !e.bank?.accountNumber || !e.bank?.ifsc);
      if (missing.length) return bad(res, `Bank details missing for: ${missing.map(e => e.employeeName).slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}`, 409);
      return sendCsv(res, `bank-transfer-${run.month}.csv`,
        ['Beneficiary name', 'Account number', 'IFSC', 'Amount', 'Narration'],
        entries.filter(e => e.net > 0).map(e => [e.employeeName, e.bank.accountNumber, e.bank.ifsc, e.net, `Salary ${run.month} ${e.employeeId}`]));
    }
    if (kind === 'statutory') {
      return sendCsv(res, `statutory-summary-${run.month}.csv`,
        ['Employee ID', 'Name', 'UAN', 'PF wages', 'Employee PF', 'Employer EPS', 'Employer EPF', 'ESI number', 'ESI wages', 'Employee ESI', 'Employer ESI', 'PT', 'LWF employee', 'LWF employer'],
        entries.map(e => [e.employeeId, e.employeeName, e.statutory?.uan, (e.deductions.find(d => d.code === 'PF') || {}).base || 0,
          line(e.deductions, 'PF'), line(e.employer, 'EPS'), line(e.employer, 'EPF_ER'), e.statutory?.esiNumber,
          (e.deductions.find(d => d.code === 'ESI') || {}).base || 0, line(e.deductions, 'ESI'), line(e.employer, 'ESI_ER'),
          line(e.deductions, 'PT'), line(e.deductions, 'LWF'), line(e.employer, 'LWF_ER')]));
    }
    return bad(res, 'Unknown export. Use register, bank or statutory.', 404);
  } catch (e) { next(e); }
});

// ---------- Loss of pay from attendance ----------

// Suggested loss-of-pay days for every employee in a run, from clock-ins, approved leave, weekends and holidays.
const lopSuggestions = async (run) => {
  const settings = (await LeaveSettings.findOne({ key: 'default' }).lean()) || {};
  const today = new Date().toISOString().slice(0, 10);
  const from = `${run.month}-01`, to = `${run.month}-31`;
  const entries = await PayrollEntry.find({ runId: run._id }).select('employeeId employeeName totalDays inputs').lean();
  const ids = entries.map(e => e.employeeId);
  const [punches, leaves, emps] = await Promise.all([
    Timesheet.find({ empId: { $in: ids }, date: { $gte: from, $lte: to } }).select('empId date').lean(),
    Leave.find({ empId: { $in: ids }, status: 'Approved', start: { $lte: to }, end: { $gte: from } }).select('empId start end').lean(),
    Employee.find({ id: { $in: ids } }).select('id joined').lean()
  ]);
  const joined = new Map(emps.map(e => [e.id, e.joined]));
  return entries.map(e => {
    const r = suggestLop({
      month: run.month, today, joined: joined.get(e.employeeId),
      weekendDays: settings.weekendDays || [0, 6], holidays: settings.holidays || [],
      punchDates: punches.filter(p => p.empId === e.employeeId).map(p => p.date),
      leaves: leaves.filter(l => l.empId === e.employeeId)
    });
    return { entryId: e._id, employeeId: e.employeeId, employeeName: e.employeeName, currentLop: e.inputs?.lopDays || 0, ...r, lopDays: Math.min(r.lopDays, e.totalDays) };
  });
};

router.get('/runs/:id/lop-suggestions', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id).lean();
    if (!run) return bad(res, 'Payroll run not found', 404);
    res.json(await lopSuggestions(run));
  } catch (e) { next(e); }
});

// Apply the suggestions to the chosen employees (all when none are named) and recalculate them.
router.post('/runs/:id/apply-lop', protect, adminOnly, async (req, res, next) => {
  try {
    const run = await PayrollRun.findById(req.params.id);
    if (!mustBeEditable(run, res)) return;
    const only = Array.isArray(req.body?.employeeIds) ? new Set(req.body.employeeIds.map(String)) : null;
    const rules = await loadRules();
    const taxRules = await loadTaxRules();
    let changed = 0;
    for (const sgt of await lopSuggestions(run)) {
      if (only && !only.has(sgt.employeeId)) continue;
      const entry = await PayrollEntry.findById(sgt.entryId);
      const structure = await SalaryStructure.findById(entry.structureId).lean();
      if (!structure) continue;
      const inputs = { ...(entry.toObject().inputs || {}), lopDays: sgt.lopDays };
      const profile = await PayrollProfile.findOne({ employeeId: entry.employeeId }).lean();
      Object.assign(entry, { inputs, ...(await calcFor(inputs, structure, run.month, rules, await entryContext(entry.employeeId, run.month, run._id, profile, structure, taxRules))) });
      await entry.save();
      changed++;
    }
    await refreshTotals(run);
    run.history.push({ action: 'Loss of pay applied from attendance', by: actor(req), reason: `${changed} employee(s)` });
    await run.save();
    res.json({ changed, totals: run.totals });
  } catch (e) { next(e); }
});

// ---------- Loans and advances ----------

const withStatus = async (loans) => {
  const rec = recoveredByLoan(await lockedLoanEntries({ employeeId: { $in: [...new Set(loans.map(l => l.employeeId))] } }));
  return loans.map(l => ({ ...l, ...loanStatus(l, rec) }));
};

router.get('/loans', protect, adminOnly, async (req, res, next) => {
  try {
    const q = req.query.status ? { status: String(req.query.status) } : {};
    const loans = await Loan.find(q).sort({ createdAt: -1 }).lean();
    const names = new Map((await Employee.find({ id: { $in: loans.map(l => l.employeeId) } }).select('id name').lean()).map(e => [e.id, e.name]));
    res.json((await withStatus(loans)).map(l => ({ ...l, employeeName: names.get(l.employeeId) || l.employeeId })));
  } catch (e) { next(e); }
});

router.post('/loans', protect, adminOnly, async (req, res, next) => {
  try {
    const b = req.body || {};
    const principal = Number(b.principal), instalment = Number(b.instalment);
    if (!(await Employee.exists({ id: String(b.employeeId || '') }))) return bad(res, 'Choose an employee.');
    if (!Number.isFinite(principal) || principal < 1) return bad(res, 'Amount must be at least ₹1.');
    if (!Number.isFinite(instalment) || instalment < 1 || instalment > principal) return bad(res, 'Monthly instalment must be between ₹1 and the amount.');
    if (!isValidMonth(String(b.startMonth || ''))) return bad(res, 'Recovery start month must be YYYY-MM.');
    if (await PayrollRun.exists({ month: b.startMonth, status: 'Locked' })) return bad(res, `Payroll for ${b.startMonth} is locked. Start recovery from a later month.`, 409);
    const loan = await Loan.create({
      employeeId: String(b.employeeId), kind: b.kind === 'Advance' ? 'Advance' : 'Loan', principal: Math.round(principal), instalment: Math.round(instalment),
      startMonth: b.startMonth, reason: String(b.reason || '').slice(0, 300), createdBy: actor(req), history: [{ action: 'Created', by: actor(req) }]
    });
    res.status(201).json(loan);
  } catch (e) { next(e); }
});

// Close (repaid outside payroll or written off) or cancel (entered by mistake). Recoveries already locked stay.
router.put('/loans/:loanId/status', protect, adminOnly, async (req, res, next) => {
  try {
    const status = req.body?.status;
    const note = String(req.body?.note || '').trim().slice(0, 300);
    if (!['Closed', 'Cancelled'].includes(status)) return bad(res, 'Status must be Closed or Cancelled.');
    if (!note) return bad(res, 'Add a note saying why.');
    const loan = await Loan.findById(req.params.loanId);
    if (!loan) return bad(res, 'Loan not found', 404);
    if (loan.status !== 'Active') return bad(res, `This ${loan.kind.toLowerCase()} is already ${loan.status}.`, 409);
    loan.status = status;
    loan.history.push({ action: status, by: actor(req), note });
    await loan.save();
    res.json(loan);
  } catch (e) { next(e); }
});

router.get('/my/loans', protect, async (req, res, next) => {
  try { res.json(await withStatus(await Loan.find({ employeeId: myId(req), status: { $ne: 'Cancelled' } }).sort({ createdAt: -1 }).lean())); } catch (e) { next(e); }
});

// ---------- Quarterly TDS (Form 24Q annexure data) ----------

// One row per employee per month of the quarter, from locked runs: the deductee details the
// return-preparation utility (RPU) asks for. Filing itself is done in the RPU / by the CA.
const QUARTERS = { Q1: ['04', '05', '06'], Q2: ['07', '08', '09'], Q3: ['10', '11', '12'], Q4: ['01', '02', '03'] };
router.get('/tds-quarter', protect, adminOnly, async (req, res, next) => {
  try {
    const fy = fyParam(req.query.fy);
    const q = String(req.query.quarter || '').toUpperCase();
    if (!QUARTERS[q]) return bad(res, 'Quarter must be Q1, Q2, Q3 or Q4.');
    const startYear = Number(fy.slice(0, 4));
    const months = QUARTERS[q].map(m => `${q === 'Q4' ? startYear + 1 : startYear}-${m}`);
    const runs = await PayrollRun.find({ month: { $in: months }, status: 'Locked' }).select('_id month').lean();
    const entries = await PayrollEntry.find({ runId: { $in: runs.map(r => r._id) } }).sort({ month: 1, employeeId: 1 }).lean();
    const missing = months.filter(m => !runs.some(r => r.month === m));
    const rows = entries.map(e => [e.employeeId, e.employeeName, e.statutory?.pan || 'PANNOTAVBL', e.month, e.gross, line(e.deductions, 'TDS'), e.month]);
    if (missing.length) rows.push(['', `Not included (payroll not locked): ${missing.join(', ')}`, '', '', '', '', '']);
    sendCsv(res, `tds-${fy}-${q}.csv`, ['Employee ID', 'Name', 'PAN', 'Month', 'Amount paid (gross)', 'TDS deducted', 'Date of payment (month)'], rows);
  } catch (e) { next(e); }
});

// ---------- Income tax: rules, declarations, annual statement ----------

router.get('/tax-rules', protect, adminOnly, async (req, res, next) => {
  try { await ensureTaxRules(); res.json(await TaxRule.find().sort({ regime: 1, effectiveFrom: -1 }).lean()); } catch (e) { next(e); }
});

const DECL_FIELDS = ['sec80C', 'sec80D', 'sec80CCD1B', 'hraExemption', 'homeLoanInterest', 'otherDeductions', 'previousEmployerIncome', 'previousEmployerTds'];
const fyParam = (q) => (/^\d{4}-\d{2}$/.test(String(q || '')) ? String(q) : financialYear(thisMonth()).label);

const saveDeclaration = async (req, res, employeeId) => {
  const b = req.body || {};
  const fy = fyParam(b.financialYear);
  const update = { updatedBy: actor(req), remarks: String(b.remarks || '').slice(0, 500) };
  for (const f of DECL_FIELDS) {
    if (b[f] === undefined) continue;
    const v = Number(b[f] === '' ? 0 : b[f]);
    if (!Number.isFinite(v) || v < 0) return bad(res, `${f} must be an amount of 0 or more.`);
    update[f] = Math.round(v);
  }
  const saved = await TaxDeclaration.findOneAndUpdate({ employeeId, financialYear: fy }, update, { upsert: true, new: true, runValidators: true });
  return res.json(saved);
};

router.get('/declarations/:employeeId', protect, adminOnly, async (req, res, next) => {
  try { res.json(await TaxDeclaration.findOne({ employeeId: req.params.employeeId, financialYear: fyParam(req.query.fy) }).lean()); } catch (e) { next(e); }
});
router.put('/declarations/:employeeId', protect, adminOnly, async (req, res, next) => {
  try {
    if (!(await Employee.exists({ id: req.params.employeeId }))) return bad(res, 'Employee not found', 404);
    await saveDeclaration(req, res, req.params.employeeId);
  } catch (e) { next(e); }
});
router.get('/my/declaration', protect, async (req, res, next) => {
  try { res.json(await TaxDeclaration.findOne({ employeeId: myId(req), financialYear: fyParam(req.query.fy) }).lean()); } catch (e) { next(e); }
});
router.put('/my/declaration', protect, async (req, res, next) => {
  try { await saveDeclaration(req, res, myId(req)); } catch (e) { next(e); }
});

// Annual statement for one employee and financial year: the data for Form 16 Part B (salary, deductions,
// tax, TDS by month). Built only from locked months. Form 16 Part A comes from the TRACES portal.
const taxStatement = async (employeeId, fy) => {
  const startYear = Number(fy.slice(0, 4));
  const locked = await PayrollRun.find({ status: 'Locked', month: { $gte: `${startYear}-04`, $lte: `${startYear + 1}-03` } }).select('_id month').lean();
  const entries = await PayrollEntry.find({ employeeId, runId: { $in: locked.map(r => r._id) } }).sort({ month: 1 }).lean();
  const profile = await PayrollProfile.findOne({ employeeId }).lean();
  const employee = await Employee.findOne({ id: employeeId }).select('id name dept designation').lean();
  const declaration = (await TaxDeclaration.findOne({ employeeId, financialYear: fy }).lean()) || {};
  const regime = profile?.taxRegime === 'old' ? 'old' : 'new';
  const rule = taxRuleFor(await loadTaxRules(), regime, `${startYear}-04`);
  const sum = (code) => entries.reduce((t, e) => t + (e.deductions || []).filter(d => d.code === code).reduce((a, d) => a + d.amount, 0), 0);
  const gross = entries.reduce((t, e) => t + (e.gross || 0), 0) + (declaration.previousEmployerIncome || 0);
  const pt = sum('PT');
  const deductions = rule ? allowedDeductions(declaration, rule) : { total: 0, lines: [] };
  const ptDeduction = regime === 'old' ? Math.min(pt, 2500) : 0;
  const taxable = Math.max(0, gross - (rule?.standardDeduction || 0) - ptDeduction - deductions.total);
  const tax = rule ? annualTax(taxable, rule) : null;
  const tdsByMonth = entries.map(e => ({ month: e.month, gross: e.gross, tds: (e.deductions || []).filter(d => d.code === 'TDS').reduce((a, d) => a + d.amount, 0) }));
  const tdsDeducted = tdsByMonth.reduce((t, m) => t + m.tds, 0) + (declaration.previousEmployerTds || 0);
  return {
    financialYear: fy, employee, pan: profile?.pan || '', regime, monthsIncluded: entries.length,
    grossSalary: gross, previousEmployerIncome: declaration.previousEmployerIncome || 0,
    standardDeduction: rule?.standardDeduction || 0, professionalTax: pt, ptDeduction, deductions: deductions.lines, deductionsTotal: deductions.total,
    taxableIncome: taxable, tax, tdsByMonth, tdsDeducted, balance: tax ? tax.total - tdsDeducted : null,
    note: 'Built from locked payroll months only. Form 16 Part A (TDS deposited) comes from the TRACES portal.'
  };
};

router.get('/tax-statement/:employeeId', protect, adminOnly, async (req, res, next) => {
  try { res.json(await taxStatement(req.params.employeeId, fyParam(req.query.fy))); } catch (e) { next(e); }
});
router.get('/my/tax-statement', protect, async (req, res, next) => {
  try { res.json(await taxStatement(myId(req), fyParam(req.query.fy))); } catch (e) { next(e); }
});

// ---------- Employee self-service (own data only) ----------

const forEmployee = (entry) => ({
  ...entry,
  bank: entry.bank ? { bankName: entry.bank.bankName, accountNumber: mask(entry.bank.accountNumber), ifsc: entry.bank.ifsc } : undefined
});

router.get('/my/structure', protect, async (req, res, next) => {
  try {
    const structure = await currentStructure(myId(req), thisMonth());
    const profile = await PayrollProfile.findOne({ employeeId: myId(req) }).lean();
    res.json({
      structure,
      profile: profile ? { ...profile, accountNumber: mask(profile.accountNumber) } : null
    });
  } catch (e) { next(e); }
});

router.get('/my/payslips', protect, async (req, res, next) => {
  try {
    const locked = await PayrollRun.find({ status: 'Locked' }).select('_id').lean();
    const entries = await PayrollEntry.find({ employeeId: myId(req), runId: { $in: locked.map(r => r._id) } })
      .sort({ month: -1 }).lean();
    res.json(entries.map(forEmployee));
  } catch (e) { next(e); }
});

// One payslip: the employee it belongs to (once the month is locked) or HR.
router.get('/payslips/:entryId', protect, async (req, res, next) => {
  try {
    const entry = await PayrollEntry.findById(req.params.entryId).lean();
    if (!entry) return bad(res, 'Payslip not found', 404);
    if (req.user.role === 'hr') return res.json(entry);
    if (entry.employeeId !== myId(req)) return bad(res, 'Payslip not found', 404); // do not reveal other people's payslips
    const run = await PayrollRun.findById(entry.runId).select('status').lean();
    if (run?.status !== 'Locked') return bad(res, 'Payslip not released yet', 404);
    res.json(forEmployee(entry));
  } catch (e) { next(e); }
});

module.exports = router;
