const mongoose = require('mongoose');

// Statutory and bank details used by payroll (one per employee).
const PayrollProfileSchema = new mongoose.Schema({
  employeeId: { type: String, required: true, unique: true },
  pan: { type: String, default: '', uppercase: true, trim: true },
  uan: { type: String, default: '', trim: true },
  esiNumber: { type: String, default: '', trim: true },
  bankName: { type: String, default: '', trim: true },
  accountNumber: { type: String, default: '', trim: true },
  ifsc: { type: String, default: '', uppercase: true, trim: true },
  workState: { type: String, default: '', trim: true },
  taxRegime: { type: String, enum: ['new', 'old'], default: 'new' },
  updatedBy: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('PayrollProfile', PayrollProfileSchema);
