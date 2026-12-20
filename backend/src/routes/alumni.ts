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
  queryString,
  round2,
} from "../lib/http.js";
import { conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";

/** Alumni registry, events and contributions. */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("alumni.view");
const MANAGE = requirePermission("alumni.manage");

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const graduationYear = queryString(req, "graduationYear");

    const where = {
      isActive: true,
      ...(graduationYear ? { graduationYear: Number(graduationYear) } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              { email: { contains: search, mode: "insensitive" as const } },
              { employer: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.alumniProfile.findMany({
        where,
        skip,
        take,
        orderBy: [{ graduationYear: "desc" }, { lastName: "asc" }],
        include: {
          student: {
            select: {
              admissionNumber: true,
              class: { select: { name: true } },
            },
          },
          _count: { select: { contributions: true, eventAttendances: true } },
        },
      }),
      prisma.alumniProfile.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/stats",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [total, byYear, contributions] = await Promise.all([
      prisma.alumniProfile.count({ where: { isActive: true } }),
      prisma.alumniProfile.groupBy({
        by: ["graduationYear"],
        _count: { _all: true },
        orderBy: { graduationYear: "desc" },
      }),
      prisma.alumniContribution.aggregate({ _sum: { amount: true } }),
    ]);
    ok(res, {
      total,
      byYear: byYear.map((y) => ({
        year: y.graduationYear,
        count: y._count._all,
      })),
      totalContributions: round2(contributions._sum.amount ?? 0),
    });
  }),
);

router.post(
  "/",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string().optional(),
        firstName: z.string().min(1),
        lastName: z.string().min(1),
        graduationYear: z.number().int().min(1950).max(2100),
        classOf: z.string().optional(),
        email: z.string().email().optional(),
        phone: z.string().optional(),
        occupation: z.string().optional(),
        employer: z.string().optional(),
        university: z.string().optional(),
        course: z.string().optional(),
        address: z.string().optional(),
      }),
      req.body,
    );

    if (body.studentId) {
      const existing = await prisma.alumniProfile.findUnique({
        where: { studentId: body.studentId },
      });
      if (existing)
        throw conflict("This student is already registered as alumni");
    }

    const created = await prisma.alumniProfile.create({ data: body });
    await audit(req, {
      action: "ALUMNI_REGISTERED",
      entityType: "AlumniProfile",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        email: z.string().email().nullable().optional(),
        phone: z.string().nullable().optional(),
        occupation: z.string().nullable().optional(),
        employer: z.string().nullable().optional(),
        university: z.string().nullable().optional(),
        course: z.string().nullable().optional(),
        address: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      }),
      req.body,
    );
    const updated = await prisma.alumniProfile.update({
      where: { id: param(req, "id") },
      data: body,
    });
    ok(res, updated);
  }),
);

/** Converts graduating students into alumni records in one action. */
router.post(
  "/graduate",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        graduationYear: z.number().int().min(1950).max(2100),
        classId: z.string().optional(),
      }),
      req.body,
    );

    const students = await prisma.student.findMany({
      where: {
        status: "ACTIVE",
        ...(body.classId ? { classId: body.classId } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        class: { select: { name: true } },
        user: { select: { email: true, phone: true } },
        guardians: {
          where: { isPrimary: true },
          take: 1,
          select: { phone: true },
        },
        alumniProfile: { select: { id: true } },
      },
    });

    const eligible = students.filter((s) => !s.alumniProfile);
    const created = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const s of eligible) {
        await tx.alumniProfile.create({
          data: {
            studentId: s.id,
            firstName: s.firstName,
            lastName: s.lastName,
            graduationYear: body.graduationYear,
            classOf: s.class?.name,
            email: s.user.email,
            phone: s.user.phone ?? s.guardians[0]?.phone,
          },
        });
        await tx.student.update({
          where: { id: s.id },
          data: { status: "GRADUATED" },
        });
        count += 1;
      }
      return count;
    });

    await audit(req, {
      action: "STUDENTS_GRADUATED",
      entityType: "AlumniProfile",
      metadata: { year: body.graduationYear, count: created },
    });
    ok(res, { graduated: created, skipped: students.length - eligible.length });
  }),
);

// ---------------------------------------------------------------- events
router.get(
  "/events",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.alumniEvent.findMany({
        orderBy: { startsAt: "desc" },
        include: { _count: { select: { attendances: true } } },
      }),
    );
  }),
);

router.post(
  "/events",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        description: z.string().optional(),
        startsAt: z.coerce.date(),
        endsAt: z.coerce.date().optional(),
        location: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.alumniEvent.create({
      data: { ...body, createdById: req.user!.id },
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/events/:id/register",
  VIEW,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ alumniId: z.string() }), req.body);
    const existing = await prisma.alumniEventAttendance.findUnique({
      where: {
        eventId_alumniId: {
          eventId: param(req, "id"),
          alumniId: body.alumniId,
        },
      },
    });
    if (existing)
      throw conflict("This alumnus is already registered for the event");
    const created = await prisma.alumniEventAttendance.create({
      data: { eventId: param(req, "id"), alumniId: body.alumniId },
    });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- contributions
router.get(
  "/contributions",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const [data, total, sum] = await Promise.all([
      prisma.alumniContribution.findMany({
        skip,
        take,
        orderBy: { contributedAt: "desc" },
        include: {
          alumni: {
            select: { firstName: true, lastName: true, graduationYear: true },
          },
        },
      }),
      prisma.alumniContribution.count(),
      prisma.alumniContribution.aggregate({ _sum: { amount: true } }),
    ]);
    res.json({
      ...paginated(data, total, page, pageSize),
      meta: {
        ...paginated(data, total, page, pageSize).meta,
        totalAmount: round2(sum._sum.amount ?? 0),
      },
    });
  }),
);

router.post(
  "/contributions",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        alumniId: z.string(),
        type: z.enum(["CASH", "IN_KIND", "PLEDGE"]).default("CASH"),
        amount: z.number().nonnegative().default(0),
        description: z.string().optional(),
      }),
      req.body,
    );
    const alumnus = await prisma.alumniProfile.findUnique({
      where: { id: body.alumniId },
    });
    if (!alumnus) throw notFound("Alumni profile not found");

    const created = await prisma.alumniContribution.create({
      data: { ...body, recordedById: req.user!.id },
    });

    // A cash contribution is real income. It is recorded as a negative
    // expenditure (an inflow) rather than attached to an arbitrary student
    // payment, which would corrupt that student's fee balance.
    if (body.type === "CASH" && body.amount > 0) {
      await prisma.expenditure.create({
        data: {
          category: "OTHER",
          description: `Alumni contribution — ${alumnus.firstName} ${alumnus.lastName} (${alumnus.graduationYear})${body.description ? `: ${body.description}` : ""}`,
          amount: -body.amount,
          payee: `${alumnus.firstName} ${alumnus.lastName}`,
          reference: `ALUMNI-${created.id.slice(-8).toUpperCase()}`,
          recordedById: req.user!.id,
        },
      });
    }

    await audit(req, {
      action: "ALUMNI_CONTRIBUTION_RECORDED",
      entityType: "AlumniContribution",
      entityId: created.id,
      metadata: { amount: body.amount, type: body.type },
    });
    ok(res, created, 201);
  }),
);



export default router;
