import { Router } from "express";
import { z } from "zod";
import { asyncHandler, ok, parse } from "../lib/http.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";
import { jobNames, runAllJobs, runJob } from "../lib/automation.js";
import { getSchedulerStatus, setSchedulerEnabled } from "../lib/scheduler.js";

/**
 * Workflow automation controls. Jobs are idempotent, so running them manually
 * from this screen is safe even when the background scheduler is enabled.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("communication.view");
const MANAGE = requirePermission("admin.system");

router.get(
  "/jobs",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(res, { jobs: jobNames(), scheduler: getSchedulerStatus() });
  }),
);

router.post(
  "/jobs/:name/run",
  MANAGE,
  asyncHandler(async (req, res) => {
    const result = await runJob(String(req.params.name));
    await audit(req, {
      action: "AUTOMATION_JOB_RUN",
      entityType: "Automation",
      entityId: String(req.params.name),
      metadata: { ...result },
    });
    ok(res, result);
  }),
);

router.post(
  "/jobs/run-all",
  MANAGE,
  asyncHandler(async (req, res) => {
    const results = await runAllJobs();
    await audit(req, {
      action: "AUTOMATION_RUN_ALL",
      entityType: "Automation",
      metadata: { jobs: results.length },
    });
    ok(res, results);
  }),
);

router.patch(
  "/scheduler",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ enabled: z.boolean() }), req.body);
    setSchedulerEnabled(body.enabled);
    await audit(req, {
      action: body.enabled ? "SCHEDULER_ENABLED" : "SCHEDULER_DISABLED",
      entityType: "Automation",
    });
    ok(res, getSchedulerStatus());
  }),
);

export default router;
