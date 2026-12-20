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
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import {
  authenticate,
  assertClassAccess,
  isAdmin,
} from "../middleware/auth.js";
import {
  analyseStudent,
  analyseClass,
  generateNarrative,
} from "../lib/analytics.js";

/**
 * Academic intelligence: risk detection, intervention tracking, class and
 * subject analysis. All figures come from stored marks — nothing is invented.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("analytics.view");
const MANAGE = requirePermission("interventions.manage");

// ---------------------------------------------------------------- school overview
router.get(
  "/overview",
  VIEW,
  asyncHandler(async (_req, res) => {
    const exams = await prisma.examination.findMany({
      where: { status: { in: ["APPROVED", "PUBLISHED"] } },
      orderBy: { startsAt: "desc" },
      take: 6,
      select: { id: true, title: true, startsAt: true, status: true },
    });

    const latest = exams[0];
    let bySubject: unknown[] = [];
    let narrative: string | null = null;

    if (latest) {
      const subjects = await prisma.examinationSubject.findMany({
        where: { examinationId: latest.id },
        include: {
          subject: {
            select: {
              name: true,
              code: true,
              department: { select: { name: true } },
            },
          },
          marks: { select: { score: true } },
        },
      });
      bySubject = subjects.map((s) => {
        const scores = s.marks
          .map((m) => m.score)
          .filter((v): v is number => v !== null);
        const avg = scores.length
          ? scores.reduce((a, b) => a + b, 0) / scores.length
          : 0;
        return {
          subject: s.subject.name,
          department: s.subject.department.name,
          average: round2(avg),
          averagePercent: round2((avg / s.maxScore) * 100),
          entries: scores.length,
        };
      });
    }

    // Risk distribution computed from one pass over the latest examination's
    // marks, so the overview stays fast on large cohorts.
    const distribution = { high: 0, moderate: 0, low: 0 };
    if (latest) {
      const cfg = await prisma.schoolSettings.findUnique({ where: { id: "singleton" } });
      const highT = cfg?.riskHighThreshold ?? 40;
      const modT = cfg?.riskModerateThreshold ?? 55;
      const marks = await prisma.studentMark.findMany({
        where: {
          score: { not: null },
          examinationSubject: { examinationId: latest.id },
          status: { in: ["SUBMITTED", "REVIEWED", "APPROVED", "PUBLISHED"] },
        },
        select: {
          studentId: true,
          score: true,
          examinationSubject: { select: { maxScore: true } },
        },
      });
      const totals = new Map<string, { total: number; max: number }>();
      for (const m of marks) {
        const e = totals.get(m.studentId) ?? { total: 0, max: 0 };
        e.total += (m.score ?? 0) / m.examinationSubject.maxScore;
        e.max += 1;
        totals.set(m.studentId, e);
      }
      for (const v of totals.values()) {
        const mean = v.max ? (v.total / v.max) * 100 : 0;
        if (mean < highT) distribution.high += 1;
        else if (mean < modT) distribution.moderate += 1;
        else distribution.low += 1;
      }
    }

    ok(res, {
      examinations: exams,
      latestExamination: latest ?? null,
      bySubject,
      riskDistribution: [
        { name: "High risk", value: distribution.high },
        { name: "Moderate risk", value: distribution.moderate },
        { name: "Low risk", value: distribution.low },
      ],
      narrative,
    });
  }),
);

// ---------------------------------------------------------------- risk register
router.get(
  "/risk",
  VIEW,
  asyncHandler(async (req, res) => {
    const level = queryString(req, "level");
    const classId = queryString(req, "classId");
    const search = String(req.query.search ?? "")
      .trim()
      .toLowerCase();

    const cfg = await prisma.schoolSettings.findUnique({ where: { id: "singleton" } });
    const thresholds = {
      high: cfg?.riskHighThreshold ?? 40,
      moderate: cfg?.riskModerateThreshold ?? 55,
      declinePoints: cfg?.riskDeclinePoints ?? 8,
      attendanceAlert: cfg?.attendanceAlertPercent ?? 80,
    };

    const students = await prisma.student.findMany({
      where: {
        status: "ACTIVE",
        ...(classId ? { classId } : {}),
        ...(!isAdmin(req) && req.user!.role === "CLASS_TEACHER"
          ? { classId: { in: req.user!.classIds } }
          : {}),
        ...(search
          ? {
              OR: [
                { firstName: { contains: search, mode: "insensitive" as const } },
                { lastName: { contains: search, mode: "insensitive" as const } },
                { admissionNumber: { contains: search, mode: "insensitive" as const } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        class: { select: { id: true, name: true } },
      },
      orderBy: [{ lastName: "asc" }],
      take: 400,
    });

    const results = [];
    for (const s of students) {
      const perf = await analyseStudent(s.id, { thresholds });
      if (!perf) continue;
      if (level && perf.risk.level !== level) continue;
      results.push({
        studentId: s.id,
        name: `${s.firstName} ${s.lastName}`,
        admissionNumber: s.admissionNumber,
        class: s.class,
        meanPercent: perf.currentMeanPercent,
        previousMeanPercent: perf.previousMeanPercent,
        changePoints: perf.changePoints,
        trend: perf.trend,
        attendancePercent: perf.attendancePercent,
        weakSubjects: perf.weakSubjects,
        risk: perf.risk,
      });
    }

    const order = { HIGH: 0, MODERATE: 1, LOW: 2 };
    results.sort(
      (a, b) =>
        order[a.risk.level] - order[b.risk.level] ||
        (a.meanPercent ?? 0) - (b.meanPercent ?? 0),
    );
    ok(res, results);
  }),
);

// ---------------------------------------------------------------- student analysis
router.get(
  "/students/:studentId",
  VIEW,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      select: { id: true, classId: true },
    });
    if (!student) throw notFound("Student not found");
    if (req.user!.role === "CLASS_TEACHER" && student.classId) {
      assertClassAccess(req, student.classId);
    }

    const performance = await analyseStudent(studentId);
    if (!performance) throw notFound("Student not found");
    const narrative = await generateNarrative(performance);
    const saved = await prisma.academicRiskAssessment.create({
      data: {
        studentId,
        examinationId: performance.examinations.at(-1)?.examinationId,
        level: performance.risk.level,
        score: performance.risk.score,
        meanPercent: performance.currentMeanPercent,
        previousMeanPercent: performance.previousMeanPercent,
        trend: performance.trend,
        reasons: performance.risk.reasons,
        weakSubjects: performance.weakSubjects,
        strongSubjects: performance.strongSubjects,
        attendancePercent: performance.attendancePercent,
      },
    });
    const interventions = await prisma.academicIntervention.findMany({
      where: { studentId },
      orderBy: { createdAt: "desc" },
      include: { reviewedBy: { select: { name: true } } },
    });
    ok(res, {
      ...performance,
      narrative,
      assessmentId: saved.id,
      interventions,
    });
  }),
);

/** Persists a batch of risk assessments for the current term. */
router.post(
  "/risk/recalculate",
  MANAGE,
  asyncHandler(async (req, res) => {
    const students = await prisma.student.findMany({
      where: { status: "ACTIVE" },
      select: { id: true },
    });
    let created = 0;
    for (const s of students) {
      const perf = await analyseStudent(s.id);
      if (!perf?.currentMeanPercent) continue;
      await prisma.academicRiskAssessment.create({
        data: {
          studentId: s.id,
          examinationId: perf.examinations.at(-1)?.examinationId,
          level: perf.risk.level,
          score: perf.risk.score,
          meanPercent: perf.currentMeanPercent,
          previousMeanPercent: perf.previousMeanPercent,
          trend: perf.trend,
          reasons: perf.risk.reasons,
          weakSubjects: perf.weakSubjects,
          strongSubjects: perf.strongSubjects,
          attendancePercent: perf.attendancePercent,
        },
      });
      created += 1;
    }
    await audit(req, {
      action: "RISK_ASSESSMENTS_GENERATED",
      entityType: "AcademicRiskAssessment",
      metadata: { count: created },
    });
    ok(res, { created });
  }),
);

// ---------------------------------------------------------------- interventions
router.get(
  "/interventions",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const where = {
      ...(status ? { status: status as never } : {}),
      ...(req.query.studentId
        ? { studentId: queryString(req, "studentId") }
        : {}),
      ...(!isAdmin(req) && req.user!.role === "CLASS_TEACHER"
        ? { student: { classId: { in: req.user!.classIds } } }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.academicIntervention.findMany({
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
          reviewedBy: { select: { name: true } },
        },
      }),
      prisma.academicIntervention.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/interventions",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        subjectId: z.string().optional(),
        assessmentId: z.string().optional(),
        title: z.string().min(3),
        recommendation: z.string().min(5),
        rationale: z.string().optional(),
        dueAt: z.coerce.date().optional(),
      }),
      req.body,
    );
    const created = await prisma.academicIntervention.create({ data: body });
    await audit(req, {
      action: "INTERVENTION_CREATED",
      entityType: "AcademicIntervention",
      entityId: created.id,
      metadata: { studentId: body.studentId },
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/interventions/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum([
            "PROPOSED",
            "ACCEPTED",
            "IN_PROGRESS",
            "COMPLETED",
            "DISMISSED",
          ])
          .optional(),
        reviewNotes: z.string().optional(),
      }),
      req.body,
    );
    const updated = await prisma.academicIntervention.update({
      where: { id: param(req, "id") },
      data: {
        ...body,
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        completedAt: body.status === "COMPLETED" ? new Date() : undefined,
      },
    });
    await audit(req, {
      action: "INTERVENTION_UPDATED",
      entityType: "AcademicIntervention",
      entityId: updated.id,
      metadata: body,
    });
    ok(res, updated);
  }),
);

/** Auto-proposes interventions from the current risk picture (advisory only). */
router.post(
  "/interventions/suggest",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ studentId: z.string() }), req.body);
    const perf = await analyseStudent(body.studentId);
    if (!perf) throw notFound("Student not found");

    const suggestions: string[] = [];
    for (const w of perf.weakSubjects) {
      suggestions.push(
        `Targeted remediation in ${w.subject} (${w.percent}%): weekly clinic, past-paper practice and a written progress check in two weeks.`,
      );
    }
    if (perf.attendancePercent !== null && perf.attendancePercent < 80) {
      suggestions.push(
        `Attendance follow-up (${perf.attendancePercent}%): contact the guardian, agree a re-entry plan and monitor daily for two weeks.`,
      );
    }
    if (perf.trend === "DECLINING") {
      suggestions.push(
        "Review recent assessments with the class teacher to identify the subject where the drop began, then set a short recovery target.",
      );
    }
    if (!suggestions.length) {
      suggestions.push(
        "Maintain current support; keep a light-touch check-in with the student each fortnight.",
      );
    }

    ok(res, {
      studentId: body.studentId,
      riskLevel: perf.risk.level,
      reasons: perf.risk.reasons,
      suggestions,
      disclaimer:
        "These recommendations are generated from stored academic records and are advisory. A teacher must review them before any action is taken.",
    });
  }),
);

// ---------------------------------------------------------------- class & subject analysis
router.get(
  "/examinations/:examinationId/class/:classId",
  VIEW,
  asyncHandler(async (req, res) => {
    const analysis = await analyseClass(
      param(req, "examinationId"),
      param(req, "classId"),
    );
    const cls = await prisma.classGroup.findUnique({
      where: { id: param(req, "classId") },
      select: { name: true },
    });
    ok(res, { ...analysis, className: cls?.name ?? null });
  }),
);

router.get(
  "/examinations/:examinationId/classes",
  VIEW,
  asyncHandler(async (req, res) => {
    const examId = param(req, "examinationId");
    const classes = await prisma.examinationSubject.findMany({
      where: { examinationId: examId },
      select: { classId: true },
      distinct: ["classId"],
    });
    const classIds = classes.map((c) => c.classId);
    const names = await prisma.classGroup.findMany({
      where: { id: { in: classIds } },
      select: { id: true, name: true },
    });
    const out = [];
    for (const id of classIds) {
      const analysis = await analyseClass(examId, id);
      out.push({
        ...analysis,
        className: names.find((n) => n.id === id)?.name ?? null,
      });
    }
    ok(res, out);
  }),
);

/** Performance trend of one student across examinations (for charts). */
router.get(
  "/students/:studentId/trend",
  VIEW,
  asyncHandler(async (req, res) => {
    const perf = await analyseStudent(param(req, "studentId"));
    if (!perf) throw notFound("Student not found");
    ok(res, {
      examinations: perf.examinations.map((e) => ({
        examinationId: e.examinationId,
        title: e.title,
        startsAt: e.startsAt,
        meanPercent: e.meanPercent,
      })),
      subjects: perf.examinations.flatMap((e) =>
        e.subjects.map((s) => ({
          examination: e.title,
          subject: s.subject,
          percent: s.percent,
          classAverage: s.classAveragePercent,
        })),
      ),
    });
  }),
);

/** Subject-level trend across examinations — highlights consistently weak subjects. */
router.get(
  "/subjects/trend",
  VIEW,
  asyncHandler(async (req, res) => {
    const classId = queryString(req, "classId");
    const marks = await prisma.studentMark.findMany({
      where: {
        score: { not: null },
        ...(classId ? { examinationSubject: { classId } } : {}),
        status: { in: ["SUBMITTED", "REVIEWED", "APPROVED", "PUBLISHED"] },
      },
      include: {
        examinationSubject: {
          include: {
            subject: { select: { name: true } },
            examination: { select: { title: true, startsAt: true } },
          },
        },
      },
    });

    const bySubject = new Map<
      string,
      Map<string, { total: number; count: number; date: number }>
    >();
    for (const m of marks) {
      if (m.score === null) continue;
      const subject = m.examinationSubject.subject.name;
      const exam = m.examinationSubject.examination.title;
      const pct = (m.score / m.examinationSubject.maxScore) * 100;
      const subjectMap = bySubject.get(subject) ?? new Map();
      const entry = subjectMap.get(exam) ?? {
        total: 0,
        count: 0,
        date: m.examinationSubject.examination.startsAt.getTime(),
      };
      entry.total += pct;
      entry.count += 1;
      subjectMap.set(exam, entry);
      bySubject.set(subject, subjectMap);
    }

    const series = [...bySubject.entries()].map(([subject, exams]) => ({
      subject,
      points: [...exams.entries()]
        .map(([exam, v]) => ({
          examination: exam,
          average: round2(v.total / v.count),
          date: v.date,
        }))
        .sort((a, b) => a.date - b.date),
    }));
    ok(res, series);
  }),
);

export default router;
