const mongoose = require('mongoose');

// An employee's tax declaration for one financial year (amounts in rupees per year).
// Used for TDS under the old regime and for both regimes' previous-employer figures.
const TaxDeclarationSchema = new mongoose.Schema({
  employeeId: { type: String, required: true },
  financialYear: { type: String, required: true, match: /^\d{4}-\d{2}$/ }, // '2026-27'
  sec80C: { type: Number, default: 0, min: 0 },
  sec80D: { type: Number, default: 0, min: 0 },
  sec80CCD1B: { type: Number, default: 0, min: 0 },
  hraExemption: { type: Number, default: 0, min: 0 },
  homeLoanInterest: { type: Number, default: 0, min: 0 },
  otherDeductions: { type: Number, default: 0, min: 0 },
  previousEmployerIncome: { type: Number, default: 0, min: 0 },
  previousEmployerTds: { type: Number, default: 0, min: 0 },
  remarks: { type: String, default: '' },
  updatedBy: { type: String, default: '' }
}, { timestamps: true });

TaxDeclarationSchema.index({ employeeId: 1, financialYear: 1 }, { unique: true });

module.exports = mongoose.model('TaxDeclaration', TaxDeclarationSchema);
