const mongoose = require('mongoose');

// Failed sign-in counter per email, kept in the database so it works across serverless instances.
// Documents expire a day after the last change.
const LoginAttemptSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true }, // lower-case email
  failures: { type: Number, default: 0 },
  windowStart: { type: Date, default: Date.now },
  lockedUntil: { type: Date, default: null }
}, { timestamps: true });

LoginAttemptSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

module.exports = mongoose.model('LoginAttempt', LoginAttemptSchema);
