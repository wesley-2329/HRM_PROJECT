const express = require('express');
const router = express.Router();
const Suggestion = require('../models/Suggestion');
const Grievance = require('../models/Grievance');
const HelpdeskTicket = require('../models/HelpdeskTicket');
const WelfareRequest = require('../models/WelfareRequest');
const RecognitionPost = require('../models/RecognitionPost');
const Communication = require('../models/Communication');
const CommunicationReadLog = require('../models/CommunicationReadLog');
const EngagementCategoryMaster = require('../models/EngagementCategoryMaster');
const EngagementAuditLog = require('../models/EngagementAuditLog');
const Notification = require('../models/Notification');
const { protect, adminOnly } = require('../middleware/auth');

// Helper to log audit actions
const logAudit = async (req, entityType, entityId, action, previousState, newState, comments) => {
  try {
    const user = req.user || { id: 'SYSTEM', name: 'System User', role: 'system' };
    await EngagementAuditLog.create({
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
    console.error('Audit Log Error:', e);
  }
};

// ==========================================
// 1. SUGGESTIONS
// ==========================================

// Get Suggestions
router.get('/suggestions', protect, async (req, res, next) => {
  try {
    const { status, category, search } = req.query;
    let filter = {};
    
    // Non-HR users see public approved/implemented OR their own suggestions
    if (req.user.role !== 'hr') {
      filter = {
        $or: [
          { 'submittedBy.id': req.user.id },
          { status: { $in: ['Approved', 'Implemented'] } }
        ]
      };
    }

    if (status) filter.status = status;
    if (category) filter.category = category;
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { suggestionId: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    const suggestions = await Suggestion.find(filter).sort({ createdAt: -1 });
    res.json(suggestions);
  } catch (err) { next(err); }
});

// Submit Suggestion
router.post('/suggestions', protect, async (req, res, next) => {
  try {
    const count = await Suggestion.countDocuments();
    const suggestionId = `SUG-${1000 + count + 1}`;
    
    const newSug = new Suggestion({
      suggestionId,
      title: req.body.title,
      category: req.body.category || 'Process Improvement',
      description: req.body.description,
      businessImpact: req.body.businessImpact || '',
      estimatedBenefit: req.body.estimatedBenefit || '',
      attachment: req.body.attachment || '',
      priority: req.body.priority || 'Medium',
      submittedBy: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        dept: req.user.dept || 'Operations'
      },
      history: [{
        action: 'Submitted',
        performedBy: req.user.name,
        role: req.user.role,
        comments: 'Initial suggestion submitted'
      }]
    });

    await newSug.save();
    await logAudit(req, 'Suggestion', suggestionId, 'Created', '', 'Submitted', 'Suggestion created');
    res.status(201).json(newSug);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Update Suggestion Status
router.put('/suggestions/:id/status', protect, async (req, res, next) => {
  try {
    const sug = await Suggestion.findById(req.params.id);
    if (!sug) return res.status(404).json({ message: 'Suggestion not found' });

    const prevStatus = sug.status;
    const { status, reviewerComments, evaluatorComments, rewardBadge, rewardPoints } = req.body;

    if (status) sug.status = status;
    if (reviewerComments) sug.reviewerComments = reviewerComments;
    if (evaluatorComments) sug.evaluatorComments = evaluatorComments;
    if (rewardBadge) sug.rewardBadge = rewardBadge;
    if (rewardPoints !== undefined) sug.rewardPoints = rewardPoints;

    sug.history.push({
      action: status,
      performedBy: req.user.name,
      role: req.user.role,
      comments: reviewerComments || evaluatorComments || `Status updated to ${status}`
    });

    await sug.save();
    await logAudit(req, 'Suggestion', sug.suggestionId, 'Status Update', prevStatus, status, reviewerComments || '');
    res.json(sug);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 2. GRIEVANCES
// ==========================================

// Get Grievances
router.get('/grievances', protect, async (req, res, next) => {
  try {
    const { severity, status, search } = req.query;
    let filter = {};

    // Confidential grievances are visible only to HR or the assigned officer or the raiser
    if (req.user.role !== 'hr') {
      filter = {
        $or: [
          { 'raisedBy.id': req.user.id },
          { 'assignedOfficer.id': req.user.id }
        ]
      };
    }

    if (severity) filter.severity = severity;
    if (status) filter.status = status;
    if (search) {
      filter.subject = { $regex: search, $options: 'i' };
    }

    const grievances = await Grievance.find(filter).sort({ createdAt: -1 });
    res.json(grievances);
  } catch (err) { next(err); }
});

// Raise Grievance
router.post('/grievances', protect, async (req, res, next) => {
  try {
    const count = await Grievance.countDocuments();
    const grievanceId = `GRV-${1000 + count + 1}`;

    const newGrv = new Grievance({
      grievanceId,
      category: req.body.category || 'Workplace Environment',
      subject: req.body.subject,
      description: req.body.description,
      severity: req.body.severity || 'Medium',
      isConfidential: req.body.isConfidential || false,
      raisedBy: {
        id: req.user.id,
        name: req.user.name,
        dept: req.user.dept || 'General'
      },
      history: [{
        status: 'Submitted',
        actionBy: req.user.name,
        role: req.user.role,
        notes: 'Grievance submitted'
      }]
    });

    await newGrv.save();
    await logAudit(req, 'Grievance', grievanceId, 'Raised', '', 'Submitted', req.body.subject);
    res.status(201).json(newGrv);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Assign / Resolve Grievance
router.put('/grievances/:id', protect, async (req, res, next) => {
  try {
    const grv = await Grievance.findById(req.params.id);
    if (!grv) return res.status(404).json({ message: 'Grievance not found' });

    const prevStatus = grv.status;
    const { assignedOfficer, status, investigationNotes, resolution, employeeFeedback } = req.body;

    if (assignedOfficer) grv.assignedOfficer = assignedOfficer;
    if (status) grv.status = status;
    if (investigationNotes) grv.investigationNotes = investigationNotes;
    if (resolution) grv.resolution = resolution;
    if (employeeFeedback) grv.employeeFeedback = employeeFeedback;
    if (status === 'Closed' || status === 'Resolved') grv.closureDate = new Date();

    grv.history.push({
      status: status || grv.status,
      actionBy: req.user.name,
      role: req.user.role,
      notes: resolution || investigationNotes || `Updated grievance to ${status || grv.status}`
    });

    await grv.save();
    await logAudit(req, 'Grievance', grv.grievanceId, 'Update', prevStatus, grv.status, resolution || '');
    res.json(grv);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 3. HELPDESK TICKETS
// ==========================================

// Get Helpdesk Tickets
router.get('/helpdesk', protect, async (req, res, next) => {
  try {
    const { priority, status, category } = req.query;
    let filter = {};

    if (req.user.role !== 'hr') {
      const idList = [req.user.id, req.user.employeeId, req.user._id ? req.user._id.toString() : null].filter(Boolean);
      filter = {
        $or: [
          { 'raisedBy.id': { $in: idList } },
          { 'assignedTo.id': { $in: idList } }
        ]
      };
    }

    if (priority) filter.priority = priority;
    if (status) filter.status = status;
    if (category) filter.category = category;

    const tickets = await HelpdeskTicket.find(filter).sort({ createdAt: -1 });

    // Deduplicate records by ticketId and _id
    const seen = new Set();
    const uniqueTickets = [];
    for (const t of tickets) {
      const key = t.ticketId || t._id.toString();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueTickets.push(t);
      }
    }

    res.json(uniqueTickets);
  } catch (err) { next(err); }
});

// Create Helpdesk Ticket

// Ids an employee can appear under in raisedBy.id / requestedBy.id (custom id, employeeId or ObjectId).
const ownIds = (user) => [user?.employeeId, user?.id, user?._id && user._id.toString()].filter(Boolean).map(String);

const HELPDESK_STATUSES = ['Open', 'Assigned', 'In Progress', 'On Hold', 'Resolved', 'Closed'];
const WELFARE_HR_STATUSES = ['HR Verified', 'Management Approved', 'Benefit Issued', 'Rejected'];

router.post('/helpdesk', protect, async (req, res, next) => {
  try {
    const { subject, description, category, subcategory, priority } = req.body;
    if (!subject || !subject.trim()) {
      return res.status(400).json({ message: 'Ticket subject is required' });
    }
    if (!description || !description.trim()) {
      return res.status(400).json({ message: 'Ticket description is required' });
    }

    const raisedById = req.user.employeeId || req.user.id || (req.user._id ? req.user._id.toString() : 'EMP-1001');

    // 10-Second Idempotency Protection against duplicate submissions
    const tenSecsAgo = new Date(Date.now() - 10000);
    const existingRecent = await HelpdeskTicket.findOne({
      'raisedBy.id': raisedById,
      subject: subject.trim(),
      createdAt: { $gte: tenSecsAgo }
    });
    if (existingRecent) {
      return res.status(200).json(existingRecent);
    }

    // Collision-resistant sequential ticket ID generation
    let maxNum = 1000;
    const existingTickets = await HelpdeskTicket.find({}, 'ticketId');
    for (const t of existingTickets) {
      if (t.ticketId) {
        const m = t.ticketId.match(/HD-(\d+)/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      }
    }
    const count = await HelpdeskTicket.countDocuments();
    let nextSeq = Math.max(maxNum + 1, 1000 + count + 1);
    let ticketId = `HD-${nextSeq}`;
    while (await HelpdeskTicket.findOne({ ticketId })) {
      nextSeq++;
      ticketId = `HD-${nextSeq}`;
    }

    const ticketPriority = priority || 'Medium';
    const slaHours = ticketPriority === 'Critical' ? 4 : ticketPriority === 'High' ? 12 : 24;
    const dueDate = new Date(Date.now() + slaHours * 60 * 60 * 1000);

    const newTicket = new HelpdeskTicket({
      ticketId,
      category: category || 'IT Support',
      subcategory: subcategory || 'General',
      subject: subject.trim(),
      description: description.trim(),
      priority: ticketPriority,
      raisedBy: {
        id: raisedById,
        name: req.user.name || 'Staff Member',
        dept: req.user.dept || req.user.department || 'General',
        email: req.user.email || ''
      },
      slaHours,
      dueDate,
      history: [{
        action: 'Created',
        actor: req.user.name || 'User',
        comment: 'Ticket opened by user'
      }]
    });

    await newTicket.save();
    await logAudit(req, 'Helpdesk', ticketId, 'Created', '', 'Open', subject.trim());
    res.status(201).json(newTicket);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Update Ticket Status / Assign / Resolve / Rate
// @route   PUT /api/engagement/helpdesk/:id/withdraw
// @desc    The employee who raised a ticket withdraws it while it is still open (Bug 083)
router.put('/helpdesk/:id/withdraw', protect, async (req, res, next) => {
  try {
    const ticket = await HelpdeskTicket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ message: 'Ticket not found' });
    if (!ownIds(req.user).includes(String(ticket.raisedBy?.id))) {
      return res.status(403).json({ message: 'You can only withdraw tickets you raised.' });
    }
    if (['Resolved', 'Closed'].includes(ticket.status)) {
      return res.status(409).json({ message: `This ticket is already ${ticket.status.toLowerCase()}.` });
    }
    const prevStatus = ticket.status;
    ticket.status = 'Closed';
    ticket.resolutionNotes = ticket.resolutionNotes || 'Withdrawn by the employee who raised it.';
    ticket.history.push({ action: 'Withdrawn', actor: req.user.name, comment: (req.body?.reason || 'Withdrawn by requester').toString().slice(0, 500) });
    await ticket.save();
    await logAudit(req, 'Helpdesk', ticket.ticketId, 'Withdraw', prevStatus, ticket.status, 'Withdrawn by requester');
    res.json(ticket);
  } catch (err) { next(err); }
});

router.put('/helpdesk/:id', protect, adminOnly, async (req, res, next) => {
  try {
    const ticket = await HelpdeskTicket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ message: 'Ticket not found' });

    const prevStatus = ticket.status;
    const { assignedTo, status, resolutionNotes, rating } = req.body;
    if (status && !HELPDESK_STATUSES.includes(status)) {
      return res.status(400).json({ message: `Unknown ticket status "${status}".` });
    }

    if (assignedTo) ticket.assignedTo = assignedTo;
    if (status) ticket.status = status;
    if (resolutionNotes) ticket.resolutionNotes = resolutionNotes;
    if (rating !== undefined) ticket.rating = rating;

    ticket.history.push({
      action: status || 'Update',
      actor: req.user.name,
      comment: resolutionNotes || `Ticket updated to ${status || ticket.status}`
    });

    await ticket.save();
    await logAudit(req, 'Helpdesk', ticket.ticketId, 'Update', prevStatus, ticket.status, resolutionNotes || '');
    res.json(ticket);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 4. WELFARE REQUESTS
// ==========================================

// Get Welfare Requests
router.get('/welfare', protect, async (req, res, next) => {
  try {
    let filter = {};
    if (req.user.role !== 'hr') {
      const idList = [req.user.id, req.user.employeeId, req.user._id ? req.user._id.toString() : null].filter(Boolean);
      filter['requestedBy.id'] = { $in: idList };
    }
    const requests = await WelfareRequest.find(filter).sort({ createdAt: -1 });

    // Deduplicate by requestId and _id
    const seen = new Set();
    const uniqueRequests = [];
    for (const r of requests) {
      const key = r.requestId || r._id.toString();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueRequests.push(r);
      }
    }

    res.json(uniqueRequests);
  } catch (err) { next(err); }
});

// Submit Welfare Request
router.post('/welfare', protect, async (req, res, next) => {
  try {
    const { welfareType, description, amount, documents } = req.body;
    if (!welfareType) {
      return res.status(400).json({ message: 'Welfare type is required' });
    }
    if (!description || !description.trim()) {
      return res.status(400).json({ message: 'Description is required' });
    }

    const requestedById = req.user.employeeId || req.user.id || (req.user._id ? req.user._id.toString() : 'EMP-1001');

    // 10-Second Idempotency Protection against duplicate submissions
    const tenSecsAgo = new Date(Date.now() - 10000);
    const existingRecent = await WelfareRequest.findOne({
      'requestedBy.id': requestedById,
      welfareType,
      amount: amount || 0,
      createdAt: { $gte: tenSecsAgo }
    });
    if (existingRecent) {
      return res.status(200).json(existingRecent);
    }

    // Collision-resistant sequential request ID generation
    let maxNum = 1000;
    const existingRequests = await WelfareRequest.find({}, 'requestId');
    for (const r of existingRequests) {
      if (r.requestId) {
        const m = r.requestId.match(/WEL-(\d+)/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      }
    }
    const count = await WelfareRequest.countDocuments();
    let nextSeq = Math.max(maxNum + 1, 1000 + count + 1);
    let requestId = `WEL-${nextSeq}`;
    while (await WelfareRequest.findOne({ requestId })) {
      nextSeq++;
      requestId = `WEL-${nextSeq}`;
    }

    const newReq = new WelfareRequest({
      requestId,
      welfareType,
      description: description.trim(),
      amount: amount || 0,
      documents: documents || [],
      requestedBy: {
        id: requestedById,
        name: req.user.name || 'Staff Member',
        dept: req.user.dept || req.user.department || 'General'
      },
      history: [{
        status: 'Submitted',
        updatedBy: req.user.name || 'User',
        remarks: 'Welfare benefit requested'
      }]
    });

    await newReq.save();
    await logAudit(req, 'Welfare', requestId, 'Requested', '', 'Submitted', welfareType);
    res.status(201).json(newReq);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Approve / Verify Welfare Request
// @route   PUT /api/engagement/welfare/:id/withdraw
// @desc    The requester withdraws a welfare request before HR acts on it (Bug 085)
router.put('/welfare/:id/withdraw', protect, async (req, res, next) => {
  try {
    const reqItem = await WelfareRequest.findById(req.params.id);
    if (!reqItem) return res.status(404).json({ message: 'Welfare request not found' });
    if (!ownIds(req.user).includes(String(reqItem.requestedBy?.id))) {
      return res.status(403).json({ message: 'You can only withdraw your own requests.' });
    }
    if (reqItem.status !== 'Submitted') {
      return res.status(409).json({ message: `HR has already acted on this request (${reqItem.status}).` });
    }
    reqItem.status = 'Withdrawn';
    reqItem.history.push({ status: 'Withdrawn', updatedBy: req.user.name, remarks: 'Withdrawn by requester' });
    await reqItem.save();
    await logAudit(req, 'Welfare', reqItem.requestId, 'Withdraw', 'Submitted', 'Withdrawn', 'Withdrawn by requester');
    res.json(reqItem);
  } catch (err) { next(err); }
});

router.put('/welfare/:id/status', protect, adminOnly, async (req, res, next) => {
  try {
    const reqItem = await WelfareRequest.findById(req.params.id);
    if (!reqItem) return res.status(404).json({ message: 'Welfare request not found' });

    const prevStatus = reqItem.status;
    const { status, approvalRemarks } = req.body;
    if (!status || !WELFARE_HR_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Choose a valid status: ' + WELFARE_HR_STATUSES.join(', ') + '.' });
    }
    if (['Benefit Issued', 'Rejected', 'Withdrawn'].includes(prevStatus)) {
      return res.status(409).json({ message: `This request is already ${prevStatus.toLowerCase()} and cannot change.` });
    }

    if (status) reqItem.status = status;
    if (approvalRemarks) reqItem.approvalRemarks = approvalRemarks;

    if (status === 'HR Verified') reqItem.verifier = req.user.name;
    if (status === 'Management Approved' || status === 'Benefit Issued') reqItem.approver = req.user.name;

    reqItem.history.push({
      status,
      updatedBy: req.user.name,
      remarks: approvalRemarks || `Welfare request marked as ${status}`
    });

    await reqItem.save();
    await logAudit(req, 'Welfare', reqItem.requestId, 'Status Change', prevStatus, status, approvalRemarks || '');
    res.json(reqItem);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 5. RECOGNITION WALL
// ==========================================

// Get Recognition Posts
router.get('/recognition', protect, async (req, res, next) => {
  try {
    const posts = await RecognitionPost.find().sort({ createdAt: -1 });
    res.json(posts);
  } catch (err) { next(err); }
});

// Create Recognition Post
router.post('/recognition', protect, async (req, res, next) => {
  try {
    const count = await RecognitionPost.countDocuments();
    const recognitionId = `REC-${1000 + count + 1}`;

    const newPost = new RecognitionPost({
      recognitionId,
      recipient: req.body.recipient,
      recognizedBy: {
        id: req.user.id,
        name: req.user.name,
        dept: req.user.dept || 'HR',
        avatar: req.user.avatar || ''
      },
      category: req.body.category || 'Spot Award',
      badge: req.body.badge || '⭐ Star Performer',
      appreciationMessage: req.body.appreciationMessage,
      visibility: req.body.visibility || 'Company-wide'
    });

    await newPost.save();
    await logAudit(req, 'Recognition', recognitionId, 'Published', '', 'Published', `Recognized ${req.body.recipient.name}`);
    res.status(201).json(newPost);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Like / Comment Recognition Post
router.post('/recognition/:id/interact', protect, async (req, res, next) => {
  try {
    const post = await RecognitionPost.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found' });

    const { action, commentText } = req.body;

    if (action === 'like') {
      const idx = post.likes.indexOf(req.user.id);
      if (idx > -1) {
        post.likes.splice(idx, 1);
      } else {
        post.likes.push(req.user.id);
      }
    } else if (action === 'comment' && commentText) {
      post.comments.push({
        id: req.user.id,
        userName: req.user.name,
        commentText
      });
    }

    await post.save();
    res.json(post);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 6. ORGANIZATION COMMUNICATIONS
// ==========================================

// Get Communications
router.get('/communications', protect, async (req, res, next) => {
  try {
    const comms = await Communication.find({ status: { $ne: 'Archived' } }).sort({ createdAt: -1 });
    
    // Fetch user read logs
    const readLogs = await CommunicationReadLog.find({ employeeId: req.user.id });
    const readMap = {};
    readLogs.forEach(l => {
      readMap[l.communicationId] = { readAt: l.readAt, acknowledged: l.acknowledged };
    });

    const enrichedComms = comms.map(c => {
      const log = readMap[c.communicationId] || {};
      return {
        ...c.toObject(),
        isRead: !!log.readAt,
        isAcknowledged: !!log.acknowledged
      };
    });

    res.json(enrichedComms);
  } catch (err) { next(err); }
});

// Publish Communication
router.post('/communications', protect, adminOnly, async (req, res, next) => {
  try {
    const count = await Communication.countDocuments();
    const communicationId = `COM-${1000 + count + 1}`;

    const newComm = new Communication({
      communicationId,
      title: req.body.title,
      category: req.body.category || 'Announcement',
      content: req.body.content,
      targetAudience: req.body.targetAudience || 'All Employees',
      publishDate: req.body.publishDate || new Date(),
      expiryDate: req.body.expiryDate || null,
      attachment: req.body.attachment || '',
      acknowledgementRequired: req.body.acknowledgementRequired || false,
      author: {
        id: req.user.id,
        name: req.user.name
      }
    });

    await newComm.save();
    await logAudit(req, 'Communication', communicationId, 'Published', '', 'Published', req.body.title);
    res.status(201).json(newComm);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Mark Read / Acknowledge Communication
router.post('/communications/:commId/read', protect, async (req, res, next) => {
  try {
    const { acknowledge } = req.body;
    let log = await CommunicationReadLog.findOne({
      communicationId: req.params.commId,
      employeeId: req.user.id
    });

    if (!log) {
      log = new CommunicationReadLog({
        communicationId: req.params.commId,
        employeeId: req.user.id,
        employeeName: req.user.name,
        readAt: new Date()
      });
    }

    if (acknowledge) {
      log.acknowledged = true;
      log.acknowledgedAt = new Date();
    }

    await log.save();
    await logAudit(req, 'Communication', req.params.commId, acknowledge ? 'Acknowledged' : 'Read', '', 'ReadLogUpdated', `Read by ${req.user.name}`);
    res.json(log);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ==========================================
// 7. DASHBOARD METRICS
// ==========================================

router.get('/dashboard', protect, async (req, res, next) => {
  try {
    const totalComms = await Communication.countDocuments({ status: 'Published' });
    const openGrievances = await Grievance.countDocuments({ status: { $in: ['Submitted', 'Assigned', 'Under Investigation'] } });
    const openTickets = await HelpdeskTicket.countDocuments({ status: { $in: ['Open', 'Assigned', 'In Progress'] } });
    const overdueTickets = await HelpdeskTicket.countDocuments({ status: { $in: ['Open', 'Assigned', 'In Progress'] }, dueDate: { $lt: new Date() } });
    const pendingWelfare = await WelfareRequest.countDocuments({ status: { $in: ['Submitted', 'HR Verified'] } });
    const totalRecognitions = await RecognitionPost.countDocuments();
    const totalSuggestions = await Suggestion.countDocuments();

    res.json({
      activeCommunications: totalComms,
      openGrievances,
      openHelpdeskTickets: openTickets,
      welfareRequestsPending: pendingWelfare,
      recognitionPosts: totalRecognitions,
      overdueHelpdeskTickets: overdueTickets,
      suggestionCount: totalSuggestions
    });
  } catch (err) { next(err); }
});

// ==========================================
// 8. AUDIT LOGS
// ==========================================

router.get('/audit', protect, adminOnly, async (req, res, next) => {
  try {
    const logs = await EngagementAuditLog.find().sort({ createdAt: -1 }).limit(100);
    res.json(logs);
  } catch (err) { next(err); }
});

module.exports = router;
