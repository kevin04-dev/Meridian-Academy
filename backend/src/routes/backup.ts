import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import {
  asyncHandler,
  getPagination,
  ok,
  paginated,
  param,
  parse,
} from "../lib/http.js";
import { badRequest, forbidden } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";
import {
  BACKUP_ROOT,
  createBackup,
  pruneOldBackups,
  restoreBackup,
  verifyBackup,
} from "../lib/backup.js";

/**
 * Administrative backup and recovery. Every operation is audited; restoration
 * additionally requires an explicit confirmation string.
 */

const router = Router();
router.use(authenticate);
const ADMIN_ONLY = requirePermission("admin.system");

router.get(
  "/",
  ADMIN_ONLY,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const [data, total] = await Promise.all([
      prisma.backupRecord.findMany({
        skip,
        take,
        orderBy: { startedAt: "desc" },
        include: { createdBy: { select: { name: true } } },
      }),
      prisma.backupRecord.count(),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/",
  ADMIN_ONLY,
  asyncHandler(async (req, res) => {
    const record = await createBackup("MANUAL", req.user!.id);
    await audit(req, {
      action: "BACKUP_CREATED",
      entityType: "BackupRecord",
      entityId: record.id,
      metadata: { sizeBytes: record.sizeBytes, status: record.status },
    });
    ok(res, record, 201);
  }),
);

router.post(
  "/:id/verify",
  ADMIN_ONLY,
  asyncHandler(async (req, res) => {
    const record = await verifyBackup(param(req, "id"));
    await audit(req, {
      action: "BACKUP_VERIFIED",
      entityType: "BackupRecord",
      entityId: record.id,
      metadata: { status: record.status },
    });
    ok(res, record);
  }),
);

router.post(
  "/:id/restore",
  ADMIN_ONLY,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ confirmation: z.string() }), req.body);
    const result = await restoreBackup(param(req, "id"), body.confirmation);
    await audit(req, {
      action: "BACKUP_RESTORED",
      entityType: "BackupRecord",
      entityId: param(req, "id"),
      metadata: { restored: result.restored, tables: result.tables },
    });
    ok(res, result);
  }),
);

router.get(
  "/:id/download",
  ADMIN_ONLY,
  asyncHandler(async (req, res) => {
    const record = await prisma.backupRecord.findUnique({
      where: { id: param(req, "id") },
    });
    if (!record || record.status === "RUNNING")
      throw badRequest("Backup is not ready");
    const fullPath = path.join(BACKUP_ROOT, record.fileName);
    if (!fs.existsSync(fullPath)) throw badRequest("Backup file is missing");

    await audit(req, {
      action: "BACKUP_DOWNLOADED",
      entityType: "BackupRecord",
      entityId: record.id,
    });
    res.download(fullPath, record.fileName);
  }),
);

router.post(
  "/prune",
  ADMIN_ONLY,
  asyncHandler(async (req, res) => {
    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    const removed = await pruneOldBackups(settings?.backupRetentionDays ?? 30);
    await audit(req, {
      action: "BACKUPS_PRUNED",
      entityType: "BackupRecord",
      metadata: { removed },
    });
    ok(res, { removed });
  }),
);

export default router;
