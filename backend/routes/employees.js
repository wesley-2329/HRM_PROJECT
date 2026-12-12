const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const { protect, adminOnly } = require('../middleware/auth');
const { uploadToCloudinary } = require('../utils/cloudinary');
const { saveUpload, uploadFileFilter, UPLOAD_MAX_BYTES } = require('../utils/gridStore');
const { rejectInvalid } = require('../utils/validators');

// (Removed: an empty employee collection used to be filled with sample people from config/mock_data.js.
// A new company's database must start empty; demo data comes only from the explicit seed scripts.)

// @route   GET /api/employees
// @desc    Get all employees
// @access  Private/HR only
router.get('/', protect, adminOnly, async (req, res, next) => {
  try {
    const employees = await Employee.find({}).select('-password');
    res.json(employees);
  } catch (error) { next(error); }
});

// @route   PUT /api/employees/:id/registration
// @desc    HR approves or rejects a self-registered account
// @access  HR only
router.put('/:id/registration', protect, adminOnly, async (req, res, next) => {
  try {
    const decision = String(req.body?.decision || '');
    if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ message: 'Decision must be approve or reject.' });
    const employee = await Employee.findOneAndUpdate(
      { id: req.params.id, selfRegistered: true, status: 'Pending' },
      { status: decision === 'approve' ? 'Approved' : 'Rejected' },
      { new: true }
    ).select('-password');
    if (!employee) return res.status(409).json({ message: 'No pending registration for this employee (it may already be decided).' });
    res.json(employee);
  } catch (error) { next(error); }
});

// @route   GET /api/employees/public
// @desc    Get basic info of all active employees for public org directory / org chart
// @access  Private
router.get('/public', protect, async (req, res, next) => {
  try {
    const list = await Employee.find({ status: 'Approved' }).select('id name role dept teamLeadId isTeamLead avatar gender designation functionalManagerId branch businessUnit grade');
    res.json(list);
  } catch (error) { next(error); }
});

// @route   GET /api/employees/:id
// @desc    Get employee details
// @access  Private
router.get('/:id', protect, async (req, res, next) => {
  try {
    const employee = await Employee.findOne({ id: req.params.id }).select('-password');
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    // Permit if HR or self
    if (req.user.role !== 'hr' && req.user.id !== req.params.id) {
      return res.status(403).json({ message: 'Not authorized to view this profile' });
    }

    res.json(employee);
  } catch (error) { next(error); }
});

// @route   POST /api/employees
// @desc    Add employee manually
// @access  Private/HR only
// Bug 081: designation (stored in `role`) is a job title and must contain letters
const hasLetters = (v) => /[A-Za-z]/.test(String(v || ''));
const DESIGNATION_MSG = 'Designation must contain letters and cannot be numbers only';

const nextEmpId = async () => {
  let suffix = (await Employee.countDocuments()) + 1;
  while (await Employee.exists({ id: `EMP-${1000 + suffix}` })) suffix++;
  return `EMP-${1000 + suffix}`;
};
// One-time random password, shown to HR once; never a shared default.
const newTempPassword = () => require('crypto').randomBytes(9).toString('base64url');

// Bulk import. Row fields (all text, as read from the CSV template):
// name, email, phone, aadhaar, department, designation, joined (YYYY-MM-DD), gender,
// casual_used, sick_used, earned_used (leave days already taken this year before go-live; optional)
const IMPORT_MAX_ROWS = 500;
const checkImportRow = (r) => {
  const errors = [];
  const v = (k) => String(r[k] ?? '').trim();
  if (!v('name')) errors.push('name is required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))) errors.push('email is not valid');
  if (v('phone').replace(/\D/g, '').length !== 10) errors.push('phone must be 10 digits');
  if (v('aadhaar').replace(/\D/g, '').length !== 12) errors.push('aadhaar must be 12 digits');
  if (!v('department')) errors.push('department is required');
  if (!hasLetters(v('designation'))) errors.push('designation must contain letters');
  else if (v('designation').toLowerCase() === 'hr') errors.push('designation "hr" would give HR admin access; use a job title (grant HR access later from the employee screen)');
  const joined = v('joined');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joined) || isNaN(Date.parse(joined + 'T00:00:00Z'))) errors.push('joined must be a date like 2024-06-01');
  const gender = v('gender') || 'Male';
  if (!['Male', 'Female', 'Other'].includes(gender)) errors.push('gender must be Male, Female or Other');
  const opening = {};
  for (const t of ['casual', 'sick', 'earned']) {
    const raw = v(`${t}_used`);
    const n = raw === '' ? 0 : Number(raw);
    if (!(n >= 0 && n <= 365)) errors.push(`${t}_used must be a number of days from 0 to 365`);
    opening[t[0].toUpperCase() + t.slice(1)] = n;
  }
  return { errors, data: {
    name: v('name'), email: v('email').toLowerCase(), phone: v('phone').replace(/\D/g, ''), aadhaar: v('aadhaar').replace(/\D/g, ''),
    dept: v('department'), role: v('designation'), designation: v('designation'), joined, gender,
    openingLeaveUsed: { year: new Date().getUTCFullYear(), ...opening }
  } };
};

// @route   POST /api/employees/import  { rows: [...], dryRun: true|false }   (HR only)
// dryRun answers what would happen to each row; dryRun:false saves the valid, new rows.
router.post('/import', protect, adminOnly, async (req, res, next) => {
  try {
    const { rows, dryRun = true } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ message: 'The file has no employee rows.' });
    if (rows.length > IMPORT_MAX_ROWS) return res.status(400).json({ message: `Import at most ${IMPORT_MAX_ROWS} rows at a time.` });
    const checked = rows.map((r, i) => ({ row: i + 2, ...checkImportRow(r) })); // row 1 is the header
    const emails = checked.map(c => c.data.email).filter(Boolean);
    const existing = new Set((await Employee.find({ email: { $in: emails }, status: { $ne: 'Deleted' } }, 'email').lean()).map(e => e.email));
    const seen = new Set();
    const results = checked.map(c => {
      if (c.errors.length) return { row: c.row, email: c.data.email, status: 'error', message: c.errors.join('; ') };
      if (existing.has(c.data.email)) return { row: c.row, email: c.data.email, status: 'duplicate', message: 'An employee with this email already exists; skipped.' };
      if (seen.has(c.data.email)) return { row: c.row, email: c.data.email, status: 'duplicate', message: 'This email appears earlier in the file; skipped.' };
      seen.add(c.data.email);
      return { row: c.row, email: c.data.email, name: c.data.name, status: 'ok', message: dryRun ? 'Ready to import' : 'Imported', data: c.data };
    });
    const created = [];
    if (!dryRun) {
      for (const r of results.filter(x => x.status === 'ok')) {
        try {
          const id = await nextEmpId();
          const tempPassword = newTempPassword();
          await Employee.create({ ...r.data, id, password: tempPassword, status: 'Approved' });
          created.push({ id, name: r.data.name, email: r.data.email, tempPassword });
          r.employeeId = id;
        } catch (e) {
          r.status = 'error'; r.message = e.code === 11000 ? 'Already exists; skipped.' : 'Could not be saved.';
        }
      }
    }
    const count = (s) => results.filter(r => r.status === s).length;
    res.status(dryRun ? 200 : 201).json({
      dryRun, summary: { total: rows.length, ok: count('ok'), duplicates: count('duplicate'), errors: count('error') },
      results: results.map(({ data, ...r }) => r), created
    });
  } catch (error) { next(error); }
});

router.post('/', protect, adminOnly, async (req, res, next) => {
  const { name, email, dept, role, aadhaar, phone, joined, gender, address, emergency, parentStatus } = req.body;
  if (role !== undefined && !hasLetters(role)) return res.status(400).json({ message: DESIGNATION_MSG });

  try {
    const cleanPhone = (phone || '').replace(/\D/g, '');
    const cleanAadhaar = (aadhaar || '').replace(/\D/g, '');

    if (cleanPhone && cleanPhone.length !== 10) {
      return res.status(400).json({ message: 'Phone number must be exactly 10 numeric digits' });
    }
    if (cleanAadhaar && cleanAadhaar.length !== 12) {
      return res.status(400).json({ message: 'Aadhaar number must be exactly 12 numeric digits' });
    }

    const userExists = await Employee.findOne({ 
      email: email.trim().toLowerCase(),
      status: { $ne: 'Deleted' }
    });
    if (userExists) {
      return res.status(400).json({ message: 'Active employee with this email address already exists' });
    }

    const newEmpId = await nextEmpId();
    const tempPassword = newTempPassword();
    const employee = await Employee.create({
      id: newEmpId,
      name,
      email: email.trim().toLowerCase(),
      password: tempPassword,
      dept,
      role,
      joined,
      aadhaar,
      phone,
      gender: gender || 'Male',
      parentStatus: parentStatus || 'No',
      address: address || {},
      emergency: emergency || {},
      status: 'Approved'
    });

    const { password, ...safe } = employee.toObject();
    res.status(201).json({ ...safe, tempPassword });
  } catch (error) { next(error); }
});

// @route   PUT /api/employees/:id
// @desc    Update employee details
// @access  Private
router.put('/:id', protect, async (req, res, next) => {
  try {
    const mongoose = require('mongoose');
    let employee = await Employee.findOne({ id: req.params.id });
    if (!employee && mongoose.Types.ObjectId.isValid(req.params.id)) {
      employee = await Employee.findById(req.params.id);
    }
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    // Check if HR or self
    const isHr = req.user.role === 'hr';
    const isSelf = req.user.id === req.params.id || req.user._id?.toString() === employee._id?.toString();

    if (!isHr && !isSelf) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const setPayload = {};

    if (rejectInvalid(res, {
      phone: ['phone', req.body.phone],
      aadhaar: ['aadhaar', req.body.aadhaar],
      email: ['email', req.body.email]
    })) return;

    if (isHr) {
      if (req.body.role !== undefined && !hasLetters(req.body.role)) return res.status(400).json({ message: DESIGNATION_MSG });
      if (req.body.name !== undefined) setPayload.name = req.body.name;
      if (req.body.email !== undefined) setPayload.email = req.body.email;
      if (req.body.dept !== undefined) setPayload.dept = req.body.dept;
      if (req.body.role !== undefined) setPayload.role = req.body.role;
      if (req.body.aadhaar !== undefined) setPayload.aadhaar = req.body.aadhaar;
      if (req.body.joined !== undefined) setPayload.joined = req.body.joined;
      if (req.body.phone !== undefined) setPayload.phone = req.body.phone;
      if (req.body.isTeamLead !== undefined) setPayload.isTeamLead = req.body.isTeamLead;
      if (req.body.teamLeadId !== undefined) setPayload.teamLeadId = req.body.teamLeadId;
    }

    if (req.body.address) {
      if (req.body.address.door !== undefined) setPayload['address.door'] = req.body.address.door;
      if (req.body.address.street !== undefined) setPayload['address.street'] = req.body.address.street;
      if (req.body.address.city !== undefined) setPayload['address.city'] = req.body.address.city;
      if (req.body.address.state !== undefined) setPayload['address.state'] = req.body.address.state;
      if (req.body.address.pin !== undefined) setPayload['address.pin'] = req.body.address.pin;
    }

    if (req.body.emergency) {
      if (req.body.emergency.name !== undefined) setPayload['emergency.name'] = req.body.emergency.name;
      if (req.body.emergency.relation !== undefined) setPayload['emergency.relation'] = req.body.emergency.relation;
      if (req.body.emergency.phone !== undefined) setPayload['emergency.phone'] = req.body.emergency.phone;
    }

    if (req.body.blood !== undefined) setPayload.blood = req.body.blood;
    if (req.body.dob !== undefined) setPayload.dob = req.body.dob;
    if (req.body.gender !== undefined) setPayload.gender = req.body.gender;
    if (req.body.phone !== undefined) setPayload.phone = req.body.phone;
    if (req.body.name !== undefined) setPayload.name = req.body.name;
    if (req.body.email !== undefined) setPayload.email = req.body.email;
    if (req.body.parentStatus !== undefined) setPayload.parentStatus = req.body.parentStatus;
    if (req.body.licenseNumber !== undefined) setPayload.licenseNumber = req.body.licenseNumber;
    if (req.body.licenseExpiry !== undefined) setPayload.licenseExpiry = req.body.licenseExpiry;
    if (req.body.certifications !== undefined) setPayload.certifications = req.body.certifications;

    const updatedEmployee = await Employee.findByIdAndUpdate(
      employee._id,
      { $set: setPayload },
      { new: true, runValidators: false }
    ).select('-password');

    res.json(updatedEmployee);
  } catch (error) {
    console.error('Error updating employee record:', error);
    res.status(500).json({ message: error.message });
  }
});

// @route   DELETE /api/employees/:id
// @desc    Delete employee
// @access  Private/HR only
router.delete('/:id', protect, adminOnly, async (req, res, next) => {
  try {
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    await Employee.deleteOne({ id: req.params.id });
    res.json({ message: 'Employee removed successfully' });
  } catch (error) { next(error); }
});

// @route   PUT /api/employees/:id/status
// @desc    Approve or Reject registration application
// @access  Private/HR only
router.put('/:id/status', protect, adminOnly, async (req, res, next) => {
  const { status } = req.body;

  if (!['Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status value' });
  }

  try {
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    employee.status = status;
    await employee.save();
    res.json({ message: `Employee status set to ${status}`, employee });
  } catch (error) { next(error); }
});

// Multer Storage Configuration
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const uploadDir = process.env.NODE_ENV === 'production' 
  ? '/tmp/uploads' 
  : path.join(__dirname, '../uploads');

try {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
} catch (err) {
  console.warn('Warning: Could not create upload directory:', err.message);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const cleanDocName = (req.body.docName || 'document').replace(/[^a-zA-Z0-9]/g, '_');
    cb(null, `${req.user.id}-${cleanDocName}-${Date.now()}${ext}`);
  }
});

const upload = multer({ storage, fileFilter: uploadFileFilter, limits: { fileSize: UPLOAD_MAX_BYTES } });

// @route   POST /api/employees/upload-doc
// @desc    Upload employee document
// @access  Private
router.post('/upload-doc', protect, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const { docName } = req.body;
    if (!docName) {
      return res.status(400).json({ message: 'Document name is required' });
    }

    const employee = await Employee.findOne({ id: req.user.id });
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    if (!employee.documents) {
      employee.documents = new Map();
    }

    await saveUpload(req.file, req.file.filename);
    const fileRelativePath = `uploads/${req.file.filename}`;
    employee.documents.set(docName, fileRelativePath);
    employee.markModified('documents');
    await employee.save();

    res.json({
      message: 'File uploaded successfully',
      docName,
      filePath: fileRelativePath,
      fileName: req.file.filename
    });
  } catch (error) { next(error); }
});

// @route   POST /api/employees/upload-avatar
// @desc    Upload employee profile picture (avatar)
// @access  Private
router.post('/upload-avatar', protect, upload.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const targetEmpId = (req.user.role === 'hr' && req.body.empId) ? req.body.empId : (req.user.id || req.user._id);

    let employee = null;
    if (mongoose.connection.readyState === 1) {
      try {
        if (targetEmpId) {
          employee = await Employee.findOne({ id: targetEmpId });
          if (!employee && mongoose.Types.ObjectId.isValid(targetEmpId)) {
            employee = await Employee.findById(targetEmpId);
          }
          if (!employee) {
            employee = await Employee.findOne({ id: new RegExp('^' + targetEmpId + '$', 'i') });
          }
          if (!employee) {
            employee = await Employee.findOne({ email: String(targetEmpId).toLowerCase().trim() });
          }
        }
        if (!employee && !req.body.empId && req.user.email) {
          employee = await Employee.findOne({ email: req.user.email });
        }
      } catch (dbErr) {
        console.warn('DB lookup failed in upload-avatar:', dbErr.message);
      }
    }

    if (!employee) {
      employee = req.user;
    }

    let finalAvatarUrl = `/uploads/${req.file.filename}`;

    // Also ensure copy exists in local uploads if saved to /tmp
    try {
      const localUploadDir = path.join(__dirname, '../uploads');
      if (req.file.destination !== localUploadDir && fs.existsSync(localUploadDir)) {
        fs.copyFileSync(req.file.path, path.join(localUploadDir, req.file.filename));
      }
    } catch (copyErr) {}

    // Upload to Cloudinary using product environment credentials (bounded to 4000ms)
    try {
      const publicId = `avatar_${(employee && (employee.id || employee._id)) || targetEmpId}_${Date.now()}`;
      const cldPromise = uploadToCloudinary(req.file.path, publicId);
      const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
      const cldResult = await Promise.race([cldPromise, timeoutPromise]);
      if (cldResult && cldResult.secure_url) {
        finalAvatarUrl = cldResult.secure_url;
      }
    } catch (cldErr) {
      console.warn('[Cloudinary Notice] Upload fell back to local storage:', cldErr.message);
    }

    if (employee) {
      employee.avatar = finalAvatarUrl;
      employee.profilePicture = finalAvatarUrl;
      employee.profileImage = finalAvatarUrl;
      if (typeof employee.save === 'function') {
        try {
          await employee.save();
        } catch (saveErr) {
          console.warn('Could not persist avatar to MongoDB, saved to state:', saveErr.message);
        }
      }
    }

    if (req.user) {
      req.user.avatar = finalAvatarUrl;
      req.user.profilePicture = finalAvatarUrl;
      req.user.profileImage = finalAvatarUrl;
    }

    res.json({
      message: 'Profile picture uploaded successfully',
      avatar: finalAvatarUrl,
      profilePicture: finalAvatarUrl,
      empId: (employee && (employee.id || employee._id)) || targetEmpId
    });
  } catch (error) { next(error); }
});

module.exports = router;
