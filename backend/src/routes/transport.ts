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
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";

/** Transport management: vehicles, drivers, routes, allocation, attendance. */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("transport.view");
const MANAGE = requirePermission("transport.manage");

// ---------------------------------------------------------------- vehicles
router.get(
  "/vehicles",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.vehicle.findMany({
        orderBy: { registration: "asc" },
        include: {
          routes: { select: { id: true, name: true } },
          _count: { select: { maintenance: true } },
        },
      }),
    );
  }),
);

router.post(
  "/vehicles",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        registration: z.string().min(3),
        make: z.string().optional(),
        model: z.string().optional(),
        year: z.number().int().min(1980).max(2100).optional(),
        capacity: z.number().int().positive(),
        insuranceExpiry: z.coerce.date().optional(),
        inspectionExpiry: z.coerce.date().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.vehicle.create({ data: body });
    await audit(req, {
      action: "VEHICLE_CREATED",
      entityType: "Vehicle",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/vehicles/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        capacity: z.number().int().positive().optional(),
        status: z.enum(["ACTIVE", "MAINTENANCE", "RETIRED"]).optional(),
        insuranceExpiry: z.coerce.date().nullable().optional(),
        inspectionExpiry: z.coerce.date().nullable().optional(),
        notes: z.string().nullable().optional(),
      }),
      req.body,
    );
    const updated = await prisma.vehicle.update({
      where: { id: param(req, "id") },
      data: body,
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- drivers
router.get(
  "/drivers",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.driver.findMany({
        orderBy: { name: "asc" },
        include: { routes: { select: { id: true, name: true } } },
      }),
    );
  }),
);

router.post(
  "/drivers",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        phone: z.string().min(6),
        licenceNumber: z.string().min(3),
        licenceExpiry: z.coerce.date().optional(),
        staffId: z.string().optional(),
      }),
      req.body,
    );
    const existing = await prisma.driver.findUnique({
      where: { licenceNumber: body.licenceNumber },
    });
    if (existing) throw conflict("A driver with this licence already exists");
    const created = await prisma.driver.create({ data: body });
    await audit(req, {
      action: "DRIVER_CREATED",
      entityType: "Driver",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

/** Drivers whose licence expires within 30 days — surfaced for action. */
router.get(
  "/drivers/expiring",
  VIEW,
  asyncHandler(async (_req, res) => {
    const soon = new Date(Date.now() + 30 * 86400000);
    ok(
      res,
      await prisma.driver.findMany({
        where: { isActive: true, licenceExpiry: { not: null, lte: soon } },
        orderBy: { licenceExpiry: "asc" },
      }),
    );
  }),
);

// ---------------------------------------------------------------- routes
router.get(
  "/routes",
  VIEW,
  asyncHandler(async (_req, res) => {
    const routes = await prisma.transportRoute.findMany({
      orderBy: { name: "asc" },
      include: {
        vehicle: { select: { id: true, registration: true, capacity: true } },
        driver: { select: { id: true, name: true, phone: true } },
        stops: { orderBy: { sequence: "asc" } },
        _count: { select: { allocations: true } },
      },
    });
    ok(
      res,
      routes.map((r) => ({
        ...r,
        seatsUsed: r._count.allocations,
        seatsFree: Math.max(
          0,
          (r.vehicle?.capacity ?? 0) - r._count.allocations,
        ),
      })),
    );
  }),
);

router.post(
  "/routes",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        vehicleId: z.string().optional(),
        driverId: z.string().optional(),
        feeAmount: z.number().nonnegative().default(0),
        stops: z
          .array(
            z.object({
              name: z.string().min(1),
              sequence: z.number().int().positive(),
              pickupTime: z.string().optional(),
              dropoffTime: z.string().optional(),
            }),
          )
          .optional(),
      }),
      req.body,
    );
    const created = await prisma.transportRoute.create({
      data: { ...body, stops: body.stops ? { create: body.stops } : undefined },
      include: { stops: true },
    });
    await audit(req, {
      action: "TRANSPORT_ROUTE_CREATED",
      entityType: "TransportRoute",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/routes/:id/stops",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(1),
        sequence: z.number().int().positive(),
        pickupTime: z.string().optional(),
        dropoffTime: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.transportStop.create({
      data: { ...body, routeId: param(req, "id") },
    });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- allocations
router.get(
  "/allocations",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const routeId = queryString(req, "routeId");
    const where = { isActive: true, ...(routeId ? { routeId } : {}) };
    const [data, total] = await Promise.all([
      prisma.transportAllocation.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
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
          route: { select: { id: true, name: true, feeAmount: true } },
        },
      }),
      prisma.transportAllocation.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/allocations",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        routeId: z.string(),
        stopId: z.string().optional(),
        billFee: z.boolean().default(false),
      }),
      req.body,
    );

    const route = await prisma.transportRoute.findUnique({
      where: { id: body.routeId },
      include: {
        vehicle: { select: { capacity: true } },
        _count: { select: { allocations: true } },
      },
    });
    if (!route) throw notFound("Route not found");

    if (
      route.vehicle?.capacity &&
      route._count.allocations >= route.vehicle.capacity
    ) {
      throw conflict(
        "This route is full — assign a larger vehicle or another route",
      );
    }

    const existing = await prisma.transportAllocation.findUnique({
      where: {
        studentId_routeId: { studentId: body.studentId, routeId: body.routeId },
      },
    });
    if (existing)
      throw conflict("This student is already allocated to this route");

    const { billFee, ...data } = body;
    const created = await prisma.$transaction(async (tx) => {
      const allocation = await tx.transportAllocation.create({ data });

      // Optionally raise the transport fee as an invoice for the student.
      if (billFee && route.feeAmount > 0) {
        const { issueInvoice } = await import("../lib/ledger.js");
        const year = await tx.academicYear.findFirst({
          where: { isCurrent: true },
        });
        await issueInvoice(tx, {
          studentId: body.studentId,
          amount: route.feeAmount,
          description: `Transport — ${route.name}`,
          academicYearId: year?.id,
          issuedById: req.user!.id,
        });
      }
      return allocation;
    });

    await audit(req, {
      action: "TRANSPORT_ALLOCATED",
      entityType: "TransportAllocation",
      entityId: created.id,
      metadata: { routeId: body.routeId },
    });
    ok(res, created, 201);
  }),
);

router.delete(
  "/allocations/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const allocation = await prisma.transportAllocation.findUnique({
      where: { id: param(req, "id") },
    });
    if (!allocation) throw notFound("Allocation not found");
    // Kept for history rather than deleted.
    await prisma.transportAllocation.update({
      where: { id: allocation.id },
      data: { isActive: false },
    });
    await audit(req, {
      action: "TRANSPORT_ALLOCATION_REMOVED",
      entityType: "TransportAllocation",
      entityId: allocation.id,
    });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- attendance
router.get(
  "/attendance",
  VIEW,
  asyncHandler(async (req, res) => {
    const date = req.query.date
      ? new Date(`${String(req.query.date).slice(0, 10)}T00:00:00.000Z`)
      : new Date(new Date().toISOString().slice(0, 10));
    const routeId = queryString(req, "routeId");

    const allocations = await prisma.transportAllocation.findMany({
      where: { isActive: true, ...(routeId ? { routeId } : {}) },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
          },
        },
        route: { select: { name: true } },
        attendances: { where: { date } },
      },
      orderBy: { student: { lastName: "asc" } },
    });

    ok(res, {
      date,
      records: allocations.map((a) => ({
        allocationId: a.id,
        student: a.student,
        route: a.route.name,
        status: a.attendances[0]?.status ?? null,
        note: a.attendances[0]?.note ?? null,
      })),
    });
  }),
);

router.post(
  "/attendance",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        date: z.string(),
        records: z
          .array(
            z.object({
              allocationId: z.string(),
              status: z.enum(["BOARDED", "DROPPED_OFF", "ABSENT"]),
              note: z.string().optional(),
            }),
          )
          .min(1),
      }),
      req.body,
    );
    const date = new Date(`${body.date.slice(0, 10)}T00:00:00.000Z`);

    await prisma.$transaction(
      body.records.map((r) =>
        prisma.transportAttendance.upsert({
          where: { allocationId_date: { allocationId: r.allocationId, date } },
          update: {
            status: r.status,
            note: r.note,
            recordedById: req.user!.id,
          },
          create: {
            allocationId: r.allocationId,
            date,
            status: r.status,
            note: r.note,
            recordedById: req.user!.id,
          },
        }),
      ),
    );

    await audit(req, {
      action: "TRANSPORT_ATTENDANCE_RECORDED",
      entityType: "TransportAttendance",
      metadata: { date: body.date, records: body.records.length },
    });
    ok(res, { recorded: body.records.length });
  }),
);

// ---------------------------------------------------------------- maintenance
router.get(
  "/maintenance",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.vehicleMaintenance.findMany({
        orderBy: { scheduledAt: "desc" },
        include: {
          vehicle: { select: { registration: true } },
          recordedBy: { select: { name: true } },
        },
      }),
    );
  }),
);

router.post(
  "/maintenance",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        vehicleId: z.string(),
        description: z.string().min(3),
        cost: z.number().nonnegative().default(0),
        scheduledAt: z.coerce.date(),
      }),
      req.body,
    );
    const created = await prisma.vehicleMaintenance.create({
      data: { ...body, recordedById: req.user!.id },
    });
    await audit(req, {
      action: "VEHICLE_MAINTENANCE_SCHEDULED",
      entityType: "VehicleMaintenance",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/maintenance/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum(["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
        cost: z.number().nonnegative().optional(),
      }),
      req.body,
    );
    const updated = await prisma.vehicleMaintenance.update({
      where: { id: param(req, "id") },
      data: {
        ...body,
        completedAt: body.status === "COMPLETED" ? new Date() : undefined,
      },
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- summary
router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [vehicles, routes, allocations, fareSum, expiring] =
      await Promise.all([
        prisma.vehicle.count({ where: { status: "ACTIVE" } }),
        prisma.transportRoute.count({ where: { isActive: true } }),
        prisma.transportAllocation.count({ where: { isActive: true } }),
        prisma.transportRoute.aggregate({
          where: { isActive: true },
          _sum: { feeAmount: true },
        }),
        prisma.driver.count({
          where: {
            isActive: true,
            licenceExpiry: {
              not: null,
              lte: new Date(Date.now() + 30 * 86400000),
            },
          },
        }),
      ]);
    ok(res, {
      activeVehicles: vehicles,
      activeRoutes: routes,
      studentsOnTransport: allocations,
      totalRouteFees: round2(fareSum._sum.feeAmount ?? 0),
      driversWithExpiringLicence: expiring,
    });
  }),
);

export default router;
