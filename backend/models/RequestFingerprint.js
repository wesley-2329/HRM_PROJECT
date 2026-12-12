const mongoose = require('mongoose');

// One row per recent create request (POST); a repeat of the same request within a few seconds is refused.
const RequestFingerprintSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  at: { type: Date, default: Date.now }
});
RequestFingerprintSchema.index({ at: 1 }, { expireAfterSeconds: 120 });

module.exports = mongoose.model('RequestFingerprint', RequestFingerprintSchema);
