const express = require('express');
require('express-async-errors');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config({ path: path.join(__dirname, '.env') });

const connectDB = require('./config/db');

// Connect to Database
connectDB();

const http = require('http');
const socketIo = require('socket.io');

const app = express();

// Database connection middleware for serverless environments
const mongoose = require('mongoose');
app.use(async (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    try {
      await connectDB();
    } catch (error) {
      // Handled in connectDB, proceed to route fallback
    }
  }
  next();
});
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"]
  }
});

// Serve uploads statically
const { serveUpload, setSafeHeaders } = require('./utils/gridStore');
const staticUploadOpts = { setHeaders: (res, filePath) => setSafeHeaders(res, filePath) };
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), staticUploadOpts));
if (fs.existsSync('/tmp/uploads')) {
  app.use('/uploads', express.static('/tmp/uploads', staticUploadOpts));
}
app.get('/uploads/*', serveUpload);

// Middleware
// CORS: set ALLOWED_ORIGINS (comma-separated) in production to accept only your own sites; unset = any origin
const allowedOrigins = String(process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)) } : {}));
// Basic security headers for every API response
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '1mb' }));

// Offline handling: while the DB is down, API calls answer 503 with X-Data-Source: fallback,
// which drives the frontend offline banner. No client-supplied state is ever applied.
app.use(async (req, res, next) => {
  // Bug 077/065: a cold start or a dropped Atlas link usually recovers within a few seconds,
  // so keep trying for up to 4 s instead of failing the request (e.g. a leave submit) with 503 at once.
  const deadline = Date.now() + 4000;
  while (mongoose.connection.readyState !== 1 && Date.now() < deadline) {
    try { await connectDB(); } catch (e) {}
    if (mongoose.connection.readyState !== 1) await new Promise(r => setTimeout(r, 300));
  }

  res.setHeader('Access-Control-Expose-Headers', 'X-Data-Source');
  if (mongoose.connection.readyState === 1) {
    res.setHeader('X-Data-Source', 'live');
    return next();
  }

  res.setHeader('X-Data-Source', 'fallback');
  if (req.path.startsWith('/api/') && req.path !== '/api/health') {
    return res.status(503).json({ message: 'Service temporarily unavailable, please retry', _degraded: true });
  }
  next();
});

// Refuse a repeat of the same create request within 5 s (double clicks); runs once the database is ready
app.use(require('./middleware/duplicateGuard'));

// Pass Socket.io instance to request
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Socket connection logic: rooms come from the verified token, never from what the client says.
const jwt = require('jsonwebtoken');
const Employee = require('./models/Employee');
io.use(async (socket, next) => {
  try {
    const { id } = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
    socket.user = await Employee.findById(id).select('id role');
    return socket.user ? next() : next(new Error('Not authorized'));
  } catch (e) {
    next(new Error('Not authorized'));
  }
});

io.on('connection', (socket) => {
  socket.on('join', () => {
    if (socket.user.role === 'hr') socket.join('hr');
    socket.join(socket.user.id);
    socket.join('discussion');
  });

  socket.on('disconnect', () => {
    console.log('Socket client disconnected:', socket.id);
  });
});

// Root path indicator
app.get('/', (req, res) => {
  res.send('HR O HRM API is running...');
});

// Register routes statically to ensure Vercel's bundler bundles all route files
const authRoute = require('./routes/auth');
app.use('/api/auth', authRoute.default || authRoute);

const employeesRoute = require('./routes/employees');
app.use('/api/employees', employeesRoute.default || employeesRoute);

const leavesRoute = require('./routes/leaves');
app.use('/api/leaves', leavesRoute.default || leavesRoute);
app.use('/api/reports', require('./routes/reports'));

const tasksRoute = require('./routes/tasks');
app.use('/api/tasks', tasksRoute.default || tasksRoute);

const ticketsRoute = require('./routes/tickets');
app.use('/api/tickets', ticketsRoute.default || ticketsRoute);

const candidatesRoute = require('./routes/candidates');
app.use('/api/candidates', candidatesRoute.default || candidatesRoute);

const meetingsRoute = require('./routes/meetings');
app.use('/api/meetings', meetingsRoute.default || meetingsRoute);

const timesheetRoute = require('./routes/timesheet');
app.use('/api/timesheet', timesheetRoute.default || timesheetRoute);

const trainingsRoute = require('./routes/trainings');
app.use('/api/trainings', trainingsRoute.default || trainingsRoute);

const notificationsRoute = require('./routes/notifications');
app.use('/api/notifications', notificationsRoute.default || notificationsRoute);

const chatRoute = require('./routes/chat');
app.use('/api/chat', chatRoute.default || chatRoute);

const hrNotesRoute = require('./routes/hrnotes');
app.use('/api/hr-notes', hrNotesRoute.default || hrNotesRoute);

const warningsRoute = require('./routes/warnings');
app.use('/api/warning-letters', warningsRoute.default || warningsRoute);

const discussionRoute = require('./routes/discussion');
app.use('/api/discussion', discussionRoute.default || discussionRoute);

const dailyReportsRoute = require('./routes/dailyreports');
app.use('/api/daily-reports', dailyReportsRoute.default || dailyReportsRoute);

const orgRoute = require('./routes/org');
app.use('/api/org', orgRoute.default || orgRoute);

const vaultRoute = require('./routes/vault');
app.use('/api/vault', vaultRoute.default || vaultRoute);

const recruitmentRoute = require('./routes/recruitment');
app.use('/api/recruitment', recruitmentRoute.default || recruitmentRoute);

const performanceRoute = require('./routes/performance');
app.use('/api/performance', performanceRoute.default || performanceRoute);

const engagementRoute = require('./routes/engagement');
app.use('/api/engagement', engagementRoute.default || engagementRoute);

const trainingRoute = require('./routes/training');
app.use('/api/training', trainingRoute.default || trainingRoute);

const budgetRoute = require('./routes/budget');
app.use('/api/budget', budgetRoute.default || budgetRoute);

const payrollRoute = require('./routes/payroll');
app.use('/api/payroll', payrollRoute);

const complianceRoute = require('./routes/compliance');
app.use('/api/compliance', complianceRoute.default || complianceRoute);

const exitRoute = require('./routes/exit');
app.use('/api/exit', exitRoute.default || exitRoute);

const policiesRoute = require('./routes/policies');
app.use('/api/policies', policiesRoute.default || policiesRoute);

const auditsRoute = require('./routes/audits');
app.use('/api/audits', auditsRoute.default || auditsRoute);

const approvalMatrixRoute = require('./routes/approvalMatrix');
app.use('/api/approval-matrix', approvalMatrixRoute.default || approvalMatrixRoute);

const observationsRoute = require('./routes/observations');
app.use('/api/observations', observationsRoute.default || observationsRoute);

const actionClosuresRoute = require('./routes/actionClosures');
app.use('/api/action-closures', actionClosuresRoute.default || actionClosuresRoute);

const probationRoute = require('./routes/probation');
app.use('/api/probation', probationRoute.default || probationRoute);
app.use('/api/confirmation', probationRoute.default || probationRoute);

const transfersRoute = require('./routes/transfers');
app.use('/api/transfers', transfersRoute.default || transfersRoute);
app.use('/api/department-transfers', transfersRoute.default || transfersRoute);

const promotionsRoute = require('./routes/promotions');
app.use('/api/promotions', promotionsRoute.default || promotionsRoute);

const gradesRoute = require('./routes/grades');
app.use('/api/grades', gradesRoute.default || gradesRoute);

const salaryRevisionsRoute = require('./routes/salaryRevisions');
app.use('/api/salary-revisions', salaryRevisionsRoute.default || salaryRevisionsRoute);

const demoRoute = require('./routes/demo');
app.use('/api/demo', demoRoute.default || demoRoute);

// Dedicated Health Check Endpoint to trace DB/API connection health accurately
app.get('/api/health', async (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    try {
      await connectDB();
    } catch (e) {}
  }
  const status = mongoose.connection.readyState === 1 ? 'live' : 'fallback';
  res.setHeader('X-Data-Source', status);
  res.setHeader('Access-Control-Expose-Headers', 'X-Data-Source');
  // ?strict=1 is for uptime monitors: 503 when the database is unreachable. The app itself always gets 200.
  return res.status(req.query.strict && mongoose.connection.readyState !== 1 ? 503 : 200).json({
    status: 'ok',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    dataSource: status,
    demo: (mongoose.connection.name || '').endsWith('_demo'), // preview runs on the demo database
    dbName: mongoose.connection.readyState === 1 ? mongoose.connection.name : null,
    environment: process.env.VERCEL_ENV || 'local',
    demoSeed: connectDB.getDemoSeedStatus ? connectDB.getDemoSeedStatus() : null,
    // Which settings are present (never their values), so a deployment's configuration can be checked from outside.
    config: Object.fromEntries(['MONGODB_URI', 'JWT_SECRET', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'DEMO_HR_PASSWORD', 'DEMO_EMPLOYEE_PASSWORD']
      .map(k => [k, !!process.env[k]])),
    readyState: mongoose.connection.readyState,
    error: connectDB.getLastError ? connectDB.getLastError() : undefined,
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Unknown API paths answer in JSON, not with an HTML error page
app.use('/api', (req, res) => res.status(404).json({ message: 'Not found' }));

// Serve static assets in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../frontend/dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.resolve(__dirname, '../frontend', 'dist', 'index.html'));
  });
}

// Unified Global Error Handling Middleware for DB Connection Failures & Fallback Behavior
// One log line per server error, searchable by errorId. Never logs the body, query string, headers or tokens.
const logServerError = (req, err, status) => {
  const errorId = require('crypto').randomBytes(4).toString('hex');
  const where = String(err.stack || '').split('\n').find(l => l.includes('/backend/') && !l.includes('node_modules')) || '';
  console.error(JSON.stringify({ level: 'error', errorId, status, method: req.method, path: req.path, user: req.user?.id || null,
    error: err.name || 'Error', message: String(err.message || '').slice(0, 300), at: where.trim().slice(0, 200), time: new Date().toISOString() }));
  return errorId;
};

app.use((err, req, res, next) => {
  // Pass through E11000 duplicate key error and business/status errors (e.g. 400, 401, 404, 409)
  if (err.code === 11000 || (err.status && err.status < 500) || err.name === 'ValidationError' || err.name === 'CastError' || err.name === 'MulterError') {
    const statusCode = err.status || (err.code === 11000 ? 409 : (err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 400));
    return res.status(statusCode).json({
      message: err.message,
      ...(err.activeShift ? { activeShift: err.activeShift } : {})
    });
  }

  const isDBDisconnected = mongoose.connection.readyState !== 1;
  const isDBError = err.name === 'MongoNetworkError' || 
                    err.name === 'MongoServerSelectionError' || 
                    (err.name === 'MongooseError' && err.message && err.message.includes('buffering timed out')) ||
                    (err.message && (
                      err.message.includes('Topology is closed') ||
                      err.message.includes('server selection error') ||
                      (isDBDisconnected && err.message.includes('connection'))
                    ));

  if (isDBDisconnected || isDBError) {
    logServerError(req, err, 503);
    res.setHeader('X-Data-Source', 'fallback');
    res.setHeader('Access-Control-Expose-Headers', 'X-Data-Source');

    return res.status(503).json({
      message: req.originalUrl && req.originalUrl.startsWith('/api/auth')
        ? 'Authentication service temporarily unavailable, please retry'
        : 'Service temporarily unavailable, please retry',
      _degraded: true
    });
  }

  const status = err.status || 500;
  const errorId = logServerError(req, err, status);
  // Internal error text can reveal code or data, so the user gets a reference instead.
  res.status(status).json({ message: `Something went wrong on our side. Please try again; if it keeps happening, quote error ID ${errorId}.`, errorId });
});

const PORT = process.env.PORT || 5001;

if (process.env.NODE_ENV !== 'production' && require.main === module) {
  server.listen(PORT, () => {
    console.log(`Server running in dev mode on port ${PORT}`);
  });
}

module.exports = app;