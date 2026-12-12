const mongoose = require('mongoose');

const LineSchema = new mongoose.Schema({
  code: String, name: String, amount: Number, fixed: Number, base: Number, oneOff: Boolean, pfWage: Boolean, loanId: String
}, { _id: false });

// One employee's pay for one month, frozen when the run is locked.
const PayrollEntrySchema = new mongoose.Schema({
  runId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', required: true, index: true },
  month: { type: String, required: true },
  employeeId: { type: String, required: true },
  employeeName: String,
  dept: String,
  designation: String,
  structureId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalaryStructure' },
  // HR inputs for this month
  inputs: {
    lopDays: { type: Number, default: 0, min: 0 },
    bonus: { type: Number, default: 0, min: 0 },
    arrears: { type: Number, default: 0, min: 0 },
    reimbursement: { type: Number, default: 0, min: 0 },
    otherDeductions: { type: Number, default: 0, min: 0 },
    otherDeductionsLabel: { type: String, default: '' },
    tdsOverride: { type: Number, default: null },
    note: { type: String, default: '' }
  },
  // Result
  totalDays: Number, lopDays: Number, payableDays: Number,
  earnings: [LineSchema], deductions: [LineSchema], employer: [LineSchema],
  fixedGross: Number, gross: Number, pfWages: Number, totalDeductions: Number, net: Number, employerCost: Number,
  warnings: [String],
  tdsSource: { type: String, enum: ['manual', 'auto', 'override', 'none'], default: 'none' },
  taxProjection: { type: mongoose.Schema.Types.Mixed, default: null },
  // Snapshot for payslips and bank file
  bank: { bankName: String, accountNumber: String, ifsc: String },
  statutory: { pan: String, uan: String, esiNumber: String }
}, { timestamps: true });

PayrollEntrySchema.index({ runId: 1, employeeId: 1 }, { unique: true });
PayrollEntrySchema.index({ employeeId: 1, month: -1 });

module.exports = mongoose.model('PayrollEntry', PayrollEntrySchema);
