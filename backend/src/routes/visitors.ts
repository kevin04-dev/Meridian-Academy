import { Router } from "express";
import crypto from "node:crypto";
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
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notify.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";

/** Visitor registration, approval, check-in/out and security reporting. */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("visitors.view");
const MANAGE = requirePermission("visitors.manage");

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const date = queryString(req, "date");
    const search = String(req.query.search ?? "").trim();

    const where = {
      ...(status ? { status: status as never } : {}),
      ...(date
        ? {
            checkInAt: {
              gte: new Date(`${date.slice(0, 10)}T00:00:00.000Z`),
              lte: new Date(`${date.slice(0, 10)}T23:59:59.999Z`),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { phone: { contains: search } },
              { purpose: { contains: search, mode: "insensitive" as const } },
              {
                personVisited: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.visitor.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          approvedBy: { select: { name: true } },
        },
      }),
      prisma.visitor.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        idNumber: z.string().optional(),
        phone: z.string().min(6),
        email: z.string().email().optional(),
        organisation: z.string().optional(),
        purpose: z.string().min(3),
        personVisited: z.string().min(2),
        studentId: z.string().optional(),
        vehicleRegistration: z.string().optional(),
        expectedAt: z.coerce.date().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.visitor.create({ data: body });
    await audit(req, {
      action: "VISITOR_REGISTERED",
      entityType: "Visitor",
      entityId: created.id,
      metadata: { purpose: body.purpose },
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/:id/approve",
  MANAGE,
  asyncHandler(async (req, res) => {
    const visitor = await prisma.visitor.findUnique({
      where: { id: param(req, "id") },
    });
    if (!visitor) throw notFound("Visitor not found");
    if (visitor.status !== "PENDING")
      throw conflict("This visitor is no longer pending");

    const approved = await prisma.visitor.update({
      where: { id: visitor.id },
      data: {
        status: "APPROVED",
        approvedById: req.user!.id,
        badgeNumber: `V-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      },
    });
    await audit(req, {
      action: "VISITOR_APPROVED",
      entityType: "Visitor",
      entityId: visitor.id,
    });
    ok(res, approved);
  }),
);

router.post(
  "/:id/deny",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().min(3) }), req.body);
    const visitor = await prisma.visitor.update({
      where: { id: param(req, "id") },
      data: { status: "DENIED", notes: body.reason },
    });
    await audit(req, {
      action: "VISITOR_DENIED",
      entityType: "Visitor",
      entityId: visitor.id,
      metadata: { reason: body.reason },
    });
    ok(res, visitor);
  }),
);

router.post(
  "/:id/check-in",
  MANAGE,
  asyncHandler(async (req, res) => {
    const visitor = await prisma.visitor.findUnique({
      where: { id: param(req, "id") },
      include: {
        student: {
          select: {
            firstName: true,
            lastName: true,
            parentLinks: { select: { parent: { select: { userId: true } } } },
          },
        },
      },
    });
    if (!visitor) throw notFound("Visitor not found");
    if (!["APPROVED", "PENDING"].includes(visitor.status)) {
      throw conflict(
        `This visitor cannot check in while ${visitor.status.toLowerCase()}`,
      );
    }
    if (visitor.checkInAt) throw conflict("This visitor is already checked in");

    const checkedIn = await prisma.visitor.update({
      where: { id: visitor.id },
      data: { status: "CHECKED_IN", checkInAt: new Date() },
    });

    // Let the guardian know someone has arrived for their child.
    if (visitor.student) {
      for (const link of visitor.student.parentLinks) {
        await notify({
          userId: link.parent.userId,
          title: "Visitor at school",
          body: `${visitor.name} has signed in to see ${visitor.student.firstName}.`,
          type: "INFO",
        });
      }
    }

    await audit(req, {
      action: "VISITOR_CHECKED_IN",
      entityType: "Visitor",
      entityId: visitor.id,
    });
    ok(res, checkedIn);
  }),
);

router.post(
  "/:id/check-out",
  MANAGE,
  asyncHandler(async (req, res) => {
    const visitor = await prisma.visitor.findUnique({
      where: { id: param(req, "id") },
    });
    if (!visitor) throw notFound("Visitor not found");
    if (visitor.status !== "CHECKED_IN")
      throw badRequest("This visitor is not checked in");

    const checkedOut = await prisma.visitor.update({
      where: { id: visitor.id },
      data: { status: "CHECKED_OUT", checkOutAt: new Date() },
    });
    await audit(req, {
      action: "VISITOR_CHECKED_OUT",
      entityType: "Visitor",
      entityId: visitor.id,
    });
    ok(res, checkedOut);
  }),
);

/** Visitors still on site — the security desk's live view. */
router.get(
  "/on-site",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.visitor.findMany({
        where: { status: "CHECKED_IN" },
        orderBy: { checkInAt: "asc" },
        include: {
          student: { select: { firstName: true, lastName: true } },
        },
      }),
    );
  }),
);

router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const today = new Date();
    const start = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );
    const [todayCount, onSite, pending] = await Promise.all([
      prisma.visitor.count({ where: { createdAt: { gte: start } } }),
      prisma.visitor.count({ where: { status: "CHECKED_IN" } }),
      prisma.visitor.count({ where: { status: "PENDING" } }),
    ]);
    ok(res, { todayCount, onSite, pending });
  }),
);

export default router;
