const mongoose = require('mongoose');

// A salary loan or advance recovered through payroll in monthly instalments.
// The outstanding balance is not stored: it is the principal minus the LOAN lines of locked payroll months
// (see services/payroll/loans.js), so reopening a month can never leave a wrong balance behind.
const LoanSchema = new mongoose.Schema({
  employeeId: { type: String, required: true, index: true },
  kind: { type: String, enum: ['Loan', 'Advance'], default: 'Loan' },
  principal: { type: Number, required: true, min: 1 },
  instalment: { type: Number, required: true, min: 1 },
  startMonth: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  reason: { type: String, default: '', maxlength: 300 },
  status: { type: String, enum: ['Active', 'Closed', 'Cancelled'], default: 'Active' },
  createdBy: { type: String, default: '' },
  history: [{ _id: false, at: { type: Date, default: Date.now }, action: String, by: String, note: String }]
}, { timestamps: true });

module.exports = mongoose.model('Loan', LoanSchema);
