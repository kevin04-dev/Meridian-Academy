import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { asyncHandler, ok, parse, param } from "../lib/http.js";
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const GAMES = allowRoles("ADMINISTRATOR", "GAMES_TEACHER");
const SPORTS_VIEW = allowRoles(
  "ADMINISTRATOR",
  "GAMES_TEACHER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "CLASS_TEACHER",
  "SENIOR_TEACHER",
);

// ---------------------------------------------------------------- Sports
router.get(
  "/",
  SPORTS_VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.sport.findMany({
        orderBy: { name: "asc" },
        include: { _count: { select: { teams: true } } },
      }),
    );
  }),
);

router.post(
  "/",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ name: z.string().min(2), season: z.string().optional() }),
      req.body,
    );
    ok(res, await prisma.sport.create({ data: body }), 201);
  }),
);

// ---------------------------------------------------------------- Teams
router.get(
  "/teams",
  SPORTS_VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.sportsTeam.findMany({
      orderBy: { name: "asc" },
      include: {
        sport: { select: { id: true, name: true } },
        coach: { select: { id: true, name: true } },
        _count: { select: { members: true, fixtures: true } },
      },
    });
    ok(res, data);
  }),
);

router.get(
  "/teams/:id",
  SPORTS_VIEW,
  asyncHandler(async (req, res) => {
    const team = await prisma.sportsTeam.findUnique({
      where: { id: param(req, 'id') },
      include: {
        sport: true,
        coach: { select: { name: true } },
        members: {
          where: { isActive: true },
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
        fixtures: { orderBy: { scheduledAt: "desc" }, take: 20 },
        trainings: {
          orderBy: { startsAt: "desc" },
          take: 20,
          include: { _count: { select: { attendance: true } } },
        },
      },
    });
    if (!team) throw notFound("Team not found");
    ok(res, team);
  }),
);

router.post(
  "/teams",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        sportId: z.string(),
        coachId: z.string().optional(),
        category: z.string().optional(),
      }),
      req.body,
    );
    const team = await prisma.sportsTeam.create({
      data: body,
      include: { sport: true },
    });
    await audit(req, {
      action: "SPORTS_TEAM_CREATED",
      entityType: "SportsTeam",
      entityId: team.id,
    });
    ok(res, team, 201);
  }),
);

router.post(
  "/teams/:id/members",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ studentId: z.string(), position: z.string().optional() }),
      req.body,
    );
    const member = await prisma.teamMembership.upsert({
      where: {
        teamId_studentId: { teamId: param(req, 'id'), studentId: body.studentId },
      },
      update: { isActive: true, position: body.position },
      create: {
        teamId: param(req, 'id'),
        studentId: body.studentId,
        position: body.position,
      },
      include: { student: { select: { firstName: true, lastName: true } } },
    });
    await audit(req, {
      action: "SPORTS_MEMBER_ADDED",
      entityType: "SportsTeam",
      entityId: param(req, 'id'),
    });
    ok(res, member, 201);
  }),
);

router.delete(
  "/teams/:id/members/:studentId",
  GAMES,
  asyncHandler(async (req, res) => {
    await prisma.teamMembership.update({
      where: {
        teamId_studentId: {
          teamId: param(req, 'id'),
          studentId: param(req, 'studentId'),
        },
      },
      data: { isActive: false },
    });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- Fixtures
router.get(
  "/fixtures",
  SPORTS_VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.sportsFixture.findMany({
      orderBy: { scheduledAt: "desc" },
      include: {
        team: {
          select: { id: true, name: true, sport: { select: { name: true } } },
        },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/fixtures",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        teamId: z.string(),
        opponent: z.string().min(2),
        venue: z.string().optional(),
        competition: z.string().optional(),
        scheduledAt: z.coerce.date(),
      }),
      req.body,
    );
    const fixture = await prisma.sportsFixture.create({
      data: body,
      include: { team: { select: { name: true } } },
    });
    await audit(req, {
      action: "SPORTS_FIXTURE_CREATED",
      entityType: "SportsFixture",
      entityId: fixture.id,
    });
    ok(res, fixture, 201);
  }),
);

router.patch(
  "/fixtures/:id/result",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        homeScore: z.number().int().nonnegative(),
        awayScore: z.number().int().nonnegative(),
        resultNotes: z.string().optional(),
      }),
      req.body,
    );
    const fixture = await prisma.sportsFixture.update({
      where: { id: param(req, 'id') },
      data: { ...body, status: "PLAYED" },
    });
    await audit(req, {
      action: "SPORTS_RESULT_RECORDED",
      entityType: "SportsFixture",
      entityId: fixture.id,
      metadata: body,
    });
    ok(res, fixture);
  }),
);

// ---------------------------------------------------------------- Training
router.post(
  "/trainings",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        teamId: z.string(),
        title: z.string().min(3),
        venue: z.string().optional(),
        startsAt: z.coerce.date(),
        endsAt: z.coerce.date().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const session = await prisma.trainingSession.create({ data: body });
    await audit(req, {
      action: "TRAINING_SESSION_CREATED",
      entityType: "TrainingSession",
      entityId: session.id,
    });
    ok(res, session, 201);
  }),
);

router.post(
  "/trainings/:id/attendance",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        records: z
          .array(
            z.object({
              studentId: z.string(),
              status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]),
            }),
          )
          .min(1),
      }),
      req.body,
    );
    const result = await prisma.$transaction(
      body.records.map((r) =>
        prisma.sportsAttendance.upsert({
          where: {
            sessionId_studentId: {
              sessionId: param(req, 'id'),
              studentId: r.studentId,
            },
          },
          update: { status: r.status },
          create: {
            sessionId: param(req, 'id'),
            studentId: r.studentId,
            status: r.status,
          },
        }),
      ),
    );
    ok(res, { saved: result.length });
  }),
);

// ---------------------------------------------------------------- Equipment
router.get(
  "/equipment",
  SPORTS_VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.equipment.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { allocations: true } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/equipment",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        category: z.string().optional(),
        quantity: z.number().int().min(1),
        condition: z.string().optional(),
      }),
      req.body,
    );
    ok(res, await prisma.equipment.create({ data: body }), 201);
  }),
);

router.post(
  "/equipment/:id/allocate",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string().optional(),
        teamId: z.string().optional(),
        quantity: z.number().int().min(1).default(1),
      }),
      req.body,
    );
    const allocation = await prisma.$transaction(async (tx) => {
      const created = await tx.equipmentAllocation.create({
        data: { ...body, equipmentId: param(req, 'id') },
      });
      await tx.equipmentTransaction.create({
        data: {
          equipmentId: param(req, 'id'),
          action: "ISSUED",
          quantity: body.quantity,
          actorId: req.user!.id,
        },
      });
      return created;
    });
    await audit(req, {
      action: "EQUIPMENT_ALLOCATED",
      entityType: "Equipment",
      entityId: param(req, 'id'),
      metadata: body,
    });
    ok(res, allocation, 201);
  }),
);

router.post(
  "/equipment/allocations/:id/return",
  GAMES,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        condition: z.string().optional(),
        damaged: z.boolean().optional(),
        lost: z.boolean().optional(),
      }),
      req.body,
    );
    const allocation = await prisma.equipmentAllocation.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!allocation) throw notFound("Allocation not found");
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.equipmentAllocation.update({
        where: { id: allocation.id },
        data: { returnedAt: new Date(), condition: body.condition },
      });
      await tx.equipmentTransaction.create({
        data: {
          equipmentId: allocation.equipmentId,
          action: body.lost ? "LOST" : body.damaged ? "DAMAGED" : "RETURNED",
          quantity: allocation.quantity,
          actorId: req.user!.id,
        },
      });
      return updated;
    });
    await audit(req, {
      action: "EQUIPMENT_RETURNED",
      entityType: "EquipmentAllocation",
      entityId: allocation.id,
      metadata: body,
    });
    ok(res, result);
  }),
);

// ---------------------------------------------------------------- Dashboard
router.get(
  "/dashboard",
  SPORTS_VIEW,
  asyncHandler(async (_req, res) => {
    const [
      teams,
      participants,
      upcoming,
      recent,
      trainings,
      equipment,
      outstanding,
    ] = await Promise.all([
      prisma.sportsTeam.count({ where: { isActive: true } }),
      prisma.teamMembership.count({ where: { isActive: true } }),
      prisma.sportsFixture.count({
        where: { status: "SCHEDULED", scheduledAt: { gte: new Date() } },
      }),
      prisma.sportsFixture.findMany({
        where: { status: "PLAYED" },
        orderBy: { scheduledAt: "desc" },
        take: 5,
        include: { team: { select: { name: true } } },
      }),
      prisma.trainingSession.count({
        where: { startsAt: { gte: new Date() } },
      }),
      prisma.equipment.count(),
      prisma.equipmentAllocation.count({ where: { returnedAt: null } }),
    ]);
    ok(res, {
      teams,
      participants,
      upcomingFixtures: upcoming,
      recentResults: recent,
      upcomingTrainings: trainings,
      equipmentItems: equipment,
      outstandingEquipment: outstanding,
    });
  }),
);

/** Student's own sports participation. */
router.get(
  "/my",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId) return ok(res, { teams: [], fixtures: [] });
    const memberships = await prisma.teamMembership.findMany({
      where: { studentId: req.user!.studentId, isActive: true },
      include: {
        team: {
          include: {
            sport: true,
            fixtures: { orderBy: { scheduledAt: "desc" }, take: 5 },
          },
        },
      },
    });
    ok(res, memberships);
  }),
);

export default router;
