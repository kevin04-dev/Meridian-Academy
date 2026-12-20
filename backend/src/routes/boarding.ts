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
import { conflict, notFound, badRequest } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";

/** Boarding administration: dormitories, beds, allocation, movement, incidents. */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("boarding.view");
const MANAGE = requirePermission("boarding.manage");

// ---------------------------------------------------------------- dormitories
router.get(
  "/dormitories",
  VIEW,
  asyncHandler(async (_req, res) => {
    const dormitories = await prisma.dormitory.findMany({
      orderBy: { name: "asc" },
      include: {
        rooms: {
          include: {
            beds: {
              include: {
                allocation: {
                  include: {
                    student: {
                      select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        admissionNumber: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        staff: {
          include: { staff: { select: { firstName: true, lastName: true } } },
        },
      },
    });

    ok(
      res,
      dormitories.map((d) => {
        const beds = d.rooms.flatMap((r) => r.beds);
        const occupied = beds.filter((b) => b.isOccupied).length;
        return {
          id: d.id,
          name: d.name,
          gender: d.gender,
          capacity: d.capacity,
          isActive: d.isActive,
          rooms: d.rooms.length,
          totalBeds: beds.length,
          occupied,
          available: beds.length - occupied,
          houseMasters: d.staff.map(
            (s) => `${s.staff.firstName} ${s.staff.lastName}`,
          ),
        };
      }),
    );
  }),
);

router.post(
  "/dormitories",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        gender: z.enum(["Male", "Female"]).optional(),
        capacity: z.number().int().positive(),
        rooms: z
          .array(
            z.object({
              name: z.string().min(1),
              capacity: z.number().int().positive(),
              beds: z.number().int().nonnegative().optional(),
            }),
          )
          .optional(),
      }),
      req.body,
    );

    const created = await prisma.dormitory.create({
      data: {
        name: body.name,
        gender: body.gender,
        capacity: body.capacity,
        rooms: body.rooms
          ? {
              create: body.rooms.map((r) => ({
                name: r.name,
                capacity: r.capacity,
                beds: {
                  create: Array.from(
                    { length: r.beds ?? r.capacity },
                    (_, i) => ({
                      label: `B${String(i + 1).padStart(2, "0")}`,
                    }),
                  ),
                },
              })),
            }
          : undefined,
      },
      include: { rooms: { include: { beds: true } } },
    });
    await audit(req, {
      action: "DORMITORY_CREATED",
      entityType: "Dormitory",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

/** One dormitory with its rooms, beds and current occupants. */
router.get(
  "/dormitories/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const dormitory = await prisma.dormitory.findUnique({
      where: { id: param(req, "id") },
      include: {
        rooms: {
          orderBy: { name: "asc" },
          include: {
            beds: {
              orderBy: { label: "asc" },
              include: {
                allocation: {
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
                  },
                },
              },
            },
          },
        },
        staff: {
          include: {
            staff: { select: { firstName: true, lastName: true, jobTitle: true } },
          },
        },
      },
    });
    if (!dormitory) throw notFound("Dormitory not found");

    const beds = dormitory.rooms.flatMap((r) => r.beds);
    const active = beds.filter((b) => b.allocation && !b.allocation.releasedAt);
    ok(res, {
      ...dormitory,
      occupancy: {
        beds: beds.length,
        occupied: active.length,
        available: beds.length - active.length,
      },
    });
  }),
);

/** All beds with their occupancy — used by the allocation screen. */
router.get(
  "/beds",
  VIEW,
  asyncHandler(async (req, res) => {
    const dormitoryId = queryString(req, "dormitoryId");
    const beds = await prisma.bed.findMany({
      where: dormitoryId ? { room: { dormitoryId } } : {},
      orderBy: [{ room: { name: "asc" } }, { label: "asc" }],
      include: {
        room: {
          select: {
            id: true,
            name: true,
            dormitory: { select: { id: true, name: true } },
          },
        },
        allocation: {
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
          },
        },
      },
    });
    ok(res, beds);
  }),
);

// ---------------------------------------------------------------- allocation
router.post(
  "/allocations",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ studentId: z.string(), bedId: z.string() }),
      req.body,
    );

    const [bed, existing] = await Promise.all([
      prisma.bed.findUnique({
        where: { id: body.bedId },
        include: { room: true },
      }),
      prisma.boardingAllocation.findUnique({
        where: { studentId: body.studentId },
      }),
    ]);
    if (!bed) throw notFound("Bed not found");
    if (bed.isOccupied) throw conflict("This bed is already occupied");
    if (existing?.isActive) {
      throw conflict(
        "This student already has a boarding allocation — release it first",
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const allocation = await tx.boardingAllocation.upsert({
        where: { studentId: body.studentId },
        update: {
          bedId: body.bedId,
          isActive: true,
          allocatedAt: new Date(),
          releasedAt: null,
        },
        create: { studentId: body.studentId, bedId: body.bedId },
      });
      await tx.bed.update({
        where: { id: body.bedId },
        data: { isOccupied: true },
      });
      return allocation;
    });

    await audit(req, {
      action: "BOARDING_ALLOCATED",
      entityType: "BoardingAllocation",
      entityId: created.id,
      metadata: { bedId: body.bedId },
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/allocations/:studentId/release",
  MANAGE,
  asyncHandler(async (req, res) => {
    const allocation = await prisma.boardingAllocation.findUnique({
      where: { studentId: param(req, "studentId") },
    });
    if (!allocation) throw notFound("No boarding allocation for this student");

    await prisma.$transaction([
      prisma.boardingAllocation.update({
        where: { id: allocation.id },
        data: { isActive: false, releasedAt: new Date() },
      }),
      prisma.bed.update({
        where: { id: allocation.bedId },
        data: { isOccupied: false },
      }),
    ]);
    await audit(req, {
      action: "BOARDING_RELEASED",
      entityType: "BoardingAllocation",
      entityId: allocation.id,
    });
    ok(res, { success: true });
  }),
);

router.get(
  "/residents",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const where = {
      isActive: true,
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
      prisma.boardingAllocation.findMany({
        where,
        skip,
        take,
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
          bed: {
            include: {
              room: { include: { dormitory: { select: { name: true } } } },
            },
          },
        },
        orderBy: { allocatedAt: "desc" },
      }),
      prisma.boardingAllocation.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

// ---------------------------------------------------------------- staff
router.post(
  "/dormitories/:id/staff",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        staffId: z.string(),
        role: z.string().default("HOUSE_MASTER"),
      }),
      req.body,
    );
    const created = await prisma.dormitoryStaff.create({
      data: { dormitoryId: param(req, "id"), ...body },
    });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- movements
router.get(
  "/movements",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const [data, total] = await Promise.all([
      prisma.boardingMovement.findMany({
        skip,
        take,
        orderBy: { leavesAt: "desc" },
        include: {
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          recordedBy: { select: { name: true } },
        },
      }),
      prisma.boardingMovement.count(),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/movements",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        type: z.enum(["EXEAT", "SICK_BAY", "HOME_VISIT", "HOSPITAL", "OTHER"]),
        destination: z.string().optional(),
        reason: z.string().optional(),
        leavesAt: z.coerce.date(),
        returnsAt: z.coerce.date().optional(),
      }),
      req.body,
    );
    if (body.returnsAt && body.returnsAt < body.leavesAt) {
      throw badRequest("Return time cannot be before departure");
    }
    const created = await prisma.boardingMovement.create({
      data: { ...body, recordedById: req.user!.id },
    });
    await audit(req, {
      action: "BOARDING_MOVEMENT_RECORDED",
      entityType: "BoardingMovement",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/movements/:id/return",
  MANAGE,
  asyncHandler(async (req, res) => {
    const updated = await prisma.boardingMovement.update({
      where: { id: param(req, "id") },
      data: { returnsAt: new Date() },
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- inspections
router.get(
  "/inspections",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.boardingInspection.findMany({
        orderBy: { inspectedAt: "desc" },
        take: 100,
        include: {
          dormitory: { select: { name: true } },
          inspector: { select: { name: true } },
        },
      }),
    );
  }),
);

router.post(
  "/inspections",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        dormitoryId: z.string(),
        outcome: z.enum(["PASS", "NEEDS_ATTENTION", "FAIL"]),
        score: z.number().min(0).max(100).optional(),
        findings: z.string().optional(),
        actions: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.boardingInspection.create({
      data: { ...body, inspectorId: req.user!.id },
    });
    await audit(req, {
      action: "BOARDING_INSPECTION_RECORDED",
      entityType: "BoardingInspection",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- incidents
router.get(
  "/incidents",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.boardingIncident.findMany({
        orderBy: { occurredAt: "desc" },
        take: 100,
        include: {
          dormitory: { select: { name: true } },
          reportedBy: { select: { name: true } },
        },
      }),
    );
  }),
);

router.post(
  "/incidents",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        dormitoryId: z.string().optional(),
        studentId: z.string().optional(),
        category: z.string().min(2),
        severity: z
          .enum(["MINOR", "MODERATE", "SERIOUS", "CRITICAL"])
          .default("MINOR"),
        description: z.string().min(5),
        actionTaken: z.string().optional(),
        occurredAt: z.coerce.date().optional(),
      }),
      req.body,
    );
    const created = await prisma.boardingIncident.create({
      data: { ...body, reportedById: req.user!.id },
    });
    await audit(req, {
      action: "BOARDING_INCIDENT_RECORDED",
      entityType: "BoardingIncident",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- summary
router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [dormitories, beds, occupied, openIncidents, recentInspections] =
      await Promise.all([
        prisma.dormitory.count({ where: { isActive: true } }),
        prisma.bed.count(),
        prisma.bed.count({ where: { isOccupied: true } }),
        prisma.boardingIncident.count({ where: { resolvedAt: null } }),
        prisma.boardingInspection.findMany({
          orderBy: { inspectedAt: "desc" },
          take: 5,
          include: { dormitory: { select: { name: true } } },
        }),
      ]);
    ok(res, {
      dormitories,
      totalBeds: beds,
      occupied,
      available: beds - occupied,
      occupancyRate: beds ? Math.round((occupied / beds) * 100) : 0,
      openIncidents,
      recentInspections,
    });
  }),
);

export default router;
