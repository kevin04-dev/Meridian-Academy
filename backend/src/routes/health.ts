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
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notify.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";

/**
 * Student health.
 *
 * Medical records are among the most sensitive data a school holds. Access is
 * restricted to the health.* permission, and every read of an individual record
 * is written to the audit log so access can be reviewed.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("health.view");
const MANAGE = requirePermission("health.manage");

/** Register summary for the health page header. */
router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const since = new Date(Date.now() - 30 * 86400000);
    const [total, open, referred, recent, byType] = await Promise.all([
      prisma.healthIncident.count(),
      prisma.healthIncident.count({ where: { status: "OPEN" } }),
      prisma.healthIncident.count({ where: { status: "REFERRED" } }),
      prisma.healthIncident.count({ where: { occurredAt: { gte: since } } }),
      prisma.healthIncident.groupBy({
        by: ["type"],
        _count: { _all: true },
      }),
    ]);
    ok(res, {
      total,
      open,
      referred,
      last30Days: recent,
      byType: byType.map((t) => ({ type: t.type, count: t._count._all })),
    });
  }),
);

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const type = queryString(req, "type");
    const studentId = queryString(req, "studentId");
    const search = String(req.query.search ?? "").trim();

    const where = {
      ...(status ? { status: status as never } : {}),
      ...(type ? { type: type as never } : {}),
      ...(studentId ? { studentId } : {}),
      ...(search
        ? {
            student: {
              OR: [
                {
                  firstName: { contains: search, mode: "insensitive" as const },
                },
                {
                  lastName: { contains: search, mode: "insensitive" as const },
                },
                {
                  admissionNumber: {
                    contains: search,
                    mode: "insensitive" as const,
                  },
                },
              ],
            },
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.healthIncident.findMany({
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
              bloodGroup: true,
            },
          },
          recordedBy: { select: { name: true } },
        },
      }),
      prisma.healthIncident.count({ where }),
    ]);

    // Reading the register is itself an access event.
    await audit(req, {
      action: "HEALTH_REGISTER_VIEWED",
      entityType: "HealthIncident",
      metadata: { returned: data.length, filters: { status, type, studentId } },
    });
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const incident = await prisma.healthIncident.findUnique({
      where: { id: param(req, "id") },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            bloodGroup: true,
            medicalNotes: true,
            class: { select: { name: true } },
            guardians: {
              where: { isEmergency: true },
              select: { name: true, phone: true },
            },
          },
        },
        recordedBy: { select: { name: true } },
      },
    });
    if (!incident) throw notFound("Health record not found");
    await audit(req, {
      action: "HEALTH_RECORD_VIEWED",
      entityType: "HealthIncident",
      entityId: incident.id,
      metadata: { studentId: incident.studentId },
    });
    ok(res, incident);
  }),
);

router.post(
  "/",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        type: z.enum([
          "CLINIC_VISIT",
          "FIRST_AID",
          "MEDICATION",
          "INJURY",
          "ILLNESS",
          "REFERRAL",
          "EMERGENCY",
        ]),
        description: z.string().min(3),
        symptoms: z.string().optional(),
        treatment: z.string().optional(),
        medication: z.string().optional(),
        dosage: z.string().optional(),
        administeredAt: z.coerce.date().optional(),
        temperature: z.number().min(30).max(45).optional(),
        referredTo: z.string().optional(),
        referralReason: z.string().optional(),
        notifyParent: z.boolean().default(false),
      }),
      req.body,
    );

    const student = await prisma.student.findUnique({
      where: { id: body.studentId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        userId: true,
        parentLinks: { select: { parent: { select: { userId: true } } } },
      },
    });
    if (!student) throw notFound("Student not found");

    const { notifyParent, ...data } = body;
    const created = await prisma.healthIncident.create({
      data: {
        ...data,
        status: body.referredTo ? "REFERRED" : "TREATED",
        parentNotified: notifyParent,
        recordedById: req.user!.id,
      },
    });

    if (notifyParent) {
      const userIds = [
        student.userId,
        ...student.parentLinks.map((p) => p.parent.userId),
      ];
      for (const userId of userIds) {
        await notify({
          userId,
          title: "Health update",
          body: `${student.firstName} ${student.lastName} was seen at the clinic: ${body.description}`,
          type: "WARNING",
          link: "/parent",
        });
      }
    }

    await audit(req, {
      action: "HEALTH_INCIDENT_RECORDED",
      entityType: "HealthIncident",
      entityId: created.id,
      metadata: { type: body.type, studentId: body.studentId },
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
        status: z.enum(["OPEN", "TREATED", "REFERRED", "RESOLVED"]).optional(),
        treatment: z.string().optional(),
        medication: z.string().optional(),
        parentNotified: z.boolean().optional(),
      }),
      req.body,
    );
    const updated = await prisma.healthIncident.update({
      where: { id: param(req, "id") },
      data: {
        ...body,
        resolvedAt: body.status === "RESOLVED" ? new Date() : undefined,
      },
    });
    await audit(req, {
      action: "HEALTH_INCIDENT_UPDATED",
      entityType: "HealthIncident",
      entityId: updated.id,
      metadata: body,
    });
    ok(res, updated);
  }),
);

/** Chronic conditions and emergency contacts, for the clinic's reference. */
router.get(
  "/students/:studentId/profile",
  VIEW,
  asyncHandler(async (req, res) => {
    const student = await prisma.student.findUnique({
      where: { id: param(req, "studentId") },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        bloodGroup: true,
        medicalNotes: true,
        dateOfBirth: true,
        class: { select: { name: true } },
        guardians: {
          orderBy: { isEmergency: "desc" },
          select: {
            name: true,
            relationship: true,
            phone: true,
            isEmergency: true,
          },
        },
        healthIncidents: {
          orderBy: { occurredAt: "desc" },
          select: {
            id: true,
            type: true,
            status: true,
            description: true,
            occurredAt: true,
          },
        },
      },
    });
    if (!student) throw notFound("Student not found");
    await audit(req, {
      action: "HEALTH_PROFILE_VIEWED",
      entityType: "Student",
      entityId: student.id,
    });
    ok(res, student);
  }),
);

router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const since = new Date(Date.now() - 30 * 86400000);
    const [byType, open, referrals, total] = await Promise.all([
      prisma.healthIncident.groupBy({
        by: ["type"],
        _count: { _all: true },
        where: { occurredAt: { gte: since } },
      }),
      prisma.healthIncident.count({
        where: { status: { in: ["OPEN", "TREATED", "REFERRED"] } },
      }),
      prisma.healthIncident.count({
        where: { type: "REFERRAL", occurredAt: { gte: since } },
      }),
      prisma.healthIncident.count({ where: { occurredAt: { gte: since } } }),
    ]);
    ok(res, {
      totalLast30Days: total,
      openCases: open,
      referralsLast30Days: referrals,
      byType: byType.map((t) => ({ type: t.type, count: t._count._all })),
      averagePerDay: round2(total / 30),
    });
  }),
);

export default router;
