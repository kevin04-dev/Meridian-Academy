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
  round2,
} from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate, allowRoles, isAdmin } from "../middleware/auth.js";

/**
 * Teacher performance management.
 *
 * Evaluations combine several institutional criteria — workload, lesson
 * completion, attendance, syllabus coverage and academic outcomes — each
 * weighted by configurable criteria stored on the appraisal record. Academic
 * results are one input, not the only one.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("staff.performance");
const MANAGE = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
);

export const DEFAULT_CRITERIA = [
  { key: "punctuality", label: "Punctuality & attendance", weight: 15 },
  { key: "planning", label: "Lesson planning & preparation", weight: 15 },
  { key: "delivery", label: "Classroom delivery & engagement", weight: 20 },
  { key: "assessment", label: "Assessment & feedback", weight: 15 },
  { key: "syllabus", label: "Syllabus coverage", weight: 15 },
  { key: "outcomes", label: "Student academic outcomes", weight: 10 },
  {
    key: "professionalism",
    label: "Professional conduct & collaboration",
    weight: 10,
  },
];

// ---------------------------------------------------------------- workload & metrics
router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();

    const where = {
      employmentStatus: "ACTIVE" as const,
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              {
                staffNumber: { contains: search, mode: "insensitive" as const },
              },
            ],
          }
        : {}),
    };

    const [staff, total] = await Promise.all([
      prisma.staff.findMany({
        where,
        skip,
        take,
        orderBy: [{ lastName: "asc" }],
        include: {
          user: { select: { name: true, role: true, email: true } },
          departments: { include: { department: { select: { name: true } } } },
          assignments: {
            include: {
              subject: { select: { id: true, name: true } },
              class: { select: { id: true, name: true } },
            },
          },
          attendance: {
            where: { date: { gte: new Date(Date.now() - 60 * 86400000) } },
            select: { status: true },
          },
          appraisals: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              period: true,
              status: true,
              overallScore: true,
            },
          },
          timetablePeriods: {
            where: { timetable: { status: "PUBLISHED" } },
            select: { id: true },
          },
        },
      }),
      prisma.staff.count({ where }),
    ]);

    const data = staff.map((s) => {
      const present = s.attendance.filter(
        (a) => a.status === "PRESENT" || a.status === "LATE",
      ).length;
      return {
        id: s.id,
        staffNumber: s.staffNumber,
        name: `${s.firstName} ${s.lastName}`,
        jobTitle: s.jobTitle,
        isTeaching: s.isTeaching,
        user: s.user,
        departments: s.departments.map((d) => d.department.name),
        subjects: [...new Set(s.assignments.map((a) => a.subject.name))],
        classes: [...new Set(s.assignments.map((a) => a.class.name))],
        weeklyLessons: s.assignments.reduce((a, x) => a + x.lessonsPerWeek, 0),
        scheduledPeriods: s.timetablePeriods.length,
        attendancePercent: s.attendance.length
          ? round2((present / s.attendance.length) * 100)
          : null,
        latestAppraisal: s.appraisals[0] ?? null,
      };
    });

    res.json(paginated(data, total, page, pageSize));
  }),
);

/** Detailed profile: workload, coverage, results and appraisal history. */
router.get(
  "/:staffId",
  VIEW,
  asyncHandler(async (req, res) => {
    const staffId = param(req, "staffId");
    const staff = await prisma.staff.findUnique({
      where: { id: staffId },
      include: {
        user: { select: { name: true, role: true, email: true } },
        departments: { include: { department: { select: { name: true } } } },
        assignments: {
          include: {
            subject: { select: { id: true, name: true } },
            class: { select: { id: true, name: true } },
          },
        },
        attendance: {
          where: { date: { gte: new Date(Date.now() - 90 * 86400000) } },
          orderBy: { date: "desc" },
        },
        appraisals: {
          orderBy: { createdAt: "desc" },
          include: { reviewer: { select: { name: true } } },
        },
        professionalDevelopment: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!staff) throw notFound("Staff member not found");

    // Academic outcomes for the subjects/classes this teacher is assigned.
    const subjectIds = [...new Set(staff.assignments.map((a) => a.subjectId))];
    const classIds = [...new Set(staff.assignments.map((a) => a.classId))];
    const examSubjects = await prisma.examinationSubject.findMany({
      where: { subjectId: { in: subjectIds }, classId: { in: classIds } },
      include: {
        subject: { select: { name: true } },
        examination: { select: { title: true, startsAt: true } },
        marks: { select: { score: true } },
      },
    });
    const outcomes = examSubjects.map((e) => {
      const scores = e.marks
        .map((m) => m.score)
        .filter((v): v is number => v !== null);
      const avg = scores.length
        ? scores.reduce((a, b) => a + b, 0) / scores.length
        : 0;
      return {
        examination: e.examination.title,
        subject: e.subject.name,
        classId: e.classId,
        average: round2(avg),
        averagePercent: round2((avg / e.maxScore) * 100),
        entries: scores.length,
        passRate: scores.length
          ? round2(
              (scores.filter((s) => (s / e.maxScore) * 100 >= 50).length /
                scores.length) *
                100,
            )
          : 0,
      };
    });

    // Syllabus coverage for the teacher's department(s).
    const departmentIds = staff.departments.map((d) => d.departmentId);
    const coverage = await prisma.syllabusCoverage.findMany({
      where: {
        topic: {
          syllabus: { subject: { departmentId: { in: departmentIds } } },
        },
      },
      select: { status: true },
    });
    const coverageSummary = {
      total: coverage.length,
      completed: coverage.filter((c) => c.status === "COMPLETED").length,
      inProgress: coverage.filter((c) => c.status === "IN_PROGRESS").length,
      behind: coverage.filter((c) => c.status === "BEHIND").length,
    };

    const present = staff.attendance.filter(
      (a) => a.status === "PRESENT" || a.status === "LATE",
    ).length;

    ok(res, {
      ...staff,
      summary: {
        weeklyLessons: staff.assignments.reduce(
          (a, x) => a + x.lessonsPerWeek,
          0,
        ),
        subjects: [...new Set(staff.assignments.map((a) => a.subject.name))],
        classes: [...new Set(staff.assignments.map((a) => a.class.name))],
        attendancePercent: staff.attendance.length
          ? round2((present / staff.attendance.length) * 100)
          : null,
      },
      outcomes,
      coverage: coverageSummary,
      criteria: DEFAULT_CRITERIA,
    });
  }),
);

// ---------------------------------------------------------------- appraisals
router.get(
  "/appraisals",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = req.query.status as string | undefined;
    const where = status ? { status: status as never } : {};
    const [data, total] = await Promise.all([
      prisma.staffAppraisal.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          staff: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              staffNumber: true,
              jobTitle: true,
            },
          },
          reviewer: { select: { name: true } },
        },
      }),
      prisma.staffAppraisal.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

const appraisalSchema = z.object({
  staffId: z.string(),
  period: z.string().min(3),
  academicYearId: z.string().optional(),
  termId: z.string().optional(),
  criteria: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        weight: z.number().min(0).max(100),
        score: z.number().min(0).max(100),
        comment: z.string().optional(),
      }),
    )
    .min(1),
  strengths: z.string().optional(),
  improvements: z.string().optional(),
  goals: z.string().optional(),
});

/** Weighted score: sum(score × weight) / sum(weight). */
function weightedScore(criteria: { weight: number; score: number }[]) {
  const weightTotal = criteria.reduce((a, c) => a + c.weight, 0);
  if (weightTotal === 0) return 0;
  const total = criteria.reduce((a, c) => a + c.score * c.weight, 0);
  return round2(total / weightTotal);
}

router.post(
  "/appraisals",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(appraisalSchema, req.body);
    const existing = await prisma.staffAppraisal.findUnique({
      where: { staffId_period: { staffId: body.staffId, period: body.period } },
    });
    if (existing)
      throw conflict(
        "An appraisal already exists for this staff member and period",
      );

    const overall = weightedScore(body.criteria);
    const created = await prisma.staffAppraisal.create({
      data: {
        staffId: body.staffId,
        period: body.period,
        academicYearId: body.academicYearId,
        termId: body.termId,
        criteria: body.criteria,
        overallScore: overall,
        strengths: body.strengths,
        improvements: body.improvements,
        goals: body.goals,
        reviewerId: req.user!.id,
        status: "SUBMITTED",
      },
    });
    await audit(req, {
      action: "APPRAISAL_CREATED",
      entityType: "StaffAppraisal",
      entityId: created.id,
      metadata: { staffId: body.staffId, overall },
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/appraisals/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        criteria: appraisalSchema.shape.criteria.optional(),
        strengths: z.string().optional(),
        improvements: z.string().optional(),
        goals: z.string().optional(),
        status: z
          .enum(["DRAFT", "SUBMITTED", "REVIEWED", "ACKNOWLEDGED", "FINALIZED"])
          .optional(),
      }),
      req.body,
    );
    const current = await prisma.staffAppraisal.findUnique({
      where: { id: param(req, "id") },
    });
    if (!current) throw notFound("Appraisal not found");
    const updated = await prisma.staffAppraisal.update({
      where: { id: current.id },
      data: {
        ...body,
        overallScore: body.criteria ? weightedScore(body.criteria) : undefined,
        reviewedAt: new Date(),
        acknowledgedAt: body.status === "ACKNOWLEDGED" ? new Date() : undefined,
      },
    });
    await audit(req, {
      action: "APPRAISAL_UPDATED",
      entityType: "StaffAppraisal",
      entityId: updated.id,
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- professional development
router.get(
  "/:staffId/professional-development",
  VIEW,
  asyncHandler(async (req, res) => {
    ok(
      res,
      await prisma.professionalDevelopment.findMany({
        where: { staffId: param(req, "staffId") },
        orderBy: { createdAt: "desc" },
      }),
    );
  }),
);

router.post(
  "/:staffId/professional-development",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        provider: z.string().optional(),
        type: z.string().default("TRAINING"),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        hours: z.number().nonnegative().optional(),
        certificate: z.string().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.professionalDevelopment.create({
      data: { ...body, staffId: param(req, "staffId") },
    });
    await audit(req, {
      action: "PROFESSIONAL_DEVELOPMENT_RECORDED",
      entityType: "ProfessionalDevelopment",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

/** Suggested score per criterion, computed from real records (advisory). */
router.get(
  "/:staffId/suggested-scores",
  VIEW,
  asyncHandler(async (req, res) => {
    const staffId = param(req, "staffId");
    const staff = await prisma.staff.findUnique({
      where: { id: staffId },
      include: {
        assignments: true,
        attendance: {
          where: { date: { gte: new Date(Date.now() - 60 * 86400000) } },
        },
        departments: true,
      },
    });
    if (!staff) throw notFound("Staff member not found");

    const present = staff.attendance.filter(
      (a) => a.status === "PRESENT" || a.status === "LATE",
    ).length;
    const attendance = staff.attendance.length
      ? Math.min(100, Math.round((present / staff.attendance.length) * 100))
      : 60;

    const subjectIds = [...new Set(staff.assignments.map((a) => a.subjectId))];
    const classIds = [...new Set(staff.assignments.map((a) => a.classId))];
    const marks = await prisma.studentMark.findMany({
      where: {
        score: { not: null },
        examinationSubject: {
          subjectId: { in: subjectIds },
          classId: { in: classIds },
        },
      },
      include: { examinationSubject: { select: { maxScore: true } } },
    });
    const percents = marks.map(
      (m) => ((m.score ?? 0) / m.examinationSubject.maxScore) * 100,
    );
    const outcomes = percents.length
      ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length)
      : 60;

    const coverage = await prisma.syllabusCoverage.findMany({
      where: {
        topic: {
          syllabus: {
            subject: {
              departmentId: {
                in: staff.departments.map((d) => d.departmentId),
              },
            },
          },
        },
      },
      select: { status: true },
    });
    const syllabus = coverage.length
      ? Math.round(
          ((coverage.filter((c) => c.status === "COMPLETED").length +
            coverage.filter((c) => c.status === "IN_PROGRESS").length * 0.5) /
            coverage.length) *
            100,
        )
      : 60;

    ok(res, {
      criteria: DEFAULT_CRITERIA.map((c) => ({
        ...c,
        suggested:
          c.key === "punctuality"
            ? attendance
            : c.key === "outcomes"
              ? outcomes
              : c.key === "syllabus"
                ? syllabus
                : null,
      })),
      note: "Suggested values are derived from attendance, syllabus coverage and examination results. All other criteria require professional judgement.",
    });
  }),
);

export default router;
