import { Router } from "express";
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
import { conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { kenyanPhone } from "../lib/validation.js";
import { authenticate, allowRoles } from "../middleware/auth.js";

/**
 * Parent account administration.
 *
 * Parents self-register, but the school keeps a register: who is linked to
 * which child, whether their details are current, and the ability to link an
 * additional child or suspend sign-in.
 */
const router = Router();
router.use(authenticate);

const VIEW = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "CLASS_TEACHER",
);
const MANAGE = allowRoles("ADMINISTRATOR", "ADMISSION_OFFICER");

router.get(
  "/stats",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [total, verified, parents] = await Promise.all([
      prisma.parent.count(),
      prisma.parent.count({ where: { isVerified: true } }),
      prisma.parent.findMany({
        select: { _count: { select: { children: true } } },
      }),
    ]);
    ok(res, {
      total,
      verified,
      linked: parents.filter((p) => p._count.children > 0).length,
      withoutChildren: parents.filter((p) => p._count.children === 0).length,
    });
  }),
);

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const where = search
      ? {
          OR: [
            { firstName: { contains: search, mode: "insensitive" as const } },
            { lastName: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search } },
            {
              user: {
                email: { contains: search, mode: "insensitive" as const },
              },
            },
            {
              children: {
                some: {
                  student: {
                    admissionNumber: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                },
              },
            },
          ],
        }
      : {};

    const [data, total] = await Promise.all([
      prisma.parent.findMany({
        where,
        skip,
        take,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        include: {
          user: {
            select: {
              id: true,
              email: true,
              isActive: true,
              lastLoginAt: true,
            },
          },
          children: {
            include: {
              student: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  admissionNumber: true,
                  status: true,
                  class: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      prisma.parent.count({ where }),
    ]);

    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const parent = await prisma.parent.findUnique({
      where: { id: param(req, "id") },
      include: {
        user: {
          select: { id: true, email: true, isActive: true, lastLoginAt: true },
        },
        children: {
          include: {
            student: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
                status: true,
                class: { select: { name: true } },
                feeAccount: {
                  select: { balance: true, totalBilled: true, totalPaid: true },
                },
              },
            },
          },
        },
      },
    });
    if (!parent) throw notFound("Parent not found");
    ok(res, parent);
  }),
);

/** Links an additional child to a parent account. */
router.post(
  "/:id/children",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        admissionNumber: z.string().min(3),
        relationship: z.string().default("Parent"),
        isPrimary: z.boolean().default(false),
      }),
      req.body,
    );
    const parentId = param(req, "id");
    const student = await prisma.student.findUnique({
      where: { admissionNumber: body.admissionNumber.trim().toUpperCase() },
      select: { id: true },
    });
    if (!student) throw notFound("No student matches that admission number");

    const existing = await prisma.parentStudent.findUnique({
      where: { parentId_studentId: { parentId, studentId: student.id } },
    });
    if (existing) throw conflict("This child is already linked to the parent");

    const link = await prisma.parentStudent.create({
      data: {
        parentId,
        studentId: student.id,
        relationship: body.relationship,
        isPrimary: body.isPrimary,
      },
    });
    await audit(req, {
      action: "PARENT_CHILD_LINKED",
      entityType: "ParentStudent",
      entityId: link.id,
      metadata: { parentId, studentId: student.id },
    });
    ok(res, link, 201);
  }),
);

router.delete(
  "/:id/children/:linkId",
  MANAGE,
  asyncHandler(async (req, res) => {
    const parentId = param(req, "id");
    const link = await prisma.parentStudent.findFirst({
      where: { id: param(req, "linkId"), parentId },
    });
    if (!link) throw notFound("Link not found");

    const remaining = await prisma.parentStudent.count({ where: { parentId } });
    if (remaining <= 1) {
      throw conflict("A parent account must stay linked to at least one child");
    }
    await prisma.parentStudent.delete({ where: { id: link.id } });
    await audit(req, {
      action: "PARENT_CHILD_UNLINKED",
      entityType: "ParentStudent",
      entityId: link.id,
    });
    ok(res, { success: true });
  }),
);

router.patch(
  "/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        phone: kenyanPhone.optional(),
        alternatePhone: kenyanPhone.optional(),
        occupation: z.string().nullable().optional(),
        address: z.string().nullable().optional(),
        isVerified: z.boolean().optional(),
      }),
      req.body,
    );
    const updated = await prisma.parent.update({
      where: { id: param(req, "id") },
      data: body,
    });
    await audit(req, {
      action: "PARENT_UPDATED",
      entityType: "Parent",
      entityId: updated.id,
      metadata: body,
    });
    ok(res, updated);
  }),
);

/** Enables or disables the parent's sign-in without deleting the record. */
router.patch(
  "/:id/account",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ isActive: z.boolean() }), req.body);
    const parent = await prisma.parent.findUnique({
      where: { id: param(req, "id") },
      select: { userId: true },
    });
    if (!parent) throw notFound("Parent not found");

    await prisma.user.update({
      where: { id: parent.userId },
      data: { isActive: body.isActive },
    });
    await audit(req, {
      action: body.isActive
        ? "PARENT_ACCOUNT_ENABLED"
        : "PARENT_ACCOUNT_DISABLED",
      entityType: "Parent",
      entityId: param(req, "id"),
    });
    ok(res, { success: true, isActive: body.isActive });
  }),
);

export default router;
