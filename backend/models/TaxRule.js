const mongoose = require('mongoose');

// Income-tax rules by regime, effective from the first month of a financial year (e.g. '2025-04').
const TaxRuleSchema = new mongoose.Schema({
  regime: { type: String, enum: ['new', 'old'], required: true },
  effectiveFrom: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  standardDeduction: { type: Number, required: true, min: 0 },
  rebateLimit: { type: Number, default: 0 },
  rebateMax: { type: Number, default: 0 },
  marginalRelief: { type: Boolean, default: false },
  cessRate: { type: Number, default: 4 },
  slabs: [{ from: Number, upTo: { type: Number, default: null }, rate: Number, _id: false }],
  surcharge: [{ above: Number, rate: Number, _id: false }],
  deductionCaps: { type: mongoose.Schema.Types.Mixed, default: {} },
  note: { type: String, default: '' },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('TaxRule', TaxRuleSchema);
