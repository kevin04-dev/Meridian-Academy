import {
  Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import {
  asyncHandler,
  getPagination,
  ok,
  paginated,
  parse,
  param,
  queryString,
} from "../lib/http.js";
import { audit } from "../lib/audit.js";
import { badRequest } from "../lib/errors.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { allowRoles, allowSystemAdmin, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

// ---------------------------------------------------------------- Settings
router.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    const settings = await prisma.schoolSettings.upsert({
      where: { id: "singleton" },
      update: {},
      create: { id: "singleton" },
    });
    ok(res, settings);
  }),
);

router.patch(
  "/settings",
  allowRoles("ADMINISTRATOR"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        schoolName: z.string().min(2).optional(),
        schoolMotto: z.string().nullable().optional(),
        schoolAddress: z.string().nullable().optional(),
        schoolPhone: z.string().nullable().optional(),
        schoolEmail: z.string().email().nullable().optional(),
        logoUrl: z.string().nullable().optional(),
        currentAcademicYearId: z.string().nullable().optional(),
        currentTermId: z.string().nullable().optional(),
        lessonDurationMinutes: z.number().int().min(20).max(120).optional(),
        schoolStartTime: z.string().optional(),
        schoolEndTime: z.string().optional(),
        breakStartTime: z.string().optional(),
        breakEndTime: z.string().optional(),
        libraryLoanDays: z.number().int().min(1).max(90).optional(),
        libraryMaxActiveLoans: z.number().int().min(1).max(20).optional(),
        libraryMaxRenewals: z.number().int().min(0).max(10).optional(),
        libraryFinePerDay: z.number().min(0).optional(),
        libraryFineEnabled: z.boolean().optional(),
        allowApplicationsToClosedVacancies: z.boolean().optional(),
      }),
      req.body,
    );
    const settings = await prisma.schoolSettings.upsert({
      where: { id: "singleton" },
      update: body,
      create: { id: "singleton", ...body },
    });
    await audit(req, {
      action: "SETTINGS_UPDATED",
      entityType: "SchoolSettings",
      entityId: "singleton",
      metadata: body,
    });
    ok(res, settings);
  }),
);

// ---------------------------------------------------------------- Audit logs
router.get(
  "/audit-logs",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const where = {
      ...(req.query.action ? { action: queryString(req, 'action') } : {}),
      ...(req.query.entityType
        ? { entityType: queryString(req, 'entityType') }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: "insensitive" as const } },
              {
                entityType: { contains: search, mode: "insensitive" as const },
              },
              {
                actor: {
                  name: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: { actor: { select: { name: true, role: true, email: true } } },
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

// ---------------------------------------------------------------- System health
router.get(
  "/health",
  allowRoles("ADMINISTRATOR", "SUPER_ADMINISTRATOR"),
  asyncHandler(async (_req, res) => {
    let dbOk = true;
    let dbLatency = 0;
    try {
      const start = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      dbLatency = Date.now() - start;
    } catch {
      dbOk = false;
    }
    const [users, students, staff, books, loans, applications] =
      await Promise.all([
        prisma.user.count(),
        prisma.student.count(),
        prisma.staff.count(),
        prisma.libraryBook.count(),
        prisma.libraryLoan.count(),
        prisma.jobApplication.count(),
      ]);
    const recentErrors = await prisma.auditLog.count({
      where: {
        action: { contains: "FAILED" },
        createdAt: { gte: new Date(Date.now() - 86400000) },
      },
    });
    ok(res, {
      status: dbOk ? "healthy" : "degraded",
      database: { connected: dbOk, latencyMs: dbLatency },
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      counts: { users, students, staff, books, loans, applications },
      recentErrors,
      timestamp: new Date(),
    });
  }),
);

// ---------------------------------------------------------------- Permissions
router.get(
  "/permissions",
  allowRoles("ADMINISTRATOR"),
  asyncHandler(async (_req, res) => {
    const permissions = await prisma.permission.findMany({
      include: { rolePermissions: true },
      orderBy: { key: "asc" },
    });
    ok(res, permissions);
  }),
);

/**
 * The effective permission picture: the catalogue, which roles hold each key by
 * default, and every override currently in force. Reading is open to the
 * institution administrator; changing it is not.
 */
router.get(
  "/permissions/matrix",
  allowRoles("ADMINISTRATOR"),
  asyncHandler(async (_req, res) => {
    const [roleOverrides, userOverrides] = await Promise.all([
      prisma.rolePermission.findMany({
        include: { permission: { select: { key: true } } },
      }),
      prisma.userPermission.findMany({
        include: {
          permission: { select: { key: true } },
          user: { select: { id: true, name: true, email: true, role: true } },
        },
      }),
    ]);
    const defaults: Record<string, readonly string[]> = PERMISSIONS;
    ok(res, {
      defaults,
      roleOverrides: roleOverrides.map((o) => ({
        id: o.id,
        role: o.role,
        permission: o.permission.key,
        allowed: o.allowed,
      })),
      userOverrides: userOverrides.map((o) => ({
        id: o.id,
        userId: o.userId,
        user: o.user,
        permission: o.permission.key,
        allowed: o.allowed,
        grantedById: o.grantedById,
        createdAt: o.createdAt,
      })),
      note: "A user override beats a role override, which beats the role default. The admin.accounts permission can never be granted by an override.",
    });
  }),
);

/**
 * Sets a role's access to one permission.
 *
 * The system administrator only. `admin.accounts` is explicitly non-grantable:
 * without that one restriction, whoever holds this endpoint could hand account
 * management to an ordinary administrator and defeat the split entirely.
 */
router.put(
  "/permissions/roles/:role",
  allowSystemAdmin(),
  asyncHandler(async (req, res) => {
    const role = parse(
      z.enum([
        "SUPER_ADMINISTRATOR",
        "ADMINISTRATOR",
        "PRINCIPAL",
        "DEPUTY_PRINCIPAL",
        "ACADEMIC_HOD",
        "DEPARTMENT_HOD",
        "SENIOR_TEACHER",
        "CLASS_TEACHER",
        "TEACHER",
        "GAMES_TEACHER",
        "LIBRARIAN",
        "ADMISSION_OFFICER",
        "BURSAR",
        "TRANSPORT_MANAGER",
        "HR_MANAGER",
        "STOREKEEPER",
        "NON_TEACHING_STAFF",
        "STUDENT",
        "PARENT",
      ]),
      req.params.role,
    );
    const body = parse(
      z.object({
        permission: z.string(),
        allowed: z.boolean(),
      }),
      req.body,
    );
    if (body.permission === "admin.accounts" && body.allowed) {
      throw badRequest(
        "admin.accounts belongs to the system administrator alone and cannot be granted",
      );
    }
    if (!(body.permission in PERMISSIONS)) {
      throw badRequest(`Unknown permission "${body.permission}"`);
    }

    const permission = await prisma.permission.upsert({
      where: { key: body.permission },
      update: {},
      create: { key: body.permission, description: permissionLabel(body.permission) },
    });
    const override = await prisma.rolePermission.upsert({
      where: {
        role_permissionId: { role, permissionId: permission.id },
      },
      update: { allowed: body.allowed },
      create: { role, permissionId: permission.id, allowed: body.allowed },
    });
    await audit(req, {
      action: "ROLE_PERMISSION_CHANGED",
      entityType: "RolePermission",
      entityId: override.id,
      metadata: { role, permission: body.permission, allowed: body.allowed },
    });
    ok(res, override);
  }),
);

/** Removes a role override so the built-in default applies again. */
router.delete(
  "/permissions/roles/:role/:permission",
  allowSystemAdmin(),
  asyncHandler(async (req, res) => {
    const permission = await prisma.permission.findUnique({
      where: { key: param(req, "permission") },
    });
    if (permission) {
      await prisma.rolePermission.deleteMany({
        where: { role: param(req, "role") as never, permissionId: permission.id },
      });
    }
    await audit(req, {
      action: "ROLE_PERMISSION_RESET",
      entityType: "RolePermission",
      metadata: { role: param(req, "role"), permission: param(req, "permission") },
    });
    ok(res, { success: true });
  }),
);

/** Grants or denies one permission to one account. System administrator only. */
router.put(
  "/permissions/users/:userId",
  allowSystemAdmin(),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ permission: z.string(), allowed: z.boolean() }),
      req.body,
    );
    if (body.permission === "admin.accounts" && body.allowed) {
      throw badRequest(
        "admin.accounts belongs to the system administrator alone and cannot be granted",
      );
    }
    if (!(body.permission in PERMISSIONS)) {
      throw badRequest(`Unknown permission "${body.permission}"`);
    }
    const target = await prisma.user.findUnique({
      where: { id: param(req, "userId") },
      select: { id: true, role: true },
    });
    if (!target) throw badRequest("User not found");

    const permission = await prisma.permission.upsert({
      where: { key: body.permission },
      update: {},
      create: { key: body.permission, description: permissionLabel(body.permission) },
    });
    const override = await prisma.userPermission.upsert({
      where: {
        userId_permissionId: {
          userId: target.id,
          permissionId: permission.id,
        },
      },
      update: { allowed: body.allowed, grantedById: req.user!.id },
      create: {
        userId: target.id,
        permissionId: permission.id,
        allowed: body.allowed,
        grantedById: req.user!.id,
      },
    });
    await audit(req, {
      action: "USER_PERMISSION_CHANGED",
      entityType: "UserPermission",
      entityId: override.id,
      metadata: {
        userId: target.id,
        permission: body.permission,
        allowed: body.allowed,
      },
    });
    ok(res, override);
  }),
);

router.delete(
  "/permissions/users/:userId/:permission",
  allowSystemAdmin(),
  asyncHandler(async (req, res) => {
    const permission = await prisma.permission.findUnique({
      where: { key: param(req, "permission") },
    });
    if (permission) {
      await prisma.userPermission.deleteMany({
        where: { userId: param(req, "userId"), permissionId: permission.id },
      });
    }
    await audit(req, {
      action: "USER_PERMISSION_RESET",
      entityType: "UserPermission",
      metadata: {
        userId: param(req, "userId"),
        permission: param(req, "permission"),
      },
    });
    ok(res, { success: true });
  }),
);

function permissionLabel(key: string) {
  const [module, action] = key.split(".");
  return `${action} access to ${module}`;
}

export default router;
