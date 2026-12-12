const mongoose = require('mongoose');

const LeaveSchema = new mongoose.Schema({
  empId: {
    type: String,
    required: true
  },
  empName: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['Casual', 'Sick', 'Earned'],
    required: true
  },
  start: {
    type: String,
    required: true
  },
  end: {
    type: String,
    required: true
  },
  reason: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['Approved', 'Pending', 'Rejected', 'Revoked'],
    default: 'Pending'
  }
}, { timestamps: true });

// Hot queries: an employee's leaves, HR's pending list
LeaveSchema.index({ empId: 1, status: 1 });
LeaveSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('Leave', LeaveSchema);
