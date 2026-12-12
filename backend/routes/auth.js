const express = require('express');
const { rejectInvalid, normalise } = require('../utils/validators');
const LoginAttempt = require('../models/LoginAttempt');
const router = express.Router();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Employee = require('../models/Employee');
const Task = require('../models/Task');
const Meeting = require('../models/Meeting');
const Training = require('../models/Training');
const Timesheet = require('../models/Timesheet');
const Notification = require('../models/Notification');
const ChatMessage = require('../models/ChatMessage');
const { protect } = require('../middleware/auth');

// Generate JWT token
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: '30d'
  });
};


// Brute-force protection: 5 failed sign-ins for one email within 15 minutes lock it for 15 minutes.
const MAX_FAILURES = 5, WINDOW_MS = 15 * 60 * 1000, LOCK_MS = 15 * 60 * 1000;
const recordFailure = async (key) => {
  try {
    const now = new Date();
    const a = await LoginAttempt.findOne({ key });
    if (!a || now - a.windowStart > WINDOW_MS) {
      await LoginAttempt.updateOne({ key }, { failures: 1, windowStart: now, lockedUntil: null }, { upsert: true });
      return;
    }
    a.failures += 1;
    if (a.failures >= MAX_FAILURES) a.lockedUntil = new Date(now.getTime() + LOCK_MS);
    await a.save();
  } catch (e) { /* never block sign-in on the counter itself */ }
};

router.post('/login', async (req, res, next) => {
  const { email, password, role } = req.body || {};
  const lowerEmail = email ? email.toLowerCase().trim() : '';
  const trimmedPassword = password ? String(password).trim() : '';

  if (!lowerEmail || !password) {
    return res.status(400).json({ message: 'Please provide email and password.' });
  }

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ message: 'Authentication service temporarily unavailable, please retry' });
  }
  const attempt = await LoginAttempt.findOne({ key: lowerEmail }).lean().catch(() => null);
  if (attempt?.lockedUntil && new Date(attempt.lockedUntil) > new Date()) {
    const mins = Math.ceil((new Date(attempt.lockedUntil) - Date.now()) / 60000);
    return res.status(429).json({ message: `Too many failed sign-ins. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
  }


  let employee = null;
  if (role) {
    employee = await Employee.findOne({ email: lowerEmail, role });
  }
  if (!employee) {
    employee = await Employee.findOne({ email: lowerEmail });
  }

  // Preview demo: if a demo login is missing (e.g. a reset broke off half way), rebuild the demo data
  // and look again, so the documented logins always recover. ensureDemoSeeded refuses non-demo databases.
  const demoEnv = process.env.VERCEL_ENV === 'preview' || process.env.DEMO_AUTO_SEED === 'true';
  if (!employee && demoEnv && ['hr@company.com', 'employee@company.com'].includes(lowerEmail)) {
    const status = await require('../scripts/seed_demo').ensureDemoSeeded().catch((e) => 'failed: ' + e.message);
    console.log('[Demo] login-triggered seed: ' + status);
    employee = await Employee.findOne({ email: lowerEmail });
  }

  if (!employee) {
    await recordFailure(lowerEmail);
    return res.status(401).json({ message: 'Account not found. Please Sign Up first.' });
  }

  // Validate password (plain-text match kept for legacy records seeded without hashing)
  const isBcryptMatch = await employee.matchPassword(trimmedPassword).catch(() => false);
  // Plain match only for legacy unhashed records, so the stored hash itself never works as a password.
  const isLegacyPlain = !/^\$2[aby]\$/.test(employee.password || '');
  const isPassCorrect = isBcryptMatch || (isLegacyPlain && trimmedPassword === employee.password);

  if (!isPassCorrect) {
    await recordFailure(lowerEmail);
    return res.status(401).json({ message: 'Invalid password. Please check your credentials.' });
  }
  if (attempt) await LoginAttempt.deleteOne({ key: lowerEmail }).catch(() => {});

  // Self-registered accounts wait for HR approval (REGISTRATION_MODE=approval, the default)
  if (employee.selfRegistered && employee.status === 'Pending') {
    return res.status(403).json({ message: 'Your account is waiting for HR approval. You can sign in once HR approves it.' });
  }
  if (employee.selfRegistered && employee.status === 'Rejected') {
    return res.status(403).json({ message: 'Your registration was not approved. Please contact HR.' });
  }

  return res.json({
    _id: employee._id,
    id: employee.id,
    name: employee.name,
    email: employee.email,
    role: employee.role,
    dept: employee.dept,
    avatar: employee.avatar,
    token: generateToken(employee._id)
  });
});

// @route   POST /api/auth/register
// @desc    Register a new employee (Pending status)
// @access  Public
router.post('/register', async (req, res, next) => {
  const registrationOpen = String(process.env.REGISTRATION_MODE || 'approval').toLowerCase() === 'open';
  const { name, dept, role, aadhaar, phone, joined } = req.body;
  const email = String(req.body.email || '').toLowerCase().trim();
  const password = String(req.body.password || '').trim(); // login trims too

  if (!email || password.length < 6) {
    return res.status(400).json({ message: 'A valid email and a password of at least 6 characters are required.' });
  }
  // Bugs 086, 087: the registration form must not accept a 15-digit Aadhaar or an 11+ digit phone
  if (rejectInvalid(res, {
    name: ['text', name, { required: true, label: 'Full name' }],
    email: ['email', email, { required: true }],
    phone: ['phone', phone, { required: true, label: 'Phone number' }],
    aadhaar: ['aadhaar', aadhaar, { required: true, label: 'Aadhaar' }],
    role: ['text', role, { label: 'Role' }]
  })) return;

  try {
    const userExists = await Employee.findOne({ email });

    if (userExists) {
      return res.status(400).json({ message: 'Email address already registered' });
    }

    const employeeCount = await Employee.countDocuments();
    let newEmpId;
    let isUnique = false;
    let suffix = employeeCount + 1;
    while (!isUnique) {
      const candidateId = `EMP-${1000 + suffix}`;
      const existing = await Employee.findOne({ id: candidateId });
      if (!existing) {
        newEmpId = candidateId;
        isUnique = true;
      } else {
        suffix++;
      }
    }

    const employee = await Employee.create({
      id: newEmpId,
      name,
      email,
      password,
      dept,
      role: 'employee', // never trust a self-chosen role; the form's "Role" field is a job title
      designation: role,
      aadhaar: normalise.aadhaar(aadhaar),
      phone: normalise.phone(phone),
      joined: joined || new Date().toISOString().split('T')[0],
      // Anyone on the internet can reach this form, so by default HR must approve the account first.
      // Set REGISTRATION_MODE=open to approve self-registrations immediately (demo sites).
      status: registrationOpen ? 'Approved' : 'Pending',
      selfRegistered: true,
      parentStatus: req.body.parentStatus || 'No'
    });

    res.status(201).json({
      message: registrationOpen
        ? 'Registration successful! You can now log in.'
        : 'Registration received. HR will review it; you can log in once it is approved.',
      id: employee.id,
      status: employee.status
    });
  } catch (error) { next(error); }
});

// @route   GET /api/auth/me
// @desc    Get user profile
// @access  Private
router.get('/me', protect, async (req, res, next) => {
  try {
    let employee = null;
    if (mongoose.connection.readyState === 1 && req.user?._id) {
      try {
        employee = await Employee.findById(req.user._id).select('-password');
      } catch (e) {}
    }
    if (!employee && mongoose.connection.readyState === 1 && req.user?.id) {
      try {
        employee = await Employee.findOne({ id: req.user.id }).select('-password');
      } catch (e) {}
    }
    if (employee) {
      return res.json(employee);
    }
    if (req.user) {
      return res.json(req.user);
    }
    res.status(404).json({ message: 'User not found' });
  } catch (error) {
    if (req.user) {
      return res.json(req.user);
    }
    res.status(500).json({ message: error.message });
  }
});

// @route   POST /api/auth/change-password
// @desc    Change password
// @access  Private
router.post('/change-password', protect, async (req, res, next) => {
  const currentPassword = String(req.body.currentPassword || '').trim();
  const newPassword = String(req.body.newPassword || '').trim(); // login trims too

  if (!currentPassword || newPassword.length < 6) {
    return res.status(400).json({ message: 'Current password and a new password of at least 6 characters are required' });
  }

  try {
    let employee = null;
    if (req.user?._id && mongoose.Types.ObjectId.isValid(req.user._id)) {
      employee = await Employee.findById(req.user._id);
    }
    if (!employee && req.user?.id) {
      employee = await Employee.findOne({ id: req.user.id });
    }
    if (!employee && req.user?.email) {
      employee = await Employee.findOne({ email: req.user.email.toLowerCase().trim() });
    }

    if (!employee) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isMatch = await employee.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    employee.password = newPassword;
    await employee.save();

    res.json({ message: 'Password updated successfully' });
  } catch (error) { next(error); }
});

module.exports = router;
