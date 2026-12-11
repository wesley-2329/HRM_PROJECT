const mongoose = require('mongoose');

// One payroll run per month. Draft -> Calculated -> Approved -> Locked (payslips released).
const PayrollRunSchema = new mongoose.Schema({
  month: { type: String, required: true, unique: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  status: { type: String, enum: ['Calculated', 'Approved', 'Locked'], default: 'Calculated' },
  totals: {
    employees: { type: Number, default: 0 },
    gross: { type: Number, default: 0 },
    deductions: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    employerCost: { type: Number, default: 0 }
  },
  skipped: [{ employeeId: String, name: String, reason: String, _id: false }],
  createdBy: { type: String, default: '' },
  approvedBy: { type: String, default: '' },
  approvedAt: Date,
  lockedBy: { type: String, default: '' },
  lockedAt: Date,
  history: [{ action: String, by: String, at: { type: Date, default: Date.now }, reason: String, _id: false }]
}, { timestamps: true });

module.exports = mongoose.model('PayrollRun', PayrollRunSchema);
