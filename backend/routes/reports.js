const express = require('express');
const router = express.Router();
const Employee = require('../models/Employee');
const Leave = require('../models/Leave');
const Timesheet = require('../models/Timesheet');
const { protect, adminOnly } = require('../middleware/auth');

// CSV export for HR. CSV opens directly in Excel and needs no extra library.
// A cell that starts with = + - @ (other than a plain number or phone number) is prefixed with ' so Excel never runs it as a formula.
const cell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-][\d\s().-]*$/.test(s)) s = "'" + s; // plain numbers / phone numbers are safe
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (header, rows) => '﻿' + [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'; // BOM: Excel reads UTF-8 names
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const ist = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }) : '');

const REPORTS = {
  // Attendance records between from..to (inclusive)
  attendance: { range: true, build: async ({ from, to }) => {
    const [rows, emps] = await Promise.all([
      Timesheet.find({ date: { $gte: from, $lte: to } }).sort({ date: 1, empId: 1 }).lean(),
      Employee.find({}, 'id name dept').lean()
    ]);
    const byId = Object.fromEntries(emps.map(e => [e.id, e]));
    return [['Date', 'Employee ID', 'Name', 'Department', 'Clock In (IST)', 'Clock Out (IST)', 'Hours', 'Status'],
      rows.map(t => [t.date, t.empId, byId[t.empId]?.name, byId[t.empId]?.dept, ist(t.clockIn), ist(t.clockOut), t.hours ?? '', t.status])];
  } },
  // Leaves that overlap from..to
  leave: { range: true, build: async ({ from, to }) => {
    const rows = await Leave.find({ start: { $lte: to }, end: { $gte: from } }).sort({ start: 1 }).lean();
    return [['Employee ID', 'Name', 'Leave Type', 'From', 'To', 'Status', 'Reason', 'Applied On'],
      rows.map(l => [l.empId, l.empName, l.type, l.start, l.end, l.status, l.reason, l.createdAt ? new Date(l.createdAt).toISOString().slice(0, 10) : ''])];
  } },
  headcount: { build: async () => {
    const emps = await Employee.find({}, 'dept status').lean();
    const by = {};
    for (const e of emps) {
      const d = by[e.dept || 'Unassigned'] ||= { total: 0, Approved: 0, Pending: 0, Rejected: 0 };
      d.total++; d[e.status || 'Pending'] = (d[e.status || 'Pending'] || 0) + 1;
    }
    const depts = Object.keys(by).sort();
    return [['Department', 'Total', 'Active (Approved)', 'Pending', 'Rejected'],
      [...depts.map(d => [d, by[d].total, by[d].Approved, by[d].Pending, by[d].Rejected]), ['All departments', emps.length, ...['Approved', 'Pending', 'Rejected'].map(s => depts.reduce((n, d) => n + by[d][s], 0))]]];
  } },
  employees: { build: async () => {
    const emps = await Employee.find({}, 'id name email phone dept role designation grade joined status functionalManagerId').sort({ id: 1 }).lean();
    return [['Employee ID', 'Name', 'Email', 'Phone', 'Department', 'Designation', 'Grade', 'Joined', 'Status', 'Reporting Manager ID'],
      emps.map(e => [e.id, e.name, e.email, e.phone, e.dept, e.designation || e.role, e.grade, e.joined, e.status, e.functionalManagerId])];
  } }
};

// GET /api/reports/export/:report?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/export/:report', protect, adminOnly, async (req, res, next) => {
  try {
    const rep = REPORTS[req.params.report];
    if (!rep) return res.status(404).json({ message: 'Unknown report.' });
    const { from, to } = req.query;
    if (rep.range) {
      if (!isDay(from) || !isDay(to)) return res.status(400).json({ message: 'Choose a From and To date.' });
      if (from > to) return res.status(400).json({ message: 'From date must be on or before To date.' });
    }
    const [header, rows] = await rep.build({ from, to });
    const name = `${req.params.report}${rep.range ? `_${from}_to_${to}` : ''}_${new Date().toISOString().slice(0, 10)}.csv`;
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.set('Cache-Control', 'private, no-store');
    res.send(toCsv(header, rows));
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.toCsv = toCsv;
