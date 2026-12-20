import {
  Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import {
  asyncHandler,
  ok,
  overlaps,
  param,
  parse,
  timeToMinutes,
  queryString,
} from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const VIEW = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
  "STUDENT",
);

const periodSchema = z.object({
  dayOfWeek: z.number().int().min(1).max(7),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  subjectId: z.string().optional(),
  classId: z.string().optional(),
  teacherId: z.string().optional(),
  classroomId: z.string().optional(),
  isBreak: z.boolean().optional(),
  label: z.string().optional(),
});

interface ConflictResult {
  type: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  description: string;
  dayOfWeek?: number;
  startTime?: string;
}

/** Detects scheduling conflicts for a set of periods against school settings. */
async function detectConflicts(
  periods: z.infer<typeof periodSchema>[],
  settings: {
    schoolStartTime: string;
    schoolEndTime: string;
    breakStartTime: string;
    breakEndTime: string;
  },
): Promise<ConflictResult[]> {
  const conflicts: ConflictResult[] = [];
  const lessons = periods.filter((p) => !p.isBreak);

  for (let i = 0; i < lessons.length; i++) {
    const a = lessons[i];
    if (timeToMinutes(a.endTime) <= timeToMinutes(a.startTime)) {
      conflicts.push({
        type: "OUTSIDE_SCHOOL_HOURS",
        severity: "CRITICAL",
        description: `Period ${a.startTime}-${a.endTime} has an invalid time range`,
        dayOfWeek: a.dayOfWeek,
        startTime: a.startTime,
      });
    }
    if (
      timeToMinutes(a.startTime) < timeToMinutes(settings.schoolStartTime) ||
      timeToMinutes(a.endTime) > timeToMinutes(settings.schoolEndTime)
    ) {
      conflicts.push({
        type: "OUTSIDE_SCHOOL_HOURS",
        severity: "WARNING",
        description: `Lesson at ${a.startTime} on day ${a.dayOfWeek} falls outside school hours`,
        dayOfWeek: a.dayOfWeek,
        startTime: a.startTime,
      });
    }
    if (
      overlaps(
        a.startTime,
        a.endTime,
        settings.breakStartTime,
        settings.breakEndTime,
      )
    ) {
      conflicts.push({
        type: "BREAK_TIME",
        severity: "WARNING",
        description: `Lesson at ${a.startTime} on day ${a.dayOfWeek} overlaps the break`,
        dayOfWeek: a.dayOfWeek,
        startTime: a.startTime,
      });
    }

    for (let j = i + 1; j < lessons.length; j++) {
      const b = lessons[j];
      if (a.dayOfWeek !== b.dayOfWeek) continue;
      if (!overlaps(a.startTime, a.endTime, b.startTime, b.endTime)) continue;

      if (a.teacherId && a.teacherId === b.teacherId) {
        conflicts.push({
          type: "TEACHER_DOUBLE_BOOKED",
          severity: "CRITICAL",
          description: `Teacher is double-booked on day ${a.dayOfWeek} at ${a.startTime}`,
          dayOfWeek: a.dayOfWeek,
          startTime: a.startTime,
        });
      }
      if (a.classId && a.classId === b.classId) {
        conflicts.push({
          type: "CLASS_DOUBLE_BOOKED",
          severity: "CRITICAL",
          description: `Class is double-booked on day ${a.dayOfWeek} at ${a.startTime}`,
          dayOfWeek: a.dayOfWeek,
          startTime: a.startTime,
        });
      }
      if (a.classroomId && a.classroomId === b.classroomId) {
        conflicts.push({
          type: "ROOM_DOUBLE_BOOKED",
          severity: "CRITICAL",
          description: `Room is double-booked on day ${a.dayOfWeek} at ${a.startTime}`,
          dayOfWeek: a.dayOfWeek,
          startTime: a.startTime,
        });
      }
    }
  }
  return conflicts;
}

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.timetable.findMany({
      where: {
        ...(req.query.academicYearId
          ? { academicYearId: queryString(req, 'academicYearId') }
          : {}),
        ...(req.query.classId ? { classId: queryString(req, 'classId') } : {}),
        ...(req.query.status
          ? { status: queryString(req, 'status') as never }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }],
      include: {
        class: { select: { id: true, name: true } },
        academicYear: { select: { name: true } },
        _count: { select: { periods: true, conflicts: true } },
      },
    });
    ok(res, data);
  }),
);

/** Teacher's own timetable. */
router.get(
  "/my/schedule",
  asyncHandler(async (req, res) => {
    // Non-teaching staff and administrators have no teaching schedule.
    if (!req.user!.staffId) return ok(res, []);
    const periods = await prisma.timetablePeriod.findMany({
      where: {
        teacherId: req.user!.staffId,
        timetable: { status: "PUBLISHED" },
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      include: {
        subject: { select: { name: true, code: true } },
        class: { select: { name: true } },
        classroom: { select: { name: true } },
      },
    });
    ok(res, periods);
  }),
);

/** Student's class timetable. */
router.get(
  "/my/class-schedule",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw badRequest("No student record linked to this account");
    const student = await prisma.student.findUnique({
      where: { id: req.user!.studentId },
      select: { classId: true },
    });
    if (!student?.classId) return ok(res, []);
    const periods = await prisma.timetablePeriod.findMany({
      where: { classId: student.classId, timetable: { status: "PUBLISHED" } },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      include: {
        subject: { select: { name: true, code: true } },
        teacher: { select: { firstName: true, lastName: true } },
        classroom: { select: { name: true } },
      },
    });
    ok(res, periods);
  }),
);

router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const timetable = await prisma.timetable.findUnique({
      where: { id: param(req, 'id') },
      include: {
        class: { select: { id: true, name: true } },
        academicYear: { select: { name: true } },
        periods: {
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          include: {
            subject: { select: { id: true, name: true, code: true } },
            class: { select: { id: true, name: true } },
            teacher: { select: { id: true, firstName: true, lastName: true } },
            classroom: { select: { id: true, name: true } },
          },
        },
        conflicts: { where: { resolved: false } },
        reviews: {
          include: { reviewer: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!timetable) throw notFound("Timetable not found");
    ok(res, timetable);
  }),
);

router.post(
  "/",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(3),
        type: z.enum(["LESSON", "EXAMINATION"]).default("LESSON"),
        academicYearId: z.string(),
        termId: z.string().optional(),
        classId: z.string().optional(),
        periods: z.array(periodSchema).optional(),
      }),
      req.body,
    );

    const settings = (await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    })) ?? {
      schoolStartTime: "08:00",
      schoolEndTime: "16:00",
      breakStartTime: "10:20",
      breakEndTime: "10:40",
    };

    const conflicts = body.periods
      ? await detectConflicts(
          body.periods.map((p) => ({
            ...p,
            subjectId: p.subjectId ?? undefined,
            classId: p.classId ?? undefined,
            teacherId: p.teacherId ?? undefined,
            classroomId: p.classroomId ?? undefined,
            label: p.label ?? undefined,
          })),
          settings,
        )
      : [];

    const timetable = await prisma.$transaction(async (tx) => {
      const created = await tx.timetable.create({
        data: {
          name: body.name,
          type: body.type,
          academicYearId: body.academicYearId,
          termId: body.termId,
          classId: body.classId,
          createdById: req.user!.id,
          periods: body.periods ? { create: body.periods } : undefined,
          conflicts: conflicts.length
            ? {
                create: conflicts.map((c) => ({
                  type: c.type as never,
                  severity: c.severity as never,
                  description: c.description,
                  dayOfWeek: c.dayOfWeek,
                  startTime: c.startTime,
                })),
              }
            : undefined,
        },
        include: { periods: true, conflicts: true },
      });
      return created;
    });

    await audit(req, {
      action: "TIMETABLE_CREATED",
      entityType: "Timetable",
      entityId: timetable.id,
      metadata: { conflicts: conflicts.length },
    });
    ok(res, timetable, 201);
  }),
);

router.post(
  "/:id/periods",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const body = parse(periodSchema, req.body);
    const timetable = await prisma.timetable.findUnique({
      where: { id: param(req, 'id') },
      include: { periods: true },
    });
    if (!timetable) throw notFound("Timetable not found");
    if (["APPROVED", "PUBLISHED"].includes(timetable.status)) {
      throw conflict(
        "This timetable is approved. Create a new version to make changes.",
      );
    }
    const period = await prisma.timetablePeriod.create({
      data: { ...body, timetableId: timetable.id },
    });
    await audit(req, {
      action: "TIMETABLE_PERIOD_ADDED",
      entityType: "Timetable",
      entityId: timetable.id,
    });
    ok(res, period, 201);
  }),
);

router.delete(
  "/:id/periods/:periodId",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    await prisma.timetablePeriod.delete({ where: { id: param(req, 'periodId') } });
    ok(res, { success: true });
  }),
);

/** Re-runs conflict detection and stores the results. */
router.post(
  "/:id/check-conflicts",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const timetable = await prisma.timetable.findUnique({
      where: { id: param(req, 'id') },
      include: { periods: true },
    });
    if (!timetable) throw notFound("Timetable not found");
    const settings = (await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    })) ?? {
      schoolStartTime: "08:00",
      schoolEndTime: "16:00",
      breakStartTime: "10:20",
      breakEndTime: "10:40",
    };
    const conflicts = await detectConflicts(
      timetable.periods.map((p) => ({
        dayOfWeek: p.dayOfWeek,
        startTime: p.startTime,
        endTime: p.endTime,
        subjectId: p.subjectId ?? undefined,
        classId: p.classId ?? undefined,
        teacherId: p.teacherId ?? undefined,
        classroomId: p.classroomId ?? undefined,
        isBreak: p.isBreak,
        label: p.label ?? undefined,
      })),
      settings,
    );

    await prisma.$transaction([
      prisma.timetableConflict.deleteMany({
        where: { timetableId: timetable.id, resolved: false },
      }),
      ...(conflicts.length
        ? [
            prisma.timetableConflict.createMany({
              data: conflicts.map((c) => ({
                timetableId: timetable.id,
                type: c.type as never,
                severity: c.severity as never,
                description: c.description,
                dayOfWeek: c.dayOfWeek,
                startTime: c.startTime,
              })),
            }),
          ]
        : []),
    ]);

    await audit(req, {
      action: "TIMETABLE_CONFLICTS_CHECKED",
      entityType: "Timetable",
      entityId: timetable.id,
      metadata: { conflicts: conflicts.length },
    });
    ok(res, { conflicts });
  }),
);

router.post(
  "/:id/submit",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const timetable = await prisma.timetable.update({
      where: { id: param(req, 'id') },
      data: { status: "SUBMITTED" },
    });
    await audit(req, {
      action: "TIMETABLE_SUBMITTED",
      entityType: "Timetable",
      entityId: timetable.id,
    });
    ok(res, timetable);
  }),
);

router.post(
  "/:id/review",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        decision: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]),
        comments: z.string().optional(),
        overrideReason: z.string().optional(),
      }),
      req.body,
    );
    const timetable = await prisma.timetable.findUnique({
      where: { id: param(req, 'id') },
      include: { conflicts: { where: { resolved: false } } },
    });
    if (!timetable) throw notFound("Timetable not found");

    const critical = timetable.conflicts.filter(
      (c) => c.severity === "CRITICAL",
    );
    if (
      body.decision === "APPROVED" &&
      critical.length &&
      !body.overrideReason
    ) {
      throw conflict(
        `Cannot approve: ${critical.length} unresolved critical conflict(s). Provide an override reason to proceed.`,
      );
    }

    const status =
      body.decision === "APPROVED"
        ? "APPROVED"
        : body.decision === "REJECTED"
          ? "CHANGES_REQUESTED"
          : "CHANGES_REQUESTED";
    const updated = await prisma.$transaction(async (tx) => {
      await tx.timetableReview.create({
        data: {
          timetableId: timetable.id,
          reviewerId: req.user!.id,
          decision: body.decision,
          comments: body.comments,
        },
      });
      if (body.overrideReason) {
        await tx.timetableConflict.updateMany({
          where: { timetableId: timetable.id, resolved: false },
          data: {
            overrideReason: body.overrideReason,
            overriddenById: req.user!.id,
          },
        });
      }
      return tx.timetable.update({
        where: { id: timetable.id },
        data: {
          status,
          approvedById: body.decision === "APPROVED" ? req.user!.id : null,
          approvedAt: body.decision === "APPROVED" ? new Date() : null,
        },
      });
    });

    await audit(req, {
      action: `TIMETABLE_${body.decision}`,
      entityType: "Timetable",
      entityId: timetable.id,
      metadata: { override: !!body.overrideReason },
    });
    ok(res, updated);
  }),
);

router.post(
  "/:id/publish",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const timetable = await prisma.timetable.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!timetable) throw notFound("Timetable not found");
    if (timetable.status !== "APPROVED")
      throw badRequest("Only approved timetables can be published");
    const updated = await prisma.timetable.update({
      where: { id: timetable.id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
    await audit(req, {
      action: "TIMETABLE_PUBLISHED",
      entityType: "Timetable",
      entityId: timetable.id,
    });
    ok(res, updated);
  }),
);

/** Creates a new draft version from an existing timetable. */
router.post(
  "/:id/new-version",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const source = await prisma.timetable.findUnique({
      where: { id: param(req, 'id') },
      include: { periods: true },
    });
    if (!source) throw notFound("Timetable not found");
    const created = await prisma.timetable.create({
      data: {
        name: source.name,
        type: source.type,
        academicYearId: source.academicYearId,
        termId: source.termId,
        classId: source.classId,
        version: source.version + 1,
        parentId: source.id,
        createdById: req.user!.id,
        periods: {
          create: source.periods.map((p) => ({
            dayOfWeek: p.dayOfWeek,
            startTime: p.startTime,
            endTime: p.endTime,
            subjectId: p.subjectId,
            classId: p.classId,
            teacherId: p.teacherId,
            classroomId: p.classroomId,
            isBreak: p.isBreak,
            label: p.label,
          })),
        },
      },
      include: { periods: true },
    });
    await audit(req, {
      action: "TIMETABLE_VERSION_CREATED",
      entityType: "Timetable",
      entityId: created.id,
      metadata: { from: source.id },
    });
    ok(res, created, 201);
  }),
);


export default router;
