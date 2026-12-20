import {
  Router } from "express";
import bcrypt from "bcryptjs";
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
import { badRequest, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, allowSystemAdmin, authenticate, type Role } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

/**
 * Account and permission management belongs to the system administrator alone.
 *
 * Reading the directory is allowed to the institution's leadership so they can
 * look someone up; every write is restricted to the system administrator so an
 * administrator cannot elevate themselves or anyone else.
 */
const SYSTEM = allowSystemAdmin();
const DIRECTORY_READ = allowRoles("ADMINISTRATOR", "PRINCIPAL", "HR_MANAGER");

const roleEnum = z.enum([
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
]);

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  username: z.string().min(3).optional(),
  password: z.string().min(8),
  role: roleEnum,
  phone: z.string().optional(),
  extraRoles: z
    .array(z.object({ role: roleEnum, scopeId: z.string().optional() }))
    .optional(),
});

const updateUserSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional(),
  username: z.string().min(3).nullable().optional(),
  phone: z.string().nullable().optional(),
  role: roleEnum.optional(),
  isActive: z.boolean().optional(),
});

const resetPasswordSchema = z.object({ password: z.string().min(8) });

router.get(
  "/",
  DIRECTORY_READ,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const role = req.query.role ? queryString(req, 'role') : undefined;
    const isActive =
      req.query.isActive === undefined
        ? undefined
        : req.query.isActive === "true";

    const where = {
      ...(role ? { role: role as Role } : {}),
      ...(isActive === undefined ? {} : { isActive }),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { email: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          email: true,
          username: true,
          role: true,
          isActive: true,
          phone: true,
          lastLoginAt: true,
          createdAt: true,
          extraRoles: { select: { role: true, scopeId: true } },
          staff: { select: { staffNumber: true, jobTitle: true } },
          student: {
            select: {
              admissionNumber: true,
              class: { select: { name: true } },
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  DIRECTORY_READ,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: param(req, 'id') },
      select: {
        id: true,
        name: true,
        email: true,
        username: true,
        role: true,
        isActive: true,
        phone: true,
        lastLoginAt: true,
        createdAt: true,
        mustChangePassword: true,
        extraRoles: { select: { id: true, role: true, scopeId: true } },
        staff: {
          select: {
            id: true,
            staffNumber: true,
            jobTitle: true,
            departments: {
              select: { department: { select: { id: true, name: true } } },
            },
          },
        },
        student: {
          select: {
            id: true,
            admissionNumber: true,
            class: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!user) throw notFound("User not found");
    ok(res, user);
  }),
);

router.post(
  "/",
  SYSTEM,
  asyncHandler(async (req, res) => {
    const body = parse(createUserSchema, req.body);
    const passwordHash = await bcrypt.hash(body.password, 12);
    const user = await prisma.user.create({
      data: {
        name: body.name,
        email: body.email.toLowerCase(),
        username: body.username,
        passwordHash,
        role: body.role,
        phone: body.phone,
        mustChangePassword: true,
        extraRoles: body.extraRoles?.length
          ? {
              create: body.extraRoles.map((r) => ({
                role: r.role,
                scopeId: r.scopeId,
              })),
            }
          : undefined,
      },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });
    await audit(req, {
      action: "USER_CREATED",
      entityType: "User",
      entityId: user.id,
      metadata: { role: user.role },
    });
    ok(res, user, 201);
  }),
);

router.patch(
  "/:id",
  SYSTEM,
  asyncHandler(async (req, res) => {
    const body = parse(updateUserSchema, req.body);
    const user = await prisma.user.update({
      where: { id: param(req, 'id') },
      data: { ...body, email: body.email?.toLowerCase() },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });
    await audit(req, {
      action: "USER_UPDATED",
      entityType: "User",
      entityId: user.id,
      metadata: body,
    });
    ok(res, user);
  }),
);

router.post(
  "/:id/activate",
  SYSTEM,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.update({
      where: { id: param(req, 'id') },
      data: { isActive: true, failedLoginAttempts: 0, lockedUntil: null },
    });
    await audit(req, {
      action: "USER_ACTIVATED",
      entityType: "User",
      entityId: user.id,
    });
    ok(res, { id: user.id, isActive: user.isActive });
  }),
);

router.post(
  "/:id/deactivate",
  SYSTEM,
  asyncHandler(async (req, res) => {
    if (param(req, 'id') === req.user!.id)
      throw badRequest("You cannot deactivate your own account");
    const target = await prisma.user.findUnique({
      where: { id: param(req, 'id') },
      select: { role: true },
    });
    if (target?.role === "SUPER_ADMINISTRATOR") {
      throw badRequest(
        "A system administrator account cannot be deactivated. Change its role first.",
      );
    }
    const user = await prisma.user.update({
      where: { id: param(req, 'id') },
      data: { isActive: false },
    });
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit(req, {
      action: "USER_DEACTIVATED",
      entityType: "User",
      entityId: user.id,
    });
    ok(res, { id: user.id, isActive: user.isActive });
  }),
);

router.post(
  "/:id/reset-password",
  SYSTEM,
  asyncHandler(async (req, res) => {
    const { password } = parse(resetPasswordSchema, req.body);
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.update({
      where: { id: param(req, 'id') },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await prisma.refreshToken.updateMany({
      where: { userId: param(req, 'id'), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit(req, {
      action: "USER_PASSWORD_RESET_BY_ADMIN",
      entityType: "User",
      entityId: param(req, 'id'),
    });
    ok(res, { success: true });
  }),
);

router.post(
  "/:id/roles",
  SYSTEM,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ role: roleEnum, scopeId: z.string().optional() }),
      req.body,
    );
    // The system role is a single, deliberate assignment made by changing the
    // primary role — it is never stacked on as an extra.
    if (body.role === "SUPER_ADMINISTRATOR") {
      throw badRequest(
        "The system administrator role cannot be added as an extra role",
      );
    }
    const created = await prisma.userRole.create({
      data: { userId: param(req, 'id'), role: body.role, scopeId: body.scopeId },
    });
    await audit(req, {
      action: "USER_ROLE_GRANTED",
      entityType: "User",
      entityId: param(req, 'id'),
      metadata: body,
    });
    ok(res, created, 201);
  }),
);

router.delete(
  "/:id/roles/:roleId",
  SYSTEM,
  asyncHandler(async (req, res) => {
    await prisma.userRole.delete({ where: { id: param(req, 'roleId') } });
    await audit(req, {
      action: "USER_ROLE_REVOKED",
      entityType: "User",
      entityId: param(req, 'id'),
      metadata: { roleId: param(req, 'roleId') },
    });
    ok(res, { success: true });
  }),
);

router.get(
  "/:id/activity",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const data = await prisma.auditLog.findMany({
      where: { actorId: param(req, 'id') },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    ok(res, data);
  }),
);

export default router;
