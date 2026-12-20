import {
  Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { asyncHandler,
  ok,
  param,
  parse,
  round2,
  queryString,
} from "../lib/http.js";
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import {
  allowRoles,
  assertDepartmentAccess,
  authenticate,
} from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const ACADEMIC_LEAD = allowRoles("ADMINISTRATOR", "PRINCIPAL", "ACADEMIC_HOD");
const ACADEMIC_VIEW = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
);

// ---------------------------------------------------------------- Inspections
router.get(
  "/inspections",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.examinationInspection.findMany({
      where: req.query.examinationId
        ? { examinationId: queryString(req, 'examinationId') }
        : {},
      orderBy: { createdAt: "desc" },
      include: {
        examination: { select: { id: true, title: true, status: true } },
        inspector: { select: { name: true } },
        findings: true,
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/inspections",
  ACADEMIC_LEAD,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        examinationId: z.string(),
        scheduledFor: z.coerce.date().optional(),
        summary: z.string().optional(),
      }),
      req.body,
    );
    const inspection = await prisma.examinationInspection.create({
      data: { ...body, inspectorId: req.user!.id, status: "SCHEDULED" },
      include: { examination: { select: { title: true } } },
    });
    await audit(req, {
      action: "INSPECTION_SCHEDULED",
      entityType: "ExaminationInspection",
      entityId: inspection.id,
    });
    ok(res, inspection, 201);
  }),
);

router.patch(
  "/inspections/:id",
  ACADEMIC_LEAD,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum(["SCHEDULED", "IN_PROGRESS", "COMPLETED", "FOLLOW_UP"])
          .optional(),
        summary: z.string().optional(),
      }),
      req.body,
    );
    const inspection = await prisma.examinationInspection.update({
      where: { id: param(req, 'id') },
      data: {
        ...body,
        completedAt: body.status === "COMPLETED" ? new Date() : undefined,
      },
    });
    await audit(req, {
      action: "INSPECTION_UPDATED",
      entityType: "ExaminationInspection",
      entityId: inspection.id,
      metadata: body,
    });
    ok(res, inspection);
  }),
);

router.post(
  "/inspections/:id/findings",
  ACADEMIC_LEAD,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        severity: z
          .enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"])
          .default("MEDIUM"),
        description: z.string().min(5),
        correctiveAction: z.string().optional(),
        dueAt: z.coerce.date().optional(),
      }),
      req.body,
    );
    const finding = await prisma.examinationInspectionFinding.create({
      data: { ...body, inspectionId: param(req, 'id') },
    });
    await audit(req, {
      action: "INSPECTION_FINDING_ADDED",
      entityType: "ExaminationInspection",
      entityId: param(req, 'id'),
      metadata: { severity: body.severity },
    });
    ok(res, finding, 201);
  }),
);

router.patch(
  "/findings/:id",
  ACADEMIC_LEAD,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum(["OPEN", "IN_PROGRESS", "RESOLVED", "VERIFIED"])
          .optional(),
        correctiveAction: z.string().optional(),
      }),
      req.body,
    );
    const finding = await prisma.examinationInspectionFinding.update({
      where: { id: param(req, 'id') },
      data: {
        ...body,
        resolvedAt:
          body.status === "RESOLVED" || body.status === "VERIFIED"
            ? new Date()
            : undefined,
      },
    });
    await audit(req, {
      action: "INSPECTION_FINDING_UPDATED",
      entityType: "ExaminationInspectionFinding",
      entityId: finding.id,
      metadata: body,
    });
    ok(res, finding);
  }),
);

// ---------------------------------------------------------------- Syllabus
router.get(
  "/syllabus",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.syllabus.findMany({
      where: req.query.subjectId
        ? { subjectId: queryString(req, 'subjectId') }
        : {},
      include: {
        subject: { select: { name: true, code: true, departmentId: true } },
        topics: { orderBy: { orderIndex: "asc" }, include: { coverage: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/syllabus",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "DEPARTMENT_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        subjectId: z.string(),
        classId: z.string().optional(),
        title: z.string().min(3),
        description: z.string().optional(),
        topics: z
          .array(
            z.object({
              title: z.string(),
              description: z.string().optional(),
              orderIndex: z.number().int().optional(),
              plannedWeek: z.number().int().optional(),
            }),
          )
          .optional(),
      }),
      req.body,
    );
    const syllabus = await prisma.syllabus.create({
      data: {
        ...body,
        topics: body.topics ? { create: body.topics } : undefined,
      },
      include: { topics: true },
    });
    await audit(req, {
      action: "SYLLABUS_CREATED",
      entityType: "Syllabus",
      entityId: syllabus.id,
    });
    ok(res, syllabus, 201);
  }),
);

router.post(
  "/syllabus/coverage",
  allowRoles(
    "ADMINISTRATOR",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        topicId: z.string(),
        classId: z.string(),
        termId: z.string().optional(),
        status: z.enum(["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "BEHIND"]),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const coverage = await prisma.syllabusCoverage.upsert({
      where: {
        topicId_classId_termId: {
          topicId: body.topicId,
          classId: body.classId,
          termId: body.termId ?? "",
        },
      },
      update: {
        status: body.status,
        notes: body.notes,
        updatedById: req.user!.id,
        completedAt: body.status === "COMPLETED" ? new Date() : null,
      },
      create: {
        topicId: body.topicId,
        classId: body.classId,
        termId: body.termId ?? "",
        status: body.status,
        notes: body.notes,
        updatedById: req.user!.id,
        completedAt: body.status === "COMPLETED" ? new Date() : null,
      },
    });
    await audit(req, {
      action: "SYLLABUS_COVERAGE_UPDATED",
      entityType: "SyllabusCoverage",
      entityId: coverage.id,
      metadata: { status: body.status },
    });
    ok(res, coverage);
  }),
);

/** Coverage summary per subject/department. */
router.get(
  "/syllabus-coverage",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    const topics = await prisma.syllabusTopic.findMany({
      include: {
        syllabus: {
          include: {
            subject: {
              select: {
                id: true,
                name: true,
                department: { select: { id: true, name: true } },
              },
            },
          },
        },
        coverage: true,
      },
    });
    const bySubject = new Map<
      string,
      {
        subject: string;
        department: string;
        total: number;
        completed: number;
        inProgress: number;
        behind: number;
      }
    >();
    for (const t of topics) {
      const key = t.syllabus.subject.id;
      const entry = bySubject.get(key) ?? {
        subject: t.syllabus.subject.name,
        department: t.syllabus.subject.department.name,
        total: 0,
        completed: 0,
        inProgress: 0,
        behind: 0,
      };
      entry.total += 1;
      const statuses = t.coverage.map((c) => c.status);
      if (statuses.includes("COMPLETED")) entry.completed += 1;
      else if (statuses.includes("BEHIND")) entry.behind += 1;
      else if (statuses.includes("IN_PROGRESS")) entry.inProgress += 1;
      bySubject.set(key, entry);
    }
    const data = [...bySubject.entries()].map(([subjectId, v]) => ({
      subjectId,
      ...v,
      coveragePercent: v.total ? round2((v.completed / v.total) * 100) : 0,
    }));
    const overall = data.length
      ? round2(data.reduce((a, b) => a + b.coveragePercent, 0) / data.length)
      : 0;
    ok(res, { subjects: data, overall });
  }),
);

// ---------------------------------------------------------------- Schemes & lesson plans
router.get(
  "/schemes",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.schemeOfWork.findMany({
      where: {
        ...(req.query.subjectId
          ? { subjectId: queryString(req, 'subjectId') }
          : {}),
        ...(req.query.classId ? { classId: queryString(req, 'classId') } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: { author: { select: { name: true } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/schemes",
  allowRoles(
    "ADMINISTRATOR",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        subjectId: z.string(),
        classId: z.string(),
        termId: z.string().optional(),
        title: z.string().min(3),
        content: z.string().optional(),
      }),
      req.body,
    );
    const scheme = await prisma.schemeOfWork.create({
      data: { ...body, authorId: req.user!.id },
    });
    await audit(req, {
      action: "SCHEME_CREATED",
      entityType: "SchemeOfWork",
      entityId: scheme.id,
    });
    ok(res, scheme, 201);
  }),
);

router.get(
  "/lesson-plans",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.lessonPlan.findMany({
      where: {
        ...(req.query.subjectId
          ? { subjectId: queryString(req, 'subjectId') }
          : {}),
        ...(req.query.classId ? { classId: queryString(req, 'classId') } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: { author: { select: { name: true } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/lesson-plans",
  allowRoles(
    "ADMINISTRATOR",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        subjectId: z.string(),
        classId: z.string(),
        title: z.string().min(3),
        objectives: z.string().optional(),
        content: z.string().optional(),
        plannedFor: z.coerce.date().optional(),
      }),
      req.body,
    );
    const plan = await prisma.lessonPlan.create({
      data: { ...body, authorId: req.user!.id, teacherId: req.user!.staffId },
    });
    await audit(req, {
      action: "LESSON_PLAN_CREATED",
      entityType: "LessonPlan",
      entityId: plan.id,
    });
    ok(res, plan, 201);
  }),
);

// ---------------------------------------------------------------- Department reports & meetings
router.get(
  "/department-reports",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.departmentReport.findMany({
      where: req.query.departmentId
        ? { departmentId: queryString(req, 'departmentId') }
        : {},
      orderBy: { createdAt: "desc" },
      include: {
        department: { select: { name: true } },
        author: { select: { name: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/department-reports",
  allowRoles("ADMINISTRATOR", "DEPARTMENT_HOD", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        departmentId: z.string(),
        title: z.string().min(3),
        period: z.string().optional(),
        content: z.string().min(10),
      }),
      req.body,
    );
    assertDepartmentAccess(req, body.departmentId);
    const report = await prisma.departmentReport.create({
      data: { ...body, authorId: req.user!.id },
    });
    await audit(req, {
      action: "DEPARTMENT_REPORT_SUBMITTED",
      entityType: "DepartmentReport",
      entityId: report.id,
    });
    ok(res, report, 201);
  }),
);

router.get(
  "/department-meetings",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.departmentMeeting.findMany({
      where: req.query.departmentId
        ? { departmentId: queryString(req, 'departmentId') }
        : {},
      orderBy: { heldAt: "desc" },
      include: {
        department: { select: { name: true } },
        organiser: { select: { name: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/department-meetings",
  allowRoles("ADMINISTRATOR", "DEPARTMENT_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        departmentId: z.string(),
        title: z.string().min(3),
        agenda: z.string().optional(),
        minutes: z.string().optional(),
        heldAt: z.coerce.date(),
      }),
      req.body,
    );
    assertDepartmentAccess(req, body.departmentId);
    const meeting = await prisma.departmentMeeting.create({
      data: { ...body, organiserId: req.user!.id },
    });
    await audit(req, {
      action: "DEPARTMENT_MEETING_RECORDED",
      entityType: "DepartmentMeeting",
      entityId: meeting.id,
    });
    ok(res, meeting, 201);
  }),
);

// ---------------------------------------------------------------- Academic tasks
router.get(
  "/tasks",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.academicTask.findMany({
      where: req.query.mine === "true" ? { assignedToId: req.user!.id } : {},
      orderBy: { createdAt: "desc" },
      include: {
        assignedBy: { select: { name: true } },
        assignedTo: { select: { name: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/tasks",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD", "PRINCIPAL", "DEPARTMENT_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        description: z.string().optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
        dueAt: z.coerce.date().optional(),
        departmentId: z.string().optional(),
        assignedToId: z.string(),
      }),
      req.body,
    );
    const task = await prisma.academicTask.create({
      data: { ...body, assignedById: req.user!.id },
    });
    await audit(req, {
      action: "ACADEMIC_TASK_CREATED",
      entityType: "AcademicTask",
      entityId: task.id,
    });
    ok(res, task, 201);
  }),
);

router.patch(
  "/tasks/:id",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum([
          "ASSIGNED",
          "ACCEPTED",
          "IN_PROGRESS",
          "AWAITING_REVIEW",
          "CHANGES_REQUESTED",
          "COMPLETED",
          "CANCELLED",
        ]),
      }),
      req.body,
    );
    const task = await prisma.academicTask.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    ok(res, task);
  }),
);

// ---------------------------------------------------------------- Department overview
router.get(
  "/departments/overview",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    const departments = await prisma.department.findMany({
      where: { isActive: true },
      include: {
        subjects: { select: { id: true, name: true } },
        staff: {
          include: {
            staff: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        reports: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });

    const data = await Promise.all(
      departments.map(async (d) => {
        const subjectIds = d.subjects.map((s) => s.id);
        const [examSubjects, coverage] = await Promise.all([
          prisma.examinationSubject.findMany({
            where: { subjectId: { in: subjectIds } },
            include: { marks: { select: { score: true } } },
          }),
          prisma.syllabusTopic.findMany({
            where: { syllabus: { subjectId: { in: subjectIds } } },
            include: { coverage: true },
          }),
        ]);
        const scores = examSubjects
          .flatMap((e) =>
            e.marks.map((m) =>
              m.score === null ? null : (m.score / e.maxScore) * 100,
            ),
          )
          .filter((v): v is number => v !== null);
        const completed = coverage.filter((t) =>
          t.coverage.some((c) => c.status === "COMPLETED"),
        ).length;
        return {
          id: d.id,
          name: d.name,
          hod: d.staff.find((s) => s.isHod)?.staff ?? null,
          teacherCount: d.staff.length,
          subjects: d.subjects,
          averagePerformance: scores.length
            ? round2(scores.reduce((a, b) => a + b, 0) / scores.length)
            : 0,
          syllabusCoverage: coverage.length
            ? round2((completed / coverage.length) * 100)
            : 0,
          missingMarks: examSubjects.reduce(
            (a, e) => a + e.marks.filter((m) => m.score === null).length,
            0,
          ),
          latestReport: d.reports[0] ?? null,
        };
      }),
    );
    ok(res, data);
  }),
);

router.get(
  "/departments/:id/overview",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const dept = await prisma.department.findUnique({
      where: { id: param(req, 'id') },
      include: {
        subjects: true,
        staff: {
          include: {
            staff: {
              include: { user: { select: { name: true, email: true } } },
            },
          },
        },
        reports: {
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { author: { select: { name: true } } },
        },
        meetings: { orderBy: { heldAt: "desc" }, take: 5 },
      },
    });
    if (!dept) throw notFound("Department not found");
    assertDepartmentAccess(req, dept.id);

    const subjectIds = dept.subjects.map((s) => s.id);
    const assignments = await prisma.teacherAssignment.findMany({
      where: { subjectId: { in: subjectIds } },
      include: {
        subject: { select: { name: true } },
        class: { select: { name: true } },
        staff: { select: { firstName: true, lastName: true } },
      },
    });
    const examSubjects = await prisma.examinationSubject.findMany({
      where: { subjectId: { in: subjectIds } },
      include: {
        subject: { select: { name: true } },
        marks: { select: { score: true } },
        examination: { select: { title: true, status: true } },
      },
    });

    ok(res, {
      department: dept,
      assignments,
      performance: examSubjects.map((e) => {
        const scores = e.marks
          .map((m) => m.score)
          .filter((v): v is number => v !== null);
        return {
          examination: e.examination.title,
          subject: e.subject.name,
          classId: e.classId,
          average: scores.length
            ? round2(scores.reduce((a, b) => a + b, 0) / scores.length)
            : 0,
          entered: scores.length,
          missing: e.marks.filter((m) => m.score === null).length,
        };
      }),
    });
  }),
);

export default router;
