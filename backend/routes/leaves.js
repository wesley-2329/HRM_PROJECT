const express = require('express');
const router = express.Router();
const Leave = require('../models/Leave');
const LeaveSettings = require('../models/LeaveSettings');
const Employee = require('../models/Employee');
const { protect, adminOnly } = require('../middleware/auth');

// Leave types and their default yearly allowance. HR changes the numbers in Leave Policy settings.
// shortcut: one policy for everyone; add per-grade quotas when grades differ.
const LEAVE_QUOTA = { Casual: 12, Sick: 12, Earned: 15 };
const DAY_MS = 24 * 60 * 60 * 1000;
const parseDay = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Date.parse(s + 'T00:00:00Z') : NaN);

const getSettings = async () => (await LeaveSettings.findOne({ key: 'default' }).lean()) || new LeaveSettings().toObject();
// Working days from start to end (inclusive): weekends and company holidays are not counted.
const leaveDays = (start, end, settings) => {
  const off = new Set((settings.holidays || []).map(h => h.date));
  let n = 0;
  for (let t = parseDay(start); t <= parseDay(end); t += DAY_MS) {
    const d = new Date(t);
    if (!settings.weekendDays.includes(d.getUTCDay()) && !off.has(d.toISOString().slice(0, 10))) n++;
  }
  return n;
};
const todayStr = () => new Date().toISOString().slice(0, 10);

// Days used (approved) and held (pending) per type, for leaves starting in the given year.
const getBalance = async (empId, year = new Date().getUTCFullYear(), settings) => {
  settings = settings || await getSettings();
  const [leaves, emp] = await Promise.all([
    Leave.find({ empId, status: { $in: ['Approved', 'Pending'] }, start: new RegExp(`^${year}-`) }),
    Employee.findOne({ id: empId }, 'openingLeaveUsed').lean()
  ]);
  const opening = emp?.openingLeaveUsed?.year === year ? emp.openingLeaveUsed : {};
  const balance = {};
  for (const type of Object.keys(LEAVE_QUOTA)) {
    const ofType = leaves.filter(l => l.type === type);
    const quota = settings.quotas?.[type] ?? LEAVE_QUOTA[type];
    const used = (opening[type] || 0) + ofType.filter(l => l.status === 'Approved').reduce((n, l) => n + leaveDays(l.start, l.end, settings), 0);
    const pending = ofType.filter(l => l.status === 'Pending').reduce((n, l) => n + leaveDays(l.start, l.end, settings), 0);
    balance[type] = { quota, used, pending, available: quota - used - pending };
  }
  return balance;
};

// @route   GET /api/leaves/balance  (own; HR may pass ?empId=)
router.get('/balance', protect, async (req, res, next) => {
  try {
    const empId = req.user.role === 'hr' && req.query.empId ? req.query.empId : req.user.id;
    const year = Number(req.query.year) || new Date().getUTCFullYear();
    res.json({ empId, year, balance: await getBalance(empId, year) });
  } catch (error) { next(error); }
});

// @route   GET /api/leaves/settings   (everyone: the holiday list and quotas are company information)
router.get('/settings', protect, async (req, res, next) => {
  try { res.json(await getSettings()); } catch (error) { next(error); }
});

// @route   PUT /api/leaves/settings   (HR) — quotas, weekend days and the holiday list
router.put('/settings', protect, adminOnly, async (req, res, next) => {
  try {
    const { quotas = {}, weekendDays = [], holidays = [] } = req.body || {};
    const clean = { quotas: {}, weekendDays: [], holidays: [], updatedBy: req.user.id };
    for (const type of Object.keys(LEAVE_QUOTA)) {
      const n = Number(quotas[type]);
      if (!Number.isInteger(n) || n < 0 || n > 365) return res.status(400).json({ message: `${type} leave quota must be a whole number from 0 to 365.` });
      clean.quotas[type] = n;
    }
    if (!Array.isArray(weekendDays) || weekendDays.some(d => !Number.isInteger(d) || d < 0 || d > 6)) return res.status(400).json({ message: 'Weekend days must be numbers 0 (Sunday) to 6 (Saturday).' });
    clean.weekendDays = [...new Set(weekendDays)];
    if (clean.weekendDays.length > 5) return res.status(400).json({ message: 'At least two working days per week are needed.' });
    if (!Array.isArray(holidays)) return res.status(400).json({ message: 'Holidays must be a list.' });
    const seen = new Set();
    for (const h of holidays) {
      const date = String(h?.date || ''); const name = String(h?.name || '').trim();
      if (isNaN(parseDay(date)) || !name || name.length > 80) return res.status(400).json({ message: 'Each holiday needs a valid date and a name (up to 80 characters).' });
      if (seen.has(date)) return res.status(400).json({ message: `${date} is listed twice.` });
      seen.add(date); clean.holidays.push({ date, name });
    }
    clean.holidays.sort((a, b) => a.date.localeCompare(b.date));
    res.json(await LeaveSettings.findOneAndUpdate({ key: 'default' }, { $set: clean }, { upsert: true, new: true, runValidators: true }).lean());
  } catch (error) { next(error); }
});

// @route   GET /api/leaves
// @desc    Get all leaves (HR sees all, Employee sees own)
// @access  Private
router.get('/', protect, async (req, res, next) => {
  try {
    let leaves;
    if (req.user.role === 'hr') {
      leaves = await Leave.find({}).sort({ createdAt: -1 });
    } else {
      leaves = await Leave.find({ empId: req.user.id }).sort({ createdAt: -1 });
    }
    res.json(leaves);
  } catch (error) { next(error); }
});

// @route   POST /api/leaves
// @desc    Apply for leave
// @access  Private
router.post('/', protect, async (req, res, next) => {
  const { type, start, end, reason } = req.body;

  if (!LEAVE_QUOTA[type]) return res.status(400).json({ message: 'Choose a valid leave type.' });
  if (isNaN(parseDay(start)) || isNaN(parseDay(end))) return res.status(400).json({ message: 'Start and end dates are required.' });
  if (end < start) return res.status(400).json({ message: 'End date cannot be before start date.' });
  if (start.slice(0, 4) !== end.slice(0, 4)) return res.status(400).json({ message: 'A leave cannot span two calendar years. Please split it.' });
  if (!String(reason || '').trim()) return res.status(400).json({ message: 'Please give a reason.' });

  try {
    const overlap = await Leave.findOne({ empId: req.user.id, status: { $in: ['Approved', 'Pending'] }, start: { $lte: end }, end: { $gte: start } });
    if (overlap) {
      return res.status(400).json({ message: `These dates overlap your ${overlap.status.toLowerCase()} leave from ${overlap.start} to ${overlap.end}.` });
    }
    const settings = await getSettings();
    const days = leaveDays(start, end, settings);
    if (days === 0) return res.status(400).json({ message: 'These dates are all weekends or holidays, so no leave is needed.' });
    const bal = (await getBalance(req.user.id, Number(start.slice(0, 4)), settings))[type];
    if (days > bal.available) {
      return res.status(400).json({ message: `Not enough ${type} leave: ${days} day(s) requested, ${Math.max(0, bal.available)} available.` });
    }

    const leave = await Leave.create({
      empId: req.user.id,
      empName: req.user.name,
      type,
      start,
      end,
      reason,
      status: 'Pending'
    });

    // Create notification & route via Approval Matrix if configured
    const ApprovalMatrix = require('../models/ApprovalMatrix');
    const ApprovalAssignment = require('../models/ApprovalAssignment');
    const Employee = require('../models/Employee');
    const Department = require('../models/Department');

    // Helper to resolve approver users
    const resolveApprovers = async (requester, roleName) => {
      const approvers = [];
      const cleanRole = roleName.toLowerCase().replace(/[^a-z0-9]/g, '');

      if (cleanRole === 'reportingmanager' || cleanRole === 'manager') {
        if (requester.functionalManagerId) approvers.push(requester.functionalManagerId);
        else if (requester.teamLeadId) approvers.push(requester.teamLeadId);
      } else if (cleanRole === 'departmenthead' || cleanRole === 'head') {
        const deptObj = await Department.findOne({ name: requester.dept });
        if (deptObj && deptObj.managerId) {
          approvers.push(deptObj.managerId);
        } else if (deptObj && deptObj.departmentHead) {
          approvers.push(deptObj.departmentHead);
        } else {
          if (requester.functionalManagerId) approvers.push(requester.functionalManagerId);
        }
      } else if (cleanRole === 'hrofficer' || cleanRole === 'hrmanager' || cleanRole === 'hr') {
        if (requester.hrManagerId) {
          approvers.push(requester.hrManagerId);
        } else {
          const hrs = await Employee.find({ role: 'hr' });
          hrs.forEach(h => approvers.push(h.id));
        }
      } else if (cleanRole === 'skipmanager') {
        if (requester.skipManagerId) approvers.push(requester.skipManagerId);
      } else {
        const matches = await Employee.find({
          $or: [
            { role: new RegExp('^' + roleName + '$', 'i') },
            { designation: new RegExp('^' + roleName + '$', 'i') }
          ],
          status: 'Approved'
        });
        matches.forEach(m => approvers.push(m.id));
      }

      if (approvers.length === 0) {
        const hrs = await Employee.find({ role: 'hr' });
        hrs.forEach(h => approvers.push(h.id));
      }

      return [...new Set(approvers)].filter(id => id && id.trim() !== '');
    };

    // Check for active Approval Matrix for "Leave Claim"
    const activeMatrix = await ApprovalMatrix.findOne({
      processName: 'Leave Claim',
      status: 'Active',
      $or: [
        { department: req.user.dept },
        { department: 'All' }
      ]
    }).sort({ department: 1 }); // Prefer specific dept match over 'All'

    if (activeMatrix && activeMatrix.levels.length > 0) {
      const requester = await Employee.findOne({ id: req.user.id });
      const resolvedLevels = [];

      for (let lvl of activeMatrix.levels) {
        const approverIds = await resolveApprovers(requester, lvl.approverRole);
        const due = new Date();
        due.setDate(due.getDate() + (lvl.slaDays || 3));

        resolvedLevels.push({
          levelNumber: lvl.levelNumber,
          approverRole: lvl.approverRole,
          approvalType: lvl.approvalType || 'Single',
          assignedApprovers: approverIds,
          status: 'Pending',
          slaDays: lvl.slaDays || 3,
          dueDate: lvl.levelNumber === 1 ? due : null
        });
      }

      // Create workflow assignment
      await ApprovalAssignment.create({
        transactionId: leave._id,
        transactionSource: 'Leave',
        processName: 'Leave Claim',
        requesterId: req.user.id,
        requesterName: req.user.name,
        requesterDept: req.user.dept,
        requesterRole: req.user.role,
        levels: resolvedLevels,
        currentLevel: 1,
        status: 'Pending',
        matrixVersion: activeMatrix.version,
        matrixId: activeMatrix._id
      });

      // Send notifications to Level 1 approvers
      const level1 = resolvedLevels[0];
      const Notification = require('../models/Notification');
      for (let appId of level1.assignedApprovers) {
        const notif = await Notification.create({
          type: 'leave',
          title: 'Approval Required: Level 1',
          desc: `Leave request applied by ${req.user.name} requires your authorization.`,
          empId: appId
        });
        req.io.to(appId).emit('notification', notif);
      }
    } else {
      // Fallback: Create notification for HR
      const Notification = require('../models/Notification');
      const notif = await Notification.create({
        type: 'leave',
        title: 'New Leave Request',
        desc: `${req.user.name} applied for ${type} leave from ${start} to ${end}.`,
        empId: 'hr'
      });

      // Emit socket notification to HR room
      req.io.to('hr').emit('notification', notif);
    }

    res.status(201).json(leave);
  } catch (error) { next(error); }
});

// @route   PUT /api/leaves/:id
// @desc    Approve or Reject leave request
// @access  Private/HR only
router.put('/:id', protect, adminOnly, async (req, res, next) => {
  const { status } = req.body;

  if (!['Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status value' });
  }

  try {
    // Bug 079: one atomic step, so two clicks or two HR users can never both decide the same leave
    const leave = await Leave.findOneAndUpdate({ _id: req.params.id, status: 'Pending' }, { $set: { status } }, { new: true });
    if (!leave) {
      const existing = await Leave.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Leave request not found' });
      return res.status(409).json({ message: `This leave is already ${existing.status.toLowerCase()}.` });
    }

    // Create notification for employee
    const Notification = require('../models/Notification');
    const notif = await Notification.create({
      type: 'leave',
      title: `Leave request ${status}`,
      desc: `Your leave request for ${leave.type} has been ${status.toLowerCase()}.`,
      empId: leave.empId
    });

    // Emit socket notification to employee room
    req.io.to(leave.empId).emit('notification', notif);

    res.json(leave);
  } catch (error) { next(error); }
});

// @route   PUT /api/leaves/:id/revoke
// @desc    HR revokes an approved leave that has not started yet
// @access  Private/HR only
router.put('/:id/revoke', protect, adminOnly, async (req, res, next) => {
  try {
    const leave = await Leave.findById(req.params.id);
    if (!leave) return res.status(404).json({ message: 'Leave request not found' });
    if (leave.status !== 'Approved') return res.status(400).json({ message: 'Only approved leave can be revoked.' });
    if (leave.start <= todayStr()) return res.status(400).json({ message: 'Leave that has already started cannot be revoked.' });

    leave.status = 'Revoked';
    await leave.save();

    const Notification = require('../models/Notification');
    const notif = await Notification.create({
      type: 'leave',
      title: 'Leave revoked',
      desc: `Your approved ${leave.type} leave from ${leave.start} to ${leave.end} was revoked by HR.${req.body?.reason ? ' Reason: ' + req.body.reason : ''}`,
      empId: leave.empId
    });
    req.io.to(leave.empId).emit('notification', notif);

    res.json(leave);
  } catch (error) { next(error); }
});

// @route   DELETE /api/leaves/:id
// @desc    Cancel/delete a pending leave request
// @access  Private
router.delete('/:id', protect, async (req, res, next) => {
  try {
    const leave = await Leave.findById(req.params.id);
    if (!leave) {
      return res.status(404).json({ message: 'Leave request not found' });
    }

    // Check if owner
    if (leave.empId !== req.user.id) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    if (leave.status !== 'Pending') {
      return res.status(400).json({ message: 'Can only delete pending leave applications' });
    }

    await Leave.deleteOne({ _id: req.params.id });
    res.json({ message: 'Leave application cancelled successfully' });
  } catch (error) { next(error); }
});

module.exports = router;
