const mongoose = require('mongoose');

// One document per salary version. A revision adds a new document with a later effectiveFrom;
// payroll for a month uses the latest version whose effectiveFrom <= that month.
const ComponentSchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  monthly: { type: Number, required: true, min: 0 },
  pfWage: { type: Boolean, default: false } // counts as "wages" (basic, DA, retaining allowance)
}, { _id: false });

const SalaryStructureSchema = new mongoose.Schema({
  employeeId: { type: String, required: true, index: true }, // Employee.id, e.g. EMP-1002
  employeeName: { type: String, default: '' },
  effectiveFrom: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, // YYYY-MM
  ctcAnnual: { type: Number, default: 0, min: 0 },
  components: { type: [ComponentSchema], validate: v => Array.isArray(v) && v.length > 0 },
  pfApplicable: { type: Boolean, default: true },
  pfOnActual: { type: Boolean, default: false },
  esiApplicable: { type: Boolean, default: true },
  ptState: { type: String, default: '' },
  lwfState: { type: String, default: '' },
  tdsMonthly: { type: Number, default: 0, min: 0 },
  // 'auto' = calculated each month from the tax rules and the employee's declaration; 'manual' = tdsMonthly
  tdsMode: { type: String, enum: ['manual', 'auto'], default: 'manual' },
  remarks: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

SalaryStructureSchema.index({ employeeId: 1, effectiveFrom: 1 }, { unique: true });

module.exports = mongoose.model('SalaryStructure', SalaryStructureSchema);
