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
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

// Confidential student welfare records are restricted to these roles.
const DISCIPLINE_ROLES = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "CLASS_TEACHER",
  "SENIOR_TEACHER",
);

router.get(
  "/",
  DISCIPLINE_ROLES,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = req.query.status ? queryString(req, 'status') : undefined;
    const severity = req.query.severity
      ? queryString(req, 'severity')
      : undefined;

    const where = {
      ...(status ? { status: status as never } : {}),
      ...(severity ? { severity: severity as never } : {}),
      ...(!isAdmin(req) && req.user!.role === "CLASS_TEACHER"
        ? { student: { classId: { in: req.user!.classIds } } }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.disciplineCase.findMany({
        where,
        skip,
        take,
        orderBy: { occurredAt: "desc" },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              class: { select: { name: true } },
            },
          },
          reportedBy: { select: { name: true } },
          assignedTo: { select: { name: true } },
          _count: { select: { actions: true } },
        },
      }),
      prisma.disciplineCase.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  DISCIPLINE_ROLES,
  asyncHandler(async (req, res) => {
    const record = await prisma.disciplineCase.findUnique({
      where: { id: param(req, 'id') },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { name: true } },
          },
        },
        reportedBy: { select: { name: true } },
        assignedTo: { select: { name: true } },
        actions: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!record) throw notFound("Case not found");
    ok(res, record);
  }),
);

router.post(
  "/",
  DISCIPLINE_ROLES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        category: z.string().min(2),
        severity: z
          .enum(["MINOR", "MODERATE", "SERIOUS", "CRITICAL"])
          .default("MINOR"),
        description: z.string().min(10),
        occurredAt: z.coerce.date().optional(),
        assignedToId: z.string().optional(),
      }),
      req.body,
    );
    const record = await prisma.disciplineCase.create({
      data: { ...body, reportedById: req.user!.id },
      include: { student: { select: { firstName: true, lastName: true } } },
    });
    await audit(req, {
      action: "DISCIPLINE_CASE_CREATED",
      entityType: "DisciplineCase",
      entityId: record.id,
      metadata: { severity: body.severity },
    });
    ok(res, record, 201);
  }),
);

router.patch(
  "/:id",
  DISCIPLINE_ROLES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum([
            "OPEN",
            "UNDER_REVIEW",
            "AWAITING_ACTION",
            "RESOLVED",
            "CLOSED",
          ])
          .optional(),
        severity: z
          .enum(["MINOR", "MODERATE", "SERIOUS", "CRITICAL"])
          .optional(),
        assignedToId: z.string().nullable().optional(),
        resolution: z.string().optional(),
      }),
      req.body,
    );
    const record = await prisma.disciplineCase.update({
      where: { id: param(req, 'id') },
      data: {
        ...body,
        resolvedAt:
          body.status === "RESOLVED" || body.status === "CLOSED"
            ? new Date()
            : undefined,
      },
    });
    await audit(req, {
      action: "DISCIPLINE_CASE_UPDATED",
      entityType: "DisciplineCase",
      entityId: record.id,
      metadata: body,
    });
    ok(res, record);
  }),
);

router.post(
  "/:id/actions",
  DISCIPLINE_ROLES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        action: z.string().min(3),
        notes: z.string().optional(),
        dueAt: z.coerce.date().optional(),
      }),
      req.body,
    );
    const action = await prisma.disciplineAction.create({
      data: { ...body, caseId: param(req, 'id') },
    });
    await audit(req, {
      action: "DISCIPLINE_ACTION_ADDED",
      entityType: "DisciplineCase",
      entityId: param(req, 'id'),
    });
    ok(res, action, 201);
  }),
);

router.get(
  "/summary/overview",
  DISCIPLINE_ROLES,
  asyncHandler(async (_req, res) => {
    const [byStatus, bySeverity, total] = await Promise.all([
      prisma.disciplineCase.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.disciplineCase.groupBy({
        by: ["severity"],
        _count: { _all: true },
      }),
      prisma.disciplineCase.count(),
    ]);
    ok(res, { total, byStatus, bySeverity });
  }),
);

export default router;
