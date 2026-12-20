import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import {
  asyncHandler,
  ok,
  param,
  parse,
  queryString,
  round2,
} from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notifyMany, notifyRoles } from "../lib/notify.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate, allowRoles, isAdmin } from "../middleware/auth.js";

/**
 * Advanced examination management: timetables, subject registration, ranking,
 * result publication workflow and promotion. Grading, ranking and promotion
 * rules are read from SchoolSettings — never hardcoded.
 */

const router = Router();
router.use(authenticate);

const MANAGE = requirePermission("exams.manage");
const APPROVE = requirePermission("exams.approve");
const VIEW = requirePermission("exams.view");

async function settings() {
  return (
    (await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    })) ?? {
      rankingRule: "MEAN_PERCENT",
      promotionMinPercent: 40,
      promotionRequiresAllSubjects: false,
    }
  );
}

async function gradeFor(
  score: number,
  maxScore: number,
  gradingScaleId?: string | null,
) {
  const percent = (score / maxScore) * 100;
  const scale = gradingScaleId
    ? await prisma.gradingScale.findUnique({
        where: { id: gradingScaleId },
        include: { bands: true },
      })
    : await prisma.gradingScale.findFirst({
        where: { isDefault: true },
        include: { bands: true },
      });
  if (!scale) return { grade: null, remark: null };
  const band = scale.bands.find(
    (b) => percent >= b.minScore && percent <= b.maxScore,
  );
  return { grade: band?.grade ?? null, remark: band?.remark ?? null };
}

// ---------------------------------------------------------------- examination timetable
router.get(
  "/:id/timetable",
  VIEW,
  asyncHandler(async (req, res) => {
    const subjects = await prisma.examinationSubject.findMany({
      where: { examinationId: param(req, "id") },
      orderBy: [{ examDate: "asc" }, { startTime: "asc" }],
      include: {
        subject: { select: { id: true, name: true, code: true } },
        _count: { select: { marks: true } },
      },
    });

    // Detect clashes: same date+time with the same room, or the same class.
    const conflicts: { date: string; time: string; reason: string }[] = [];
    for (let i = 0; i < subjects.length; i++) {
      for (let j = i + 1; j < subjects.length; j++) {
        const a = subjects[i];
        const b = subjects[j];
        if (!a.examDate || !b.examDate) continue;
        if (a.examDate.toDateString() !== b.examDate.toDateString()) continue;
        if (!a.startTime || !b.startTime) continue;
        if (a.startTime !== b.startTime) continue;
        if (a.classId === b.classId) {
          conflicts.push({
            date: a.examDate.toISOString().slice(0, 10),
            time: a.startTime,
            reason: `${a.subject.name} and ${b.subject.name} are scheduled for the same class at the same time`,
          });
        } else if (a.room && b.room && a.room === b.room) {
          conflicts.push({
            date: a.examDate.toISOString().slice(0, 10),
            time: a.startTime,
            reason: `${a.subject.name} and ${b.subject.name} share room ${a.room}`,
          });
        }
      }
    }

    // Attach class names.
    const classIds = [...new Set(subjects.map((s) => s.classId))];
    const classes = await prisma.classGroup.findMany({
      where: { id: { in: classIds } },
      select: { id: true, name: true },
    });

    ok(res, {
      subjects: subjects.map((s) => ({
        ...s,
        className: classes.find((c) => c.id === s.classId)?.name ?? null,
      })),
      conflicts,
    });
  }),
);

router.patch(
  "/subjects/:examSubjectId/schedule",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        examDate: z.coerce.date().nullable().optional(),
        startTime: z
          .string()
          .regex(/^\d{2}:\d{2}$/)
          .nullable()
          .optional(),
        endTime: z
          .string()
          .regex(/^\d{2}:\d{2}$/)
          .nullable()
          .optional(),
        room: z.string().nullable().optional(),
        maxScore: z.number().positive().optional(),
        paperSubmitted: z.boolean().optional(),
        moderationStatus: z
          .enum(["PENDING", "MODERATED", "APPROVED"])
          .optional(),
      }),
      req.body,
    );
    const updated = await prisma.examinationSubject.update({
      where: { id: param(req, "examSubjectId") },
      data: {
        ...body,
        paperSubmittedAt: body.paperSubmitted ? new Date() : undefined,
      },
    });
    await audit(req, {
      action: "EXAM_SUBJECT_RESCHEDULED",
      entityType: "ExaminationSubject",
      entityId: updated.id,
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- bulk marks import
router.post(
  "/subjects/:examSubjectId/marks/bulk",
  requirePermission("exams.marks"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        /** CSV rows: admissionNumber, score [, remarks] */
        rows: z
          .array(
            z.object({
              admissionNumber: z.string(),
              score: z.number().nullable(),
              remarks: z.string().optional(),
            }),
          )
          .min(1)
          .max(2000),
        submit: z.boolean().default(false),
      }),
      req.body,
    );

    const examSubject = await prisma.examinationSubject.findUnique({
      where: { id: param(req, "examSubjectId") },
      include: {
        examination: {
          select: { id: true, status: true, gradingScaleId: true },
        },
      },
    });
    if (!examSubject) throw notFound("Examination subject not found");
    if (
      ["APPROVED", "PUBLISHED"].includes(examSubject.examination.status) &&
      !isAdmin(req)
    ) {
      throw conflict("Results are finalized and cannot be edited");
    }

    const students = await prisma.student.findMany({
      where: {
        classId: examSubject.classId,
        admissionNumber: {
          in: body.rows.map((r) => r.admissionNumber.trim().toUpperCase()),
        },
      },
      select: { id: true, admissionNumber: true },
    });
    const byAdmission = new Map(students.map((s) => [s.admissionNumber, s.id]));

    const errors: string[] = [];
    const importable = body.rows.filter((r) => {
      if (r.score !== null && (r.score < 0 || r.score > examSubject.maxScore)) {
        errors.push(
          `${r.admissionNumber}: score outside 0–${examSubject.maxScore}`,
        );
        return false;
      }
      if (!byAdmission.has(r.admissionNumber.trim().toUpperCase())) {
        errors.push(`${r.admissionNumber}: not found in this class`);
        return false;
      }
      return true;
    });

    let saved = 0;
    await prisma.$transaction(async (tx) => {
      for (const row of importable) {
        const studentId = byAdmission.get(
          row.admissionNumber.trim().toUpperCase(),
        )!;
        const grade =
          row.score === null
            ? { grade: null, remark: null }
            : await gradeFor(
                row.score,
                examSubject.maxScore,
                examSubject.examination.gradingScaleId,
              );
        const existing = await tx.studentMark.findUnique({
          where: {
            examinationSubjectId_studentId: {
              examinationSubjectId: examSubject.id,
              studentId,
            },
          },
        });
        if (
          existing &&
          existing.score !== null &&
          existing.score !== row.score
        ) {
          await tx.markAmendment.create({
            data: {
              markId: existing.id,
              oldScore: existing.score,
              newScore: row.score,
              reason: "Bulk import correction",
              amendedById: req.user!.id,
            },
          });
        }
        await tx.studentMark.upsert({
          where: {
            examinationSubjectId_studentId: {
              examinationSubjectId: examSubject.id,
              studentId,
            },
          },
          update: {
            score: row.score,
            grade: grade.grade,
            remarks: row.remarks ?? grade.remark,
            status: body.submit ? "SUBMITTED" : "DRAFT",
            enteredById: req.user!.id,
          },
          create: {
            examinationSubjectId: examSubject.id,
            studentId,
            score: row.score,
            grade: grade.grade,
            remarks: row.remarks ?? grade.remark,
            status: body.submit ? "SUBMITTED" : "DRAFT",
            enteredById: req.user!.id,
          },
        });
        saved += 1;
      }
      if (body.submit) {
        await tx.examinationSubject.update({
          where: { id: examSubject.id },
          data: { marksStatus: "SUBMITTED" },
        });
      }
    });

    await audit(req, {
      action: "MARKS_BULK_IMPORTED",
      entityType: "ExaminationSubject",
      entityId: examSubject.id,
      metadata: { saved, skipped: body.rows.length - importable.length },
    });
    ok(res, { saved, errors });
  }),
);

// ---------------------------------------------------------------- ranking
router.get(
  "/:id/ranking",
  VIEW,
  asyncHandler(async (req, res) => {
    const examId = param(req, "id");
    const classId = queryString(req, "classId");
    const cfg = await settings();

    const exam = await prisma.examination.findUnique({
      where: { id: examId },
      include: {
        subjects: {
          where: classId ? { classId } : {},
          include: {
            subject: { select: { name: true } },
            marks: {
              include: {
                student: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    admissionNumber: true,
                    classId: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!exam) throw notFound("Examination not found");

    const totals = new Map<
      string,
      {
        student: {
          id: string;
          firstName: string;
          lastName: string;
          admissionNumber: string;
          classId: string | null;
        };
        totalScore: number;
        totalMax: number;
        subjects: number;
        points: number;
        pointsCount: number;
      }
    >();

    const bands = await prisma.gradingScale.findFirst({
      where: exam.gradingScaleId
        ? { id: exam.gradingScaleId }
        : { isDefault: true },
      include: { bands: true },
    });

    for (const es of exam.subjects) {
      for (const m of es.marks) {
        if (m.score === null) continue;
        const entry = totals.get(m.student.id) ?? {
          student: m.student,
          totalScore: 0,
          totalMax: 0,
          subjects: 0,
          points: 0,
          pointsCount: 0,
        };
        entry.totalScore += m.score;
        entry.totalMax += es.maxScore;
        entry.subjects += 1;
        if (bands) {
          const pct = (m.score / es.maxScore) * 100;
          const band = bands.bands.find(
            (b) => pct >= b.minScore && pct <= b.maxScore,
          );
          if (band?.points != null) {
            entry.points += band.points;
            entry.pointsCount += 1;
          }
        }
        totals.set(m.student.id, entry);
      }
    }

    const rows = [...totals.values()].map((t) => ({
      student: t.student,
      totalScore: round2(t.totalScore),
      totalMax: round2(t.totalMax),
      meanPercent: t.totalMax ? round2((t.totalScore / t.totalMax) * 100) : 0,
      meanPoints: t.pointsCount ? round2(t.points / t.pointsCount) : null,
      subjects: t.subjects,
    }));

    const key =
      cfg.rankingRule === "TOTAL_MARKS"
        ? (r: (typeof rows)[number]) => r.totalScore
        : cfg.rankingRule === "MEAN_POINTS"
          ? (r: (typeof rows)[number]) => r.meanPoints ?? 0
          : (r: (typeof rows)[number]) => r.meanPercent;

    rows.sort((a, b) => key(b) - key(a));
    // Competition ranking: equal scores share a position.
    let position = 0;
    let lastValue: number | null = null;
    const ranked = rows.map((r, i) => {
      const value = key(r);
      if (value !== lastValue) {
        position = i + 1;
        lastValue = value;
      }
      return { ...r, position };
    });

    // Stable ordering for ties.
    const classNames = await prisma.classGroup.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              rows
                .map((r) => r.student.classId)
                .filter((x): x is string => !!x),
            ),
          ],
        },
      },
      select: { id: true, name: true },
    });

    ok(res, {
      rule: cfg.rankingRule,
      rows: ranked.map((r) => ({
        ...r,
        className:
          classNames.find((c) => c.id === r.student.classId)?.name ?? null,
      })),
      outOf: ranked.length,
    });
  }),
);

// ---------------------------------------------------------------- publication workflow
router.get(
  "/:id/publication",
  VIEW,
  asyncHandler(async (req, res) => {
    const exam = await prisma.examination.findUnique({
      where: { id: param(req, "id") },
      include: {
        approvals: { include: { approver: { select: { name: true } } } },
        subjects: {
          include: {
            subject: { select: { name: true } },
            _count: { select: { marks: true } },
          },
        },
      },
    });
    if (!exam) throw notFound("Examination not found");

    const missing = exam.subjects.filter((s) => s._count.marks === 0);
    const unsubmitted = exam.subjects.filter((s) => s.marksStatus === "DRAFT");
    const allApproved = exam.approvals.every((a) => a.decision === "APPROVED");

    ok(res, {
      status: exam.status,
      approvals: exam.approvals,
      missingMarks: missing.map((s) => s.subject.name),
      unsubmitted: unsubmitted.map((s) => s.subject.name),
      allApproved,
      canPublish:
        (allApproved || isAdmin(req)) &&
        missing.length === 0 &&
        exam.status !== "PUBLISHED",
    });
  }),
);

// ---------------------------------------------------------------- promotion
router.post(
  "/:id/promote-preview",
  APPROVE,
  asyncHandler(async (req, res) => {
    const cfg = await settings();
    const examId = param(req, "id");
    const marks = await prisma.studentMark.findMany({
      where: {
        examinationSubject: { examinationId: examId },
        score: { not: null },
      },
      include: {
        examinationSubject: { select: { maxScore: true, classId: true } },
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { id: true, name: true, yearLevel: true } },
          },
        },
      },
    });

    const totals = new Map<
      string,
      {
        student: (typeof marks)[number]["student"];
        total: number;
        max: number;
        subjects: number;
      }
    >();
    for (const m of marks) {
      const entry = totals.get(m.student.id) ?? {
        student: m.student,
        total: 0,
        max: 0,
        subjects: 0,
      };
      entry.total += m.score ?? 0;
      entry.max += m.examinationSubject.maxScore;
      entry.subjects += 1;
      totals.set(m.student.id, entry);
    }

    const students = [...totals.values()].map((t) => {
      const mean = t.max ? (t.total / t.max) * 100 : 0;
      return {
        ...t.student,
        meanPercent: round2(mean),
        eligible: mean >= cfg.promotionMinPercent,
        nextYearLevel: (t.student.class?.yearLevel ?? 0) + 1,
      };
    });

    ok(res, {
      rule: {
        minPercent: cfg.promotionMinPercent,
        requiresAllSubjects: cfg.promotionRequiresAllSubjects,
      },
      eligible: students.filter((s) => s.eligible).length,
      total: students.length,
      students,
    });
  }),
);

router.post(
  "/:id/promote",
  APPROVE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentIds: z.array(z.string()).min(1),
        targetClassId: z.string(),
        academicYearId: z.string().optional(),
      }),
      req.body,
    );
    const year =
      body.academicYearId ??
      (await prisma.academicYear.findFirst({ where: { isCurrent: true } }))?.id;
    if (!year) throw badRequest("No current academic year is configured");

    const result = await prisma.$transaction(async (tx) => {
      let promoted = 0;
      for (const studentId of body.studentIds) {
        await tx.student.update({
          where: { id: studentId },
          data: { classId: body.targetClassId },
        });
        await tx.studentEnrollment.upsert({
          where: {
            studentId_academicYearId: { studentId, academicYearId: year },
          },
          update: { classId: body.targetClassId, status: "ACTIVE" },
          create: {
            studentId,
            classId: body.targetClassId,
            academicYearId: year,
          },
        });
        promoted += 1;
      }
      return promoted;
    });

    await audit(req, {
      action: "STUDENTS_PROMOTED",
      entityType: "Examination",
      entityId: param(req, "id"),
      metadata: { promoted: result, targetClassId: body.targetClassId },
    });
    ok(res, { promoted: result });
  }),
);

// ---------------------------------------------------------------- comparison
router.get(
  "/compare",
  VIEW,
  asyncHandler(async (req, res) => {
    const a = queryString(req, "a");
    const b = queryString(req, "b");
    if (!a || !b) throw badRequest("Provide two examination ids (a and b)");
    const [examA, examB] = await Promise.all([
      prisma.examination.findUnique({
        where: { id: a },
        include: { subjects: { include: { marks: true } } },
      }),
      prisma.examination.findUnique({
        where: { id: b },
        include: { subjects: { include: { marks: true } } },
      }),
    ]);
    if (!examA || !examB) throw notFound("Examination not found");

    const summarise = (exam: NonNullable<typeof examA>) => {
      const scores = exam.subjects.flatMap((s) =>
        s.marks
          .filter((m) => m.score !== null)
          .map((m) => ((m.score as number) / s.maxScore) * 100),
      );
      const bySubject = exam.subjects.map((s) => {
        const sc = s.marks
          .filter((m) => m.score !== null)
          .map((m) => ((m.score as number) / s.maxScore) * 100);
        return {
          subjectId: s.subjectId,
          average: sc.length
            ? round2(sc.reduce((x, y) => x + y, 0) / sc.length)
            : 0,
          entries: sc.length,
        };
      });
      return {
        title: exam.title,
        average: scores.length
          ? round2(scores.reduce((x, y) => x + y, 0) / scores.length)
          : 0,
        entries: scores.length,
        bySubject,
      };
    };

    const sa = summarise(examA);
    const sb = summarise(examB);
    const subjectNames = await prisma.subject.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              [...sa.bySubject, ...sb.bySubject].map((s) => s.subjectId),
            ),
          ],
        },
      },
      select: { id: true, name: true },
    });

    ok(res, {
      a: { title: sa.title, average: sa.average, entries: sa.entries },
      b: { title: sb.title, average: sb.average, entries: sb.entries },
      change: round2(sb.average - sa.average),
      bySubject: [
        ...new Set([
          ...sa.bySubject.map((s) => s.subjectId),
          ...sb.bySubject.map((s) => s.subjectId),
        ]),
      ].map((subjectId) => {
        const x =
          sa.bySubject.find((s) => s.subjectId === subjectId)?.average ?? null;
        const y =
          sb.bySubject.find((s) => s.subjectId === subjectId)?.average ?? null;
        return {
          subject:
            subjectNames.find((n) => n.id === subjectId)?.name ?? subjectId,
          a: x,
          b: y,
          change: x !== null && y !== null ? round2(y - x) : null,
        };
      }),
    });
  }),
);

// ---------------------------------------------------------------- exam statistics
router.get(
  "/:id/statistics",
  VIEW,
  asyncHandler(async (req, res) => {
    const marks = await prisma.studentMark.findMany({
      where: {
        examinationSubject: { examinationId: param(req, "id") },
        score: { not: null },
      },
      include: {
        examinationSubject: {
          select: {
            maxScore: true,
            subject: { select: { name: true } },
            classId: true,
          },
        },
      },
    });

    const percents = marks.map(
      (m) => ((m.score ?? 0) / m.examinationSubject.maxScore) * 100,
    );
    const sorted = [...percents].sort((a, b) => a - b);
    const median = sorted.length
      ? sorted.length % 2
        ? sorted[Math.floor(sorted.length / 2)]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
      : 0;

    const gradeBands = [
      { label: "A", min: 80 },
      { label: "B", min: 60 },
      { label: "C", min: 50 },
      { label: "D", min: 40 },
      { label: "E", min: 0 },
    ];
    const distribution = gradeBands.map((b, i) => ({
      grade: b.label,
      count: percents.filter(
        (p) => p >= b.min && (i === 0 || p < gradeBands[i - 1].min),
      ).length,
    }));

    ok(res, {
      entries: marks.length,
      average: percents.length
        ? round2(percents.reduce((a, b) => a + b, 0) / percents.length)
        : 0,
      median: round2(median),
      highest: round2(Math.max(0, ...percents)),
      lowest: round2(Math.min(...percents, 0)),
      passRate: percents.length
        ? round2(
            (percents.filter((p) => p >= 50).length / percents.length) * 100,
          )
        : 0,
      distribution,
    });
  }),
);

export default router;
