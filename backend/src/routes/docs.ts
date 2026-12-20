import { Router } from "express";
import { asyncHandler, ok } from "../lib/http.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";

/**
 * Machine-readable API reference. Served at /api/docs so integrators can
 * discover endpoints, their authentication requirements and permissions.
 */

const router = Router();

const PUBLIC = [
  { method: "GET", path: "/api/health", description: "Service health" },
  { method: "POST", path: "/api/auth/login", description: "Sign in" },
  { method: "POST", path: "/api/auth/refresh", description: "Rotate tokens" },
  {
    method: "POST",
    path: "/api/auth/forgot-password",
    description: "Request a reset",
  },
  {
    method: "GET",
    path: "/api/admissions/public/settings",
    description: "Admission portal settings",
  },
  {
    method: "POST",
    path: "/api/admissions/public/applications",
    description: "Submit an application",
  },
  {
    method: "POST",
    path: "/api/admissions/public/applications/status",
    description: "Track an application",
  },
  {
    method: "POST",
    path: "/api/parent/register",
    description: "Parent registration",
  },
  {
    method: "GET",
    path: "/api/careers/vacancies",
    description: "Public vacancies",
  },
  {
    method: "POST",
    path: "/api/careers/applications",
    description: "Job application",
  },
  {
    method: "POST",
    path: "/api/mpesa/callback",
    description: "M-Pesa callback (shared secret)",
  },
];

function group(
  prefix: string,
  permission: string,
  routes: [string, string, string][],
) {
  return routes.map(([method, path, description]) => ({
    method,
    path: `${prefix}${path}`,
    description,
    permission,
    auth: "Bearer access token",
  }));
}

const AUTHENTICATED = [
  ...group("/api/parent", "parent link enforced per student", [
    ["GET", "/session", "Session with linked children"],
    ["GET", "/children", "Linked children"],
    ["GET", "/children/:studentId/overview", "Child overview"],
    ["GET", "/children/:studentId/results", "Published results"],
    ["GET", "/children/:studentId/fees", "Fees and invoices"],
    ["GET", "/children/:studentId/receipts/:paymentId", "Receipt"],
    ["GET", "/children/:studentId/teachers", "Teachers"],
    ["GET", "/messages", "Conversations"],
    ["POST", "/messages", "Start a conversation"],
  ]),
  ...group("/api/admissions", "admissions.view", [
    ["GET", "/", "List applications"],
    ["GET", "/:id", "Application detail"],
    ["PATCH", "/:id/status", "Change status"],
    ["POST", "/:id/interviews", "Schedule an interview"],
    ["POST", "/:id/approve-to-student", "Enrol an approved applicant"],
  ]),
  ...group("/api/mpesa", "payments.initiate", [
    ["GET", "/config", "Integration status"],
    ["POST", "/stkpush", "Initiate an STK push"],
    ["GET", "/transactions", "Transaction list"],
    ["POST", "/transactions/:id/reconcile", "Reconcile with Daraja"],
  ]),
  ...group("/api/finance", "finance.view", [
    ["GET", "/invoices", "Invoices"],
    ["POST", "/invoices", "Issue an invoice"],
    ["POST", "/fee-structures/:id/bill", "Bill a structure"],
    ["GET", "/payments", "Payments"],
    ["POST", "/payments", "Record a payment"],
    ["POST", "/payments/:id/reverse", "Reverse a payment"],
    ["GET", "/analytics", "Financial analytics"],
    ["GET", "/students/:studentId/statement", "Student statement"],
    ["GET", "/arrears", "Arrears"],
    ["POST", "/arrears/remind", "Send reminders"],
  ]),
  ...group("/api/analytics", "analytics.view", [
    ["GET", "/overview", "Academic overview"],
    ["GET", "/risk", "Risk register"],
    ["GET", "/students/:studentId", "Student analysis"],
    ["POST", "/risk/recalculate", "Recalculate assessments"],
    ["GET", "/:id/ranking", "Ranking"],
    ["GET", "/:id/publication", "Publication readiness"],
    ["POST", "/:id/promote", "Promote students"],
  ]),
  ...group("/api/reports/documents", "student access checks", [
    ["GET", "/report-card/:studentId.pdf", "Report card PDF"],
    ["GET", "/transcript/:studentId.pdf", "Transcript PDF"],
    ["GET", "/id-card/:studentId.pdf", "Student ID card PDF"],
    ["GET", "/intervention-report.pdf", "Intervention report PDF"],
  ]),
  ...group("/api/assignments", "assignments.view / assignments.manage", [
    ["GET", "/", "Assignments"],
    ["GET", "/my", "A student's own assignments"],
    ["POST", "/", "Set an assignment"],
    ["POST", "/:id/submissions", "Submit work"],
    ["GET", "/:id/submissions", "Submission roster"],
    ["PATCH", "/submissions/:submissionId", "Mark a submission"],
  ]),
  ...group("/api/examinations/:examinationId/remarks", "exams.view / class teacher", [
    ["GET", "/", "Remarks for an examination"],
    ["PUT", "/:studentId", "Class teacher remark and conduct"],
    ["PUT", "/:studentId/principal", "Principal's remark"],
  ]),
  ...group("/api/communications", "communication.view", [
    ["GET", "/providers", "Provider status"],
    ["POST", "/send", "Bulk send"],
    ["GET", "/scheduled", "Scheduled messages"],
    ["POST", "/scheduled", "Schedule a message"],
    ["GET", "/logs", "Delivery log"],
    ["GET", "/templates", "Templates"],
  ]),
  ...group("/api/automation", "communication.view", [
    ["GET", "/jobs", "Automation jobs"],
    ["POST", "/jobs/:name/run", "Run a job"],
    ["PATCH", "/scheduler", "Enable or disable the scheduler"],
  ]),
  ...group("/api/search", "permission-aware", [
    ["GET", "/?q=", "Global search"],
  ]),
  ...group("/api/transport", "transport.view", [
    ["GET", "/vehicles", "Vehicles"],
    ["GET", "/routes", "Routes"],
    ["POST", "/allocations", "Allocate a student"],
    ["POST", "/attendance", "Record attendance"],
  ]),
  ...group("/api/boarding", "boarding.view", [
    ["GET", "/dormitories", "Dormitories"],
    ["GET", "/beds", "Beds"],
    ["POST", "/allocations", "Allocate a bed"],
    ["POST", "/movements", "Record movement"],
  ]),
  ...group("/api/inventory", "inventory.view", [
    ["GET", "/items", "Stock items"],
    ["POST", "/items/:id/movements", "Stock movement"],
    ["GET", "/assets", "Assets"],
    ["GET", "/reorder-alerts", "Reorder alerts"],
  ]),
  ...group("/api/procurement", "procurement.view", [
    ["GET", "/requests", "Purchase requests"],
    ["POST", "/requests/:id/decision", "Approve or reject"],
    ["POST", "/quotations/:id/award", "Award a quotation"],
    ["POST", "/orders/:id/receive", "Receive goods"],
  ]),
  ...group("/api/health-records", "health.view", [
    ["GET", "/", "Health register"],
    ["POST", "/", "Record an incident"],
    ["GET", "/students/:studentId/profile", "Health profile"],
  ]),
  ...group("/api/payroll", "payroll.view", [
    ["GET", "/structures", "Salary structures"],
    ["POST", "/runs", "Create a run"],
    ["POST", "/runs/:id/approve", "Approve"],
    ["POST", "/runs/:id/pay", "Mark paid"],
  ]),
  ...group("/api/alumni", "alumni.view", [
    ["GET", "/", "Alumni registry"],
    ["POST", "/graduate", "Graduate a class"],
    ["GET", "/events", "Events"],
    ["GET", "/contributions", "Contributions"],
  ]),
  ...group("/api/documents", "documents.view", [
    ["GET", "/", "Documents"],
    ["POST", "/", "Upload"],
    ["POST", "/:id/versions", "New version"],
    ["GET", "/:id/download", "Download"],
  ]),
  ...group("/api/visitors", "visitors.view", [
    ["GET", "/", "Visitor log"],
    ["POST", "/", "Register"],
    ["POST", "/:id/check-in", "Check in"],
    ["POST", "/:id/check-out", "Check out"],
  ]),
  ...group("/api/complaints", "complaints.view", [
    ["GET", "/", "Complaints"],
    ["POST", "/", "Log a complaint"],
    ["PATCH", "/:id", "Assign or resolve"],
  ]),
  ...group("/api/reports", "reports.view", [
    ["GET", "/extended/catalogue", "Available reports"],
    ["GET", "/extended/:type?format=csv|xlsx", "Export a report"],
    ["GET", "/:type?format=csv", "Legacy CSV reports"],
  ]),
  ...group("/api/backup", "admin.system", [
    ["GET", "/", "Backup history"],
    ["POST", "/", "Create a backup"],
    ["POST", "/:id/verify", "Verify"],
    ["POST", "/:id/restore", "Restore (requires confirmation)"],
  ]),
];

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    ok(res, {
      service: "Meridian Academy API",
      version: "1.1.0",
      authentication: {
        scheme: "Bearer JWT",
        accessTokenTtl: "15 minutes",
        refresh: "POST /api/auth/refresh with a rotating refresh token",
      },
      conventions: {
        success:
          "{ data: ... } or { data: [], meta: { page, pageSize, total, totalPages } }",
        error: "{ error: { code, message, details? } }",
        statusCodes: {
          200: "OK",
          201: "Created",
          400: "Bad request",
          401: "Authentication required",
          403: "Forbidden",
          404: "Not found",
          409: "Conflict",
          422: "Validation failed",
          429: "Rate limited",
          500: "Server error",
        },
        pagination: "?page=1&pageSize=20 (max 200)",
        filtering: "?search=&status=&from=&to= where applicable",
      },
      permissions: PERMISSIONS,
      publicEndpoints: PUBLIC,
      endpoints: AUTHENTICATED,
    });
  }),
);

/** Permission catalogue for the admin console. */
router.get(
  "/permissions",
  authenticate,
  asyncHandler(async (req, res) => {
    ok(res, {
      catalogue: PERMISSIONS,
      note: "Overrides in RolePermission and UserPermission take precedence over these defaults.",
      viewer: req.user!.role,
    });
  }),
);

export default router;
