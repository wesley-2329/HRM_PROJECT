const express = require('express');
const Employee = require('../models/Employee');
const router = express.Router();
const TrainingNeedsAnalysis = require('../models/TrainingNeedsAnalysis');
const AnnualTrainingPlan = require('../models/AnnualTrainingPlan');
const TrainingProgram = require('../models/TrainingProgram');
const TrainerVenue = require('../models/TrainerVenue');
const SkillMatrix = require('../models/SkillMatrix');
const CompetencyMatrix = require('../models/CompetencyMatrix');
const AssessmentCertification = require('../models/AssessmentCertification');
const LearningHistory = require('../models/LearningHistory');
const TrainingAuditLog = require('../models/TrainingAuditLog');
const { protect, adminOnly } = require('../middleware/auth');
const { requireFields } = require('../utils/validate');

// Audit logger helper
const logAudit = async (req, entityType, entityId, action, previousState, newState, comments) => {
  try {
    const user = req.user || { id: 'SYSTEM', name: 'System User', role: 'system' };
    await TrainingAuditLog.create({
      entityType,
      entityId,
      action,
      performedBy: {
        id: user.id || user._id || 'SYSTEM',
        name: user.name || 'User',
        role: user.role || 'employee'
      },
      previousState: previousState || '',
      newState: newState || '',
      comments: comments || ''
    });
  } catch (e) {
    console.error('M8 Audit Log Error:', e);
  }
};

// ==========================================
// 1. TRAINING NEEDS ANALYSIS (TNA)
// ==========================================
router.get('/tna', protect, async (req, res, next) => {
  try {
    const { status, search } = req.query;
    let filter = {};
    if (req.user.role !== 'hr') {
      filter['employee.id'] = req.user.id;
    }
    if (status) filter.status = status;
    if (search) {
      filter.$or = [
        { requestedSkill: { $regex: search, $options: 'i' } },
        { 'employee.name': { $regex: search, $options: 'i' } }
      ];
    }
    const tnaList = await TrainingNeedsAnalysis.find(filter).sort({ createdAt: -1 });
    res.json(tnaList);
  } catch (err) { next(err); }
});

router.post('/tna', protect, async (req, res, next) => {
  try {
    const count = await TrainingNeedsAnalysis.countDocuments();
    const tnaId = `TNA-${1000 + count + 1}`;

    const newTna = new TrainingNeedsAnalysis({
      tnaId,
      employee: {
        id: req.user.id,
        name: req.user.name,
        dept: req.user.dept,
        designation: req.user.designation || ''
      },
      skillGapCategory: req.body.skillGapCategory || 'Technical',
      requestedSkill: req.body.requestedSkill,
      currentProficiency: req.body.currentProficiency || 2,
      targetProficiency: req.body.targetProficiency || 4,
      priority: req.body.priority || 'Medium',
      targetQuarter: req.body.targetQuarter || 'Q3-2026',
      justification: req.body.justification
    });

    await newTna.save();
    await logAudit(req, 'TNA', tnaId, 'Created', '', 'Requested', req.body.requestedSkill);
    res.status(201).json(newTna);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

router.put('/tna/:id/status', protect, adminOnly, async (req, res, next) => {
  try {
    const tna = await TrainingNeedsAnalysis.findById(req.params.id);
    if (!tna) return res.status(404).json({ message: 'TNA request not found' });

    const prevStatus = tna.status;
    const { status, managerComments, hrComments } = req.body;

    if (status) tna.status = status;
    if (managerComments) tna.managerComments = managerComments;
    if (hrComments) tna.hrComments = hrComments;

    await tna.save();
    await logAudit(req, 'TNA', tna.tnaId, 'Status Update', prevStatus, status, managerComments || hrComments || '');
    res.json(tna);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 2. ANNUAL TRAINING PLAN
// ==========================================
router.get('/annual-plan', protect, async (req, res, next) => {
  try {
    const plans = await AnnualTrainingPlan.find().sort({ year: -1 });
    res.json(plans);
  } catch (err) { next(err); }
});

router.post('/annual-plan', protect, adminOnly, async (req, res, next) => {
  try {
    const count = await AnnualTrainingPlan.countDocuments();
    const planId = `ATP-${2026 + count}`;

    requireFields(req.body, { year: 'Year', title: 'Plan title', allocatedBudget: 'Allocated budget' });
    const newPlan = new AnnualTrainingPlan({
      planId,
      year: req.body.year,
      title: req.body.title,
      allocatedBudget: req.body.allocatedBudget,
      targetDepartments: req.body.targetDepartments || [],
      plannedCoursesCount: req.body.plannedCoursesCount || 0
    });

    await newPlan.save();
    await logAudit(req, 'AnnualPlan', planId, 'Created', '', 'Approved', req.body.title);
    res.status(201).json(newPlan);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 3. TRAINING PROGRAMS & CALENDAR
// ==========================================
router.get('/programs', protect, async (req, res, next) => {
  try {
    const { category, status } = req.query;
    let filter = {};
    if (category) filter.category = category;
    if (status) filter.status = status;

    let programs = await TrainingProgram.find(filter).sort({ scheduleDate: 1 });
    if (!programs || programs.length === 0) {
      try {
        const count = await TrainingProgram.countDocuments();
        if (count === 0) {
          await TrainingProgram.insertMany([
            {
              programId: 'TRN-1001',
              title: 'Microservices Architecture & High Performance Node.js',
              category: 'Technical & Engineering',
              mode: 'Classroom',
              durationHours: 16,
              trainer: { id: 'TRN-VAL-01', name: 'Dr. Rajesh Kumar (External SME)', type: 'External' },
              venue: { name: 'Auditorium Hall A', location: 'HQ Bangalore', link: '' },
              capacity: 30,
              enrolledEmployees: [
                { id: 'EMP-1002', name: 'Akhil Sirivella', dept: 'Human Resources', status: 'Confirmed' },
                { id: 'EMP-1003', name: 'Karthik Potur', dept: 'Engineering', status: 'Completed' }
              ],
              scheduleDate: new Date(Date.now() + 5 * 86400000),
              status: 'Scheduled'
            },
            {
              programId: 'TRN-1002',
              title: 'Cloud DevOps & Kubernetes Orchestration',
              category: 'Technical & Engineering',
              mode: 'Classroom',
              durationHours: 12,
              trainer: { id: 'TRN-VAL-01', name: 'Dr. Rajesh Kumar (External SME)', type: 'External' },
              venue: { name: 'Auditorium Hall A', location: 'HQ Bangalore', link: '' },
              capacity: 25,
              enrolledEmployees: [
                { id: 'EMP-1003', name: 'Karthik Potur', dept: 'Engineering', status: 'Confirmed' }
              ],
              scheduleDate: new Date(Date.now() + 10 * 86400000),
              status: 'Scheduled'
            }
          ]);
          programs = await TrainingProgram.find(filter).sort({ scheduleDate: 1 });
        }
      } catch (seedErr) {
        console.warn('Auto-seed training programs note:', seedErr.message);
      }
    }
    res.json(programs);
  } catch (err) { next(err); }
});

router.post('/programs', protect, async (req, res, next) => {
  try {
    const count = await TrainingProgram.countDocuments();
    const programId = `TRN-${1000 + count + 1}`;

    const newProg = new TrainingProgram({
      programId,
      title: req.body.title,
      category: req.body.category || 'Technical & Engineering',
      mode: req.body.mode || 'Classroom',
      durationHours: req.body.durationHours || 8,
      trainer: req.body.trainer || { name: 'Internal SME Lead', type: 'Internal' },
      venue: req.body.venue || { name: 'Conference Room Alpha', location: 'HQ Bangalore' },
      capacity: req.body.capacity || 25,
      scheduleDate: req.body.scheduleDate || new Date(Date.now() + 7 * 24 * 3600000)
    });

    await newProg.save();
    await logAudit(req, 'Program', programId, 'Scheduled', '', 'Scheduled', req.body.title);
    res.status(201).json(newProg);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Helper for program enrollment logic
const handleEnrollment = async (req, res) => {
  try {
    const targetId = req.params.id || req.body.programId || req.body.id;
    if (!targetId) {
      return res.status(400).json({ message: 'Program ID is required for enrollment' });
    }

    let prog;
    const mongoose = require('mongoose');
    if (mongoose.Types.ObjectId.isValid(targetId)) {
      prog = await TrainingProgram.findById(targetId);
    }
    if (!prog) {
      prog = await TrainingProgram.findOne({ programId: targetId });
    }
    if (!prog) {
      prog = await TrainingProgram.findOne({ title: new RegExp('^' + String(targetId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') });
    }

    if (!prog) {
      return res.status(404).json({ message: `Training program '${targetId}' not found` });
    }

    if (!prog.enrolledEmployees) {
      prog.enrolledEmployees = [];
    }

    const empId = req.user.employeeId || req.user.id || (req.user._id ? req.user._id.toString() : 'EMP-CURRENT');
    const empName = req.user.name || 'User';
    const empDept = req.user.dept || req.user.department || 'Engineering';

    const exists = prog.enrolledEmployees.some(e =>
      (e.id && (e.id === empId || e.id === req.user.id || e.id === req.user.employeeId || (req.user._id && e.id === req.user._id.toString()))) ||
      (e.name && e.name.toLowerCase() === empName.toLowerCase())
    );

    if (!exists && prog.capacity && prog.enrolledEmployees.length >= prog.capacity) {
      return res.status(400).json({ message: `This program is full (${prog.capacity} seats).` });
    }
    if (!exists) {
      prog.enrolledEmployees.push({
        id: empId,
        name: empName,
        dept: empDept,
        status: 'Confirmed'
      });
      if (!prog.scheduleDate || isNaN(new Date(prog.scheduleDate).getTime())) {
        prog.scheduleDate = new Date(Date.now() + 7 * 24 * 3600000);
      }
      await prog.save({ validateModifiedOnly: true });
      await logAudit(req, 'Program', prog.programId, 'Enrolled', '', 'Confirmed', `Enrolled ${empName}`);
    }

    res.status(200).json({
      success: true,
      message: 'Enrolled in training program successfully',
      program: prog,
      enrolledEmployees: prog.enrolledEmployees
    });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

router.post('/programs/:id/enroll', protect, handleEnrollment);
router.post('/programs/enroll', protect, handleEnrollment);
router.post('/enroll', protect, handleEnrollment);

// ==========================================
// 4. TRAINERS & VENUES
// ==========================================
router.get('/trainers-venues', protect, async (req, res, next) => {
  try {
    const items = await TrainerVenue.find({ isActive: true });
    res.json(items);
  } catch (err) { next(err); }
});

router.post('/trainers-venues', protect, adminOnly, async (req, res, next) => {
  try {
    const newItem = new TrainerVenue(req.body);
    await newItem.save();
    res.status(201).json(newItem);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 5. SKILL & COMPETENCY MATRIX
// ==========================================
router.get('/skill-matrix', protect, async (req, res, next) => {
  try {
    let filter = {};
    if (req.user.role !== 'hr') {
      filter['employee.id'] = req.user.id;
    }
    const skills = await SkillMatrix.find(filter).sort({ createdAt: -1 });
    res.json(skills);
  } catch (err) { next(err); }
});

router.post('/skill-matrix', protect, adminOnly, async (req, res, next) => {
  try {
    const count = await SkillMatrix.countDocuments();
    const skillId = `SKL-${1000 + count + 1}`;
    const gapScore = (req.body.requiredLevel || 4) - (req.body.currentLevel || 2);

    const newSkill = new SkillMatrix({
      skillId,
      skillName: req.body.skillName,
      category: req.body.category || 'Core Technical',
      department: req.body.department || 'Engineering',
      employee: req.body.employee || { id: req.user.id, name: req.user.name },
      requiredLevel: req.body.requiredLevel || 4,
      currentLevel: req.body.currentLevel || 2,
      gapScore: gapScore > 0 ? gapScore : 0
    });

    await newSkill.save();
    await logAudit(req, 'SkillMatrix', skillId, 'Evaluated', '', 'Evaluated', req.body.skillName);
    res.status(201).json(newSkill);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

router.get('/competency-matrix', protect, async (req, res, next) => {
  try {
    const comps = await CompetencyMatrix.find().sort({ createdAt: -1 });
    res.json(comps);
  } catch (err) { next(err); }
});

// ==========================================
// 6. ASSESSMENTS & CERTIFICATIONS
// ==========================================
router.get('/assessments', protect, async (req, res, next) => {
  try {
    const items = await AssessmentCertification.find().sort({ createdAt: -1 });
    res.json(items);
  } catch (err) { next(err); }
});

// HR records an employee's assessment result. A certificate is issued only when the score meets the pass mark.
// (Was: any employee could issue themselves a certificate with a fixed score of 90 and a link to a non-existent site.)
router.post('/assessments/:id/issue-certificate', protect, adminOnly, async (req, res, next) => {
  try {
    const cert = await AssessmentCertification.findById(req.params.id);
    if (!cert) return res.status(404).json({ message: 'Assessment not found' });
    const score = Number(req.body?.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) return res.status(400).json({ message: 'Enter a score between 0 and 100.' });
    const employee = await Employee.findOne({ id: String(req.body?.employeeId || '') }).select('id name').lean();
    if (!employee) return res.status(400).json({ message: 'Choose the employee who took the assessment.' });
    const passed = score >= Number(cert.passingMarks || 0);
    if (passed) {
      if (cert.issuedCertificates.some(c => c.employeeId === employee.id)) {
        return res.status(409).json({ message: `${employee.name} already holds this certificate.` });
      }
      cert.issuedCertificates.push({ employeeId: employee.id, employeeName: employee.name, score, issueDate: new Date(), certificateUrl: '' });
      await cert.save();
    }
    await LearningHistory.create({
      employeeId: employee.id,
      employeeName: employee.name,
      programId: cert.programId || '',
      programTitle: cert.title,
      scoreObtained: score,
      status: passed ? 'Completed' : 'Failed',
      certificateUrl: ''
    });
    await logAudit(req, 'Certificate', cert.assessmentId, passed ? 'Issued' : 'Result recorded', '', passed ? 'Issued' : 'Not passed', `${employee.name}: ${score}%`);
    res.json({ passed, assessment: cert });
  } catch (err) { next(err); }
});

// ==========================================
// 7. LEARNING HISTORY & PORTAL
// ==========================================
router.get('/learning-history', protect, async (req, res, next) => {
  try {
    let filter = {};
    if (req.user.role !== 'hr') {
      filter.employeeId = req.user.id;
    }
    const history = await LearningHistory.find(filter).sort({ completionDate: -1 });
    res.json(history);
  } catch (err) { next(err); }
});

// ==========================================
// 8. DASHBOARD METRICS
// ==========================================
router.get('/dashboard', protect, async (req, res, next) => {
  try {
    const totalPrograms = await TrainingProgram.countDocuments();
    const completedPrograms = await TrainingProgram.countDocuments({ status: 'Completed' });
    const totalTnas = await TrainingNeedsAnalysis.countDocuments();
    const approvedTnas = await TrainingNeedsAnalysis.countDocuments({ status: 'HR Approved' });
    const certificatesCount = await LearningHistory.countDocuments({ status: { $in: ['Completed', 'Passed with Distinction'] } });
    const skills = await SkillMatrix.find({}, 'gapScore');
    const scores = (await AssessmentCertification.find({}, 'issuedCertificates.score'))
      .flatMap(a => a.issuedCertificates.map(c => c.score)).filter(n => typeof n === 'number');

    res.json({
      totalTrainingPrograms: totalPrograms,
      completedPrograms,
      tnaRequestsTotal: totalTnas,
      approvedTnaRequests: approvedTnas,
      issuedCertificates: certificatesCount,
      skillMatrixEntries: skills.length,
      skillGapClosurePercentage: skills.length ? `${(skills.filter(x => !x.gapScore).length / skills.length * 100).toFixed(1)}%` : null,
      averageAssessmentScore: scores.length ? `${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)}%` : null
    });
  } catch (err) { next(err); }
});

// ==========================================
// 9. AUDIT LOGS
// ==========================================
router.get('/audit', protect, adminOnly, async (req, res, next) => {
  try {
    const logs = await TrainingAuditLog.find().sort({ createdAt: -1 }).limit(100);
    res.json(logs);
  } catch (err) { next(err); }
});

module.exports = router;
