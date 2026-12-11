const mongoose = require('mongoose');

// Effective-dated statutory rules for payroll. PF and ESI are national; PT and LWF are per state.
// A change in law = a new rule with a later effectiveFrom (old months keep their old rule).
const SlabSchema = new mongoose.Schema({
  min: { type: Number, required: true, min: 0 },
  max: { type: Number, default: null }, // null = no upper limit
  amount: { type: Number, required: true, min: 0 },
  febAmount: { type: Number, default: null } // a different February amount, where the state has one
}, { _id: false });

const PayrollRuleSchema = new mongoose.Schema({
  type: { type: String, enum: ['PF', 'ESI', 'PT', 'LWF'], required: true },
  effectiveFrom: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  state: { type: String, default: '' }, // PT / LWF
  // PF
  wageCeiling: Number, employeeRate: Number, employerRate: Number, epsRate: Number,
  // ESI
  wageLimit: Number,
  // PT
  slabs: { type: [SlabSchema], default: undefined },
  // PT / LWF: deduct only in these months (1-12); empty = every month
  months: { type: [Number], default: undefined },
  // LWF
  employeeAmount: Number, employerAmount: Number,
  note: { type: String, default: '' },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' }
}, { timestamps: true });

PayrollRuleSchema.index({ type: 1, state: 1, effectiveFrom: 1 });

module.exports = mongoose.model('PayrollRule', PayrollRuleSchema);
