// Stops the same create request (POST with the same body, from the same session) from running twice
// within a few seconds: double clicks, a retried tap on a slow phone, or a form submitted twice.
// This one rule covers the recurring "saved twice / duplicate rows" bugs across modules.
// The first request runs normally; a repeat answers 409 { code: 'DUPLICATE_SUBMIT' }.
const crypto = require('crypto');
const mongoose = require('mongoose');
const RequestFingerprint = require('../models/RequestFingerprint');

const WINDOW_MS = 5000;
// Where repeating the same request quickly is legitimate, or the route has its own guard
const SKIP = ['/api/auth', '/api/chat', '/api/discussion', '/api/notifications', '/api/timesheet', '/api/demo', '/api/health'];

module.exports = async function duplicateGuard(req, res, next) {
  if (req.method !== 'POST' || !req.originalUrl.startsWith('/api/')) return next();
  if (SKIP.some(p => req.originalUrl.startsWith(p))) return next();
  if (!req.is('application/json')) return next(); // file uploads are parsed later and checked by their routes
  if (process.env.DUPLICATE_GUARD === 'off' || mongoose.connection.readyState !== 1) return next();

  const who = req.headers.authorization || req.ip || '';
  const key = crypto.createHash('sha256')
    .update(`${who}|${req.originalUrl.split('?')[0]}|${JSON.stringify(req.body || {})}`)
    .digest('hex');
  try {
    await RequestFingerprint.create({ key, at: new Date() });
    return next();
  } catch (e) {
    if (e.code !== 11000) return next(); // never block a request because the guard itself failed
    const prev = await RequestFingerprint.findOne({ key }).lean().catch(() => null);
    if (prev && Date.now() - new Date(prev.at).getTime() < WINDOW_MS) {
      return res.status(409).json({ code: 'DUPLICATE_SUBMIT', message: 'This was already submitted. Please wait a moment before trying again.' });
    }
    await RequestFingerprint.updateOne({ key }, { at: new Date() }).catch(() => {});
    return next();
  }
};
