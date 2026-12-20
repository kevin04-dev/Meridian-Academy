import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env, isProd } from './config/env.js';
import { prisma } from './config/prisma.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { ensureDir, UPLOAD_ROOT } from './lib/storage.js';
import { startScheduler, stopScheduler } from './lib/scheduler.js';

import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import academicRoutes from './routes/academics.js';
import studentRoutes from './routes/students.js';
import staffRoutes from './routes/staff.js';
import attendanceRoutes from './routes/attendance.js';
import examinationRoutes from './routes/examinations.js';
import timetableRoutes from './routes/timetables.js';
import academicOversightRoutes from './routes/academic.js';
import libraryRoutes from './routes/library.js';
import digitalLibraryRoutes from './routes/digitalLibrary.js';
import financeRoutes from './routes/finance.js';
import disciplineRoutes from './routes/discipline.js';
import sportsRoutes from './routes/sports.js';
import communicationRoutes from './routes/communications.js';
import staffOpsRoutes from './routes/staffOps.js';
import careersRoutes from './routes/careers.js';
import recruitmentRoutes from './routes/recruitment.js';
import dashboardRoutes from './routes/dashboard.js';
import reportRoutes from './routes/reports.js';
import adminRoutes from './routes/admin.js';
import parentPortalRoutes from './routes/parentPortal.js';
import parentAdminRoutes from './routes/parents.js';
import admissionsRoutes, { publicAdmissionRouter } from './routes/admissions.js';
import mpesaRoutes, { mpesaCallbackRouter } from './routes/mpesa.js';
import financeAdvancedRoutes from './routes/financeAdvanced.js';
import analyticsRoutes from './routes/analytics.js';
import examAdvancedRoutes from './routes/examAdvanced.js';
import reportDocumentRoutes from './routes/reportDocuments.js';
import staffPerformanceRoutes from './routes/staffPerformance.js';
import communicationsCentreRoutes from './routes/communicationsCentre.js';
import automationRoutes from './routes/automation.js';
import searchRoutes from './routes/search.js';
import transportRoutes from './routes/transport.js';
import boardingRoutes from './routes/boarding.js';
import inventoryRoutes from './routes/inventory.js';
import procurementRoutes from './routes/procurement.js';
import healthRoutes from './routes/health.js';
import payrollRoutes from './routes/payroll.js';
import alumniRoutes from './routes/alumni.js';
import documentRoutes from './routes/documents.js';
import visitorRoutes from './routes/visitors.js';
import complaintRoutes from './routes/complaints.js';
import backupRoutes from './routes/backup.js';
import reportsExtendedRoutes from './routes/reportsExtended.js';
import docsRoutes from './routes/docs.js';
import assignmentRoutes from './routes/assignments.js';
import { requestLogger } from './middleware/requestLog.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'same-site' },
    contentSecurityPolicy: isProd ? undefined : false,
  }),
);
// In development the frontend is reachable as both localhost and 127.0.0.1,
// and Vite may pick a different port if 5173 is taken. Allow those variants so
// a developer opening either address is never blocked by CORS.
const allowedOrigins = new Set(env.FRONTEND_ORIGIN.split(',').map((o) => o.trim()));
if (!isProd) {
  for (const origin of [...allowedOrigins]) {
    allowedOrigins.add(origin.replace('://localhost', '://127.0.0.1'));
    allowedOrigins.add(origin.replace('://127.0.0.1', '://localhost'));
  }
  // Cover Vite's fallback ports.
  for (const port of [5173, 5174, 5175]) {
    allowedOrigins.add(`http://localhost:${port}`);
    allowedOrigins.add(`http://127.0.0.1:${port}`);
  }
}

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin or non-browser requests (curl, health checks) have no Origin.
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  }),
);
app.use(requestLogger);
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));

// Ensure private upload storage exists.
ensureDir(UPLOAD_ROOT);

// A dashboard fires many parallel queries, so the general API limit is generous.
// It exists to stop abuse, not to throttle normal use.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: isProd ? 1200 : 10000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === 'OPTIONS',
  message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' } },
});

// Only failed sign-in attempts count toward the auth limit, so a legitimate
// user signing in repeatedly is never locked out.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: isProd ? 30 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Try again later.' } },
});

const publicLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many submissions. Try again later.' } },
});

// API reference is public: it documents endpoints but exposes no data.
app.use('/api/docs', docsRoutes);

// Opening the API in a browser should confirm it is running rather than 404.
app.get('/', (_req, res) => {
  res.type('html').send(
    `<!doctype html><html><head><meta charset="utf-8"><title>Meridian Academy API</title></head>` +
      `<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:4rem auto;line-height:1.6">` +
      `<h1>Meridian Academy API</h1>` +
      `<p>The API is running. This port serves JSON, not the user interface.</p>` +
      `<ul>` +
      `<li><a href="/api/health">Health check</a></li>` +
      `<li><a href="/api/docs">API reference</a></li>` +
      `</ul>` +
      `<p>Open the app itself at <a href="${env.FRONTEND_ORIGIN.split(',')[0].trim()}">${env.FRONTEND_ORIGIN.split(',')[0].trim()}</a> ` +
      `(run <code>npm run dev</code> in <code>frontend</code>).</p>` +
      `</body></html>`,
  );
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'meridian-academy-api',
    version: '1.1.0',
    apiVersion: 1,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/careers', publicLimiter, careersRoutes);

// Public, rate-limited endpoints that work without a session.
app.use('/api/admissions/public', publicLimiter, publicAdmissionRouter());
// M-Pesa callbacks originate from Safaricom, not a browser, and are validated
// by a shared secret rather than a JWT.
app.use('/api/mpesa', mpesaCallbackRouter);
// Parent registration is public; the module guards every other route itself.
app.use('/api/parent', authLimiter, parentPortalRoutes);

app.use('/api', apiLimiter);
app.use('/api/users', userRoutes);
app.use('/api', academicRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/examinations', examinationRoutes);
app.use('/api/timetables', timetableRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/academic', academicOversightRoutes);
app.use('/api/library', libraryRoutes);
app.use('/api/digital-library', digitalLibraryRoutes);
app.use('/api', financeRoutes);
app.use('/api/discipline', disciplineRoutes);
app.use('/api/sports', sportsRoutes);
app.use('/api', communicationRoutes);
app.use('/api/staff-ops', staffOpsRoutes);
app.use('/api/recruitment', recruitmentRoutes);
app.use('/api/dashboard', dashboardRoutes);
// Document downloads must be registered before the generic report router,
// whose GET /:type would otherwise capture /reports/documents/*.
app.use('/api/reports/documents', reportDocumentRoutes());
// Extended reports are registered before the legacy /:type router, whose
// catch-all would otherwise swallow /reports/extended/*.
app.use('/api/reports', reportsExtendedRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);

// Extension modules
app.use('/api/admissions', admissionsRoutes);
app.use('/api/mpesa', mpesaRoutes);
app.use('/api/finance', financeAdvancedRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/analytics', examAdvancedRoutes);
app.use('/api/staff-performance', staffPerformanceRoutes);
app.use('/api/parents', parentAdminRoutes);
app.use('/api/communications', communicationsCentreRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/transport', transportRoutes);
app.use('/api/boarding', boardingRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/procurement', procurementRoutes);
app.use('/api/health-records', healthRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/alumni', alumniRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/visitors', visitorRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/backup', backupRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(env.PORT, () => {
  console.log(`Meridian Academy API listening on http://localhost:${env.PORT}`);
  console.log(`Environment: ${env.NODE_ENV}`);
  startScheduler();
});

/**
 * A busy port is the single most common local startup failure: an earlier
 * `npm run dev` is still running. Report that clearly instead of throwing an
 * unhandled 'error' event with a stack trace that says nothing useful.
 */
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `\n[meridian] Port ${env.PORT} is already in use.\n\n` +
        `  Another copy of the API is probably still running.\n` +
        `  Stop it, then run npm run dev again:\n\n` +
        `    Windows (PowerShell):\n` +
        `      Get-NetTCPConnection -LocalPort ${env.PORT} -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }\n\n` +
        `    macOS / Linux:\n` +
        `      lsof -ti:${env.PORT} | xargs kill -9\n\n` +
        `  Or use a different port by setting PORT in backend/.env.\n`,
    );
    process.exit(1);
  }

  if (err.code === 'EACCES') {
    console.error(
      `\n[meridian] Permission denied binding to port ${env.PORT}.\n` +
        `  Ports below 1024 require administrator rights. Set a higher PORT in backend/.env.\n`,
    );
    process.exit(1);
  }

  console.error('\n[meridian] The server failed to start:', err.message, '\n');
  process.exit(1);
});

async function shutdown(signal: string) {
  console.log(`\n${signal} received. Shutting down gracefully...`);
  stopScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

// An unexpected rejection must not take the process down silently mid-request.
process.on('unhandledRejection', (reason) => {
  console.error('[meridian] Unhandled promise rejection:', reason);
});

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

export default app;
