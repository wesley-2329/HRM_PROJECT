const mongoose = require('mongoose');

// Company-wide leave policy: one document (key 'default'). HR edits it; leave days and balances read it.
const LeaveSettingsSchema = new mongoose.Schema({
  key: { type: String, default: 'default', unique: true },
  quotas: {
    Casual: { type: Number, default: 12, min: 0, max: 365 },
    Sick: { type: Number, default: 12, min: 0, max: 365 },
    Earned: { type: Number, default: 15, min: 0, max: 365 }
  },
  weekendDays: { type: [Number], default: [0, 6] }, // 0 = Sunday … 6 = Saturday
  holidays: [{
    _id: false,
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    name: { type: String, required: true, trim: true, maxlength: 80 }
  }],
  updatedBy: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('LeaveSettings', LeaveSettingsSchema);
