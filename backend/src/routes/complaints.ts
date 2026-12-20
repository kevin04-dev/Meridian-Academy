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
} from "../lib/http.js";
import { conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notify.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate, isAdmin } from "../middleware/auth.js";

/**
 * Complaints and incidents with assignment, investigation, escalation and
 * resolution. Anonymous reports hide the reporter's identity from every
 * reader, including administrators, while still being fully trackable.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("complaints.view");
const MANAGE = requirePermission("complaints.manage");

const STATUS_FLOW = [
  "SUBMITTED",
  "ACKNOWLEDGED",
  "UNDER_INVESTIGATION",
  "ESCALATED",
  "RESOLVED",
  "CLOSED",
] as const;

async function nextReference() {
  const year = new Date().getFullYear();
  const prefix = `CMP-${year}-`;
  const count = await prisma.complaint.count({
    where: { reference: { startsWith: prefix } },
  });
  return `${prefix}${String(count + 1).padStart(4, "0")}`;
}

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const category = queryString(req, "category");
    const priority = queryString(req, "priority");
    const search = String(req.query.search ?? "").trim();

    const where = {
      ...(status ? { status: status as never } : {}),
      ...(category ? { category: category as never } : {}),
      ...(priority ? { priority: priority as never } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: "insensitive" as const } },
              { subject: { contains: search, mode: "insensitive" as const } },
              {
                description: { contains: search, mode: "insensitive" as const },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.complaint.findMany({
        where,
        skip,
        take,
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        include: {
          raisedBy: { select: { id: true, name: true, role: true } },
          assignedTo: { select: { id: true, name: true } },
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          _count: { select: { updates: true } },
        },
      }),
      prisma.complaint.count({ where }),
    ]);

    res.json(
      paginated(
        data.map((c) => ({
          ...c,
          // Never expose the author of an anonymous report.
          raisedBy: c.isAnonymous ? null : c.raisedBy,
        })),
        total,
        page,
        pageSize,
      ),
    );
  }),
);

router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const complaint = await prisma.complaint.findUnique({
      where: { id: param(req, "id") },
      include: {
        raisedBy: { select: { id: true, name: true, role: true } },
        assignedTo: { select: { id: true, name: true } },
        student: {
          select: { firstName: true, lastName: true, admissionNumber: true },
        },
        updates: {
          orderBy: { createdAt: "asc" },
          include: { author: { select: { name: true, role: true } } },
        },
      },
    });
    if (!complaint) throw notFound("Complaint not found");

    ok(res, {
      ...complaint,
      raisedBy: complaint.isAnonymous ? null : complaint.raisedBy,
      // Internal investigation notes are only shown to administrators.
      updates: complaint.updates.filter((u) => !u.isInternal || isAdmin(req)),
    });
  }),
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        subject: z.string().min(3),
        description: z
          .string()
          .min(10, "Please describe the issue in a little more detail"),
        category: z.enum([
          "ACADEMIC",
          "FINANCE",
          "DISCIPLINE",
          "WELFARE",
          "FACILITIES",
          "TRANSPORT",
          "BOARDING",
          "STAFF_CONDUCT",
          "OTHER",
        ]),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
        isAnonymous: z.boolean().default(false),
        studentId: z.string().optional(),
        contactName: z.string().optional(),
        contactEmail: z.string().email().optional(),
        contactPhone: z.string().optional(),
      }),
      req.body,
    );

    const created = await prisma.complaint.create({
      data: {
        reference: await nextReference(),
        category: body.category,
        priority: body.priority,
        subject: body.subject,
        description: body.description,
        isAnonymous: body.isAnonymous,
        raisedById: body.isAnonymous ? null : req.user!.id,
        studentId: body.studentId,
        contactName: body.isAnonymous
          ? undefined
          : (body.contactName ?? req.user!.name),
        contactEmail: body.isAnonymous
          ? undefined
          : (body.contactEmail ?? req.user!.email),
        contactPhone: body.isAnonymous ? undefined : body.contactPhone,
        updates: {
          create: {
            authorId: body.isAnonymous ? null : req.user!.id,
            status: "SUBMITTED",
            note: "Complaint submitted",
          },
        },
      },
    });

    await audit(req, {
      action: "COMPLAINT_SUBMITTED",
      entityType: "Complaint",
      entityId: created.id,
      metadata: { category: body.category, anonymous: body.isAnonymous },
    });

    // Notify the complaints team.
    const handlers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"] },
      },
      select: { id: true },
    });
    for (const h of handlers) {
      await notify({
        userId: h.id,
        title: `New ${body.priority.toLowerCase()} priority complaint`,
        body: `${created.reference}: ${body.subject}`,
        type: body.priority === "URGENT" ? "ERROR" : "WARNING",
        link: "/app/complaints",
      });
    }

    ok(res, { ...created, raisedById: undefined }, 201);
  }),
);

router.patch(
  "/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum(STATUS_FLOW).optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
        assignedToId: z.string().nullable().optional(),
        escalatedToId: z.string().nullable().optional(),
        resolution: z.string().optional(),
        note: z.string().optional(),
        isInternal: z.boolean().default(false),
      }),
      req.body,
    );

    const complaint = await prisma.complaint.findUnique({
      where: { id: param(req, "id") },
    });
    if (!complaint) throw notFound("Complaint not found");

    // Enforce a sensible progression rather than arbitrary status jumps.
    if (body.status && body.status !== complaint.status) {
      const from = STATUS_FLOW.indexOf(complaint.status);
      const to = STATUS_FLOW.indexOf(body.status);
      const backwards = to < from && !(body.status === "ESCALATED");
      if (backwards && body.status !== "CLOSED") {
        throw conflict(
          `Cannot move a complaint back from ${complaint.status.toLowerCase()} to ${body.status.toLowerCase()}`,
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.complaint.update({
        where: { id: complaint.id },
        data: {
          status: body.status,
          priority: body.priority,
          assignedToId: body.assignedToId,
          escalatedToId: body.escalatedToId,
          resolution: body.resolution,
          resolvedAt: body.status === "RESOLVED" ? new Date() : undefined,
          closedAt: body.status === "CLOSED" ? new Date() : undefined,
        },
      });
      await tx.complaintUpdate.create({
        data: {
          complaintId: complaint.id,
          authorId: req.user!.id,
          status: body.status,
          note:
            body.note ?? `Status changed to ${body.status ?? complaint.status}`,
          isInternal: body.isInternal,
        },
      });
      return record;
    });

    // Keep the complainant informed when a complaint is not anonymous.
    if (complaint.raisedById && body.status) {
      await notify({
        userId: complaint.raisedById,
        title: `Complaint ${complaint.reference} updated`,
        body: `Your complaint is now ${body.status.toLowerCase().replace(/_/g, " ")}.${body.resolution ? ` Resolution: ${body.resolution}` : ""}`,
        type: "INFO",
      });
    }

    await audit(req, {
      action: "COMPLAINT_UPDATED",
      entityType: "Complaint",
      entityId: updated.id,
      metadata: { status: body.status, priority: body.priority },
    });
    ok(res, updated);
  }),
);

/** Resolution statistics for the reporting dashboard. */
router.get(
  "/reports/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [byStatus, byCategory, byPriority, total] = await Promise.all([
      prisma.complaint.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.complaint.groupBy({ by: ["category"], _count: { _all: true } }),
      prisma.complaint.groupBy({ by: ["priority"], _count: { _all: true } }),
      prisma.complaint.count(),
    ]);

    const resolved = await prisma.complaint.findMany({
      where: {
        resolvedAt: { not: null },
        createdAt: { gte: new Date(Date.now() - 180 * 86400000) },
      },
      select: { createdAt: true, resolvedAt: true },
    });
    const averageDays = resolved.length
      ? resolved.reduce(
          (a, c) =>
            a + (c.resolvedAt!.getTime() - c.createdAt.getTime()) / 86400000,
          0,
        ) / resolved.length
      : 0;

    ok(res, {
      total,
      open: byStatus
        .filter((s) => !["RESOLVED", "CLOSED"].includes(s.status))
        .reduce((a, s) => a + s._count._all, 0),
      byStatus: byStatus.map((s) => ({
        status: s.status,
        count: s._count._all,
      })),
      byCategory: byCategory.map((s) => ({
        category: s.category,
        count: s._count._all,
      })),
      byPriority: byPriority.map((s) => ({
        priority: s.priority,
        count: s._count._all,
      })),
      averageResolutionDays: Math.round(averageDays * 10) / 10,
    });
  }),
);

export default router;
