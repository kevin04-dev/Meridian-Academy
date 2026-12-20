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
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notifyMany } from "../lib/notify.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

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
);

const APPROVAL_STAGES = [
  "DEPARTMENT_HOD",
  "ACADEMIC_HOD",
  "PRINCIPAL",
] as const;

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

// ---------------------------------------------------------------- Examinations
router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.examination.findMany({
      where: {
        ...(req.query.academicYearId
          ? { academicYearId: queryString(req, 'academicYearId') }
          : {}),
        ...(req.query.status
          ? { status: queryString(req, 'status') as never }
          : {}),
      },
      orderBy: { startsAt: "desc" },
      include: {
        academicYear: { select: { name: true } },
        term: { select: { name: true } },
        _count: { select: { subjects: true } },
        approvals: { select: { stage: true, decision: true } },
      },
    });
    ok(res, data);
  }),
);
/** Missing marks report across the school. */
router.get(
  "/missing-marks",
  allowRoles(
    "ADMINISTRATOR",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
  ),
  asyncHandler(async (req, res) => {
    const subjects = await prisma.examinationSubject.findMany({
      where: {
        examination: {
          status: {
            in: [
              "SCHEDULED",
              "IN_PROGRESS",
              "MARKING",
              "SUBMITTED",
              "UNDER_REVIEW",
            ],
          },
        },
        ...(req.query.examinationId
          ? { examinationId: queryString(req, 'examinationId') }
          : {}),
      },
      include: {
        subject: { select: { name: true, departmentId: true } },
        examination: { select: { title: true } },
        marks: { select: { score: true } },
      },
    });
    const data = subjects
      .map((s) => ({
        examSubjectId: s.id,
        examination: s.examination.title,
        subject: s.subject.name,
        departmentId: s.subject.departmentId,
        classId: s.classId,
        entered: s.marks.filter((m) => m.score !== null).length,
        total: s.marks.length,
        missing: s.marks.filter((m) => m.score === null).length,
        status: s.marksStatus,
      }))
      .filter((s) => s.missing > 0 || s.total === 0);
    ok(res, data);
  }),
);

/** Student's own published results. */
router.get(
  "/my-results",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw forbidden("Only students can view personal results");
    const marks = await prisma.studentMark.findMany({
      where: { studentId: req.user!.studentId, status: "PUBLISHED" },
      include: {
        examinationSubject: {
          include: {
            subject: { select: { name: true, code: true } },
            examination: {
              select: { id: true, title: true, type: true, startsAt: true },
            },
          },
        },
      },
      orderBy: { enteredAt: "desc" },
    });
    const grouped = new Map<
      string,
      {
        examination: {
          id: string;
          title: string;
          type: string;
          startsAt: Date;
        };
        subjects: unknown[];
        total: number;
        count: number;
      }
    >();
    for (const m of marks) {
      const ex = m.examinationSubject.examination;
      const entry = grouped.get(ex.id) ?? {
        examination: ex,
        subjects: [],
        total: 0,
        count: 0,
      };
      const percent =
        m.score === null ? 0 : (m.score / m.examinationSubject.maxScore) * 100;
      entry.subjects.push({
        subject: m.examinationSubject.subject.name,
        score: m.score,
        maxScore: m.examinationSubject.maxScore,
        percent: round2(percent),
        grade: m.grade,
        remarks: m.remarks,
      });
      entry.total += percent;
      entry.count += 1;
      grouped.set(ex.id, entry);
    }
    ok(
      res,
      [...grouped.values()].map((g) => ({
        ...g,
        average: g.count ? round2(g.total / g.count) : 0,
      })),
    );
  }),
);

// ---------------------------------------------------------------- Marks
router.get(
  "/subjects/:examSubjectId/marks",
  VIEW,
  asyncHandler(async (req, res) => {
    const examSubject = await prisma.examinationSubject.findUnique({
      where: { id: param(req, 'examSubjectId') },
      include: {
        subject: { select: { name: true, code: true } },
        examination: {
          select: { id: true, title: true, status: true, gradingScaleId: true },
        },
      },
    });
    if (!examSubject) throw notFound("Examination subject not found");

    const students = await prisma.student.findMany({
      where: { classId: examSubject.classId, status: "ACTIVE" },
      orderBy: [{ lastName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        marks: {
          where: { examinationSubjectId: examSubject.id },
          select: {
            id: true,
            score: true,
            grade: true,
            remarks: true,
            status: true,
          },
        },
      },
    });
    ok(res, { examSubject, students });
  }),
);

router.post(
  "/subjects/:examSubjectId/marks",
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
        marks: z
          .array(
            z.object({
              studentId: z.string(),
              score: z.number().nullable(),
              remarks: z.string().optional(),
            }),
          )
          .min(1),
        submit: z.boolean().default(false),
      }),
      req.body,
    );

    const examSubject = await prisma.examinationSubject.findUnique({
      where: { id: param(req, 'examSubjectId') },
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
      throw forbidden(
        "Results for this examination have been finalized and cannot be edited",
      );
    }

    for (const m of body.marks) {
      if (m.score !== null && (m.score < 0 || m.score > examSubject.maxScore)) {
        throw badRequest(`Score must be between 0 and ${examSubject.maxScore}`);
      }
    }

    const results = await prisma.$transaction(async (tx) => {
      const saved = [];
      for (const m of body.marks) {
        const existing = await tx.studentMark.findUnique({
          where: {
            examinationSubjectId_studentId: {
              examinationSubjectId: examSubject.id,
              studentId: m.studentId,
            },
          },
        });
        const grade =
          m.score === null
            ? { grade: null, remark: null }
            : await gradeFor(
                m.score,
                examSubject.maxScore,
                examSubject.examination.gradingScaleId,
              );

        if (existing && existing.score !== m.score && existing.score !== null) {
          await tx.markAmendment.create({
            data: {
              markId: existing.id,
              oldScore: existing.score,
              newScore: m.score,
              reason: "Mark updated",
              amendedById: req.user!.id,
            },
          });
        }

        const record = await tx.studentMark.upsert({
          where: {
            examinationSubjectId_studentId: {
              examinationSubjectId: examSubject.id,
              studentId: m.studentId,
            },
          },
          update: {
            score: m.score,
            grade: grade.grade,
            remarks: m.remarks ?? grade.remark,
            status: body.submit ? "SUBMITTED" : "DRAFT",
            enteredById: req.user!.id,
          },
          create: {
            examinationSubjectId: examSubject.id,
            studentId: m.studentId,
            score: m.score,
            grade: grade.grade,
            remarks: m.remarks ?? grade.remark,
            status: body.submit ? "SUBMITTED" : "DRAFT",
            enteredById: req.user!.id,
          },
        });
        saved.push(record);
      }

      if (body.submit) {
        await tx.examinationSubject.update({
          where: { id: examSubject.id },
          data: { marksStatus: "SUBMITTED" },
        });
      }
      return saved;
    });

    await audit(req, {
      action: body.submit ? "MARKS_SUBMITTED" : "MARKS_SAVED",
      entityType: "ExaminationSubject",
      entityId: examSubject.id,
      metadata: { count: results.length },
    });
    ok(res, { saved: results.length, submitted: body.submit });
  }),
);

router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const exam = await prisma.examination.findUnique({
      where: { id: param(req, 'id') },
      include: {
        academicYear: { select: { name: true } },
        term: { select: { name: true } },
        subjects: {
          include: {
            subject: {
              select: { id: true, name: true, code: true, departmentId: true },
            },
            _count: { select: { marks: true } },
          },
          orderBy: { examDate: "asc" },
        },
        approvals: { include: { approver: { select: { name: true } } } },
        inspections: {
          include: { findings: true, inspector: { select: { name: true } } },
        },
      },
    });
    if (!exam) throw notFound("Examination not found");
    ok(res, exam);
  }),
);

router.post(
  "/",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        type: z.string().default("CAT"),
        academicYearId: z.string(),
        termId: z.string().optional(),
        startsAt: z.coerce.date(),
        endsAt: z.coerce.date().optional(),
        gradingScaleId: z.string().optional(),
        subjects: z
          .array(
            z.object({
              subjectId: z.string(),
              classId: z.string(),
              maxScore: z.number().positive().default(100),
              examDate: z.coerce.date().optional(),
              startTime: z.string().optional(),
              endTime: z.string().optional(),
              room: z.string().optional(),
            }),
          )
          .optional(),
      }),
      req.body,
    );

    const exam = await prisma.$transaction(async (tx) => {
      const created = await tx.examination.create({
        data: {
          title: body.title,
          type: body.type,
          academicYearId: body.academicYearId,
          termId: body.termId,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
          gradingScaleId: body.gradingScaleId,
          createdById: req.user!.id,
          status: "SCHEDULED",
          subjects: body.subjects ? { create: body.subjects } : undefined,
          approvals: { create: APPROVAL_STAGES.map((stage) => ({ stage })) },
        },
        include: { subjects: true },
      });
      return created;
    });
    await audit(req, {
      action: "EXAMINATION_CREATED",
      entityType: "Examination",
      entityId: exam.id,
    });
    ok(res, exam, 201);
  }),
);

router.patch(
  "/:id",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3).optional(),
        status: z
          .enum([
            "DRAFT",
            "SCHEDULED",
            "IN_PROGRESS",
            "MARKING",
            "SUBMITTED",
            "UNDER_REVIEW",
            "APPROVED",
            "PUBLISHED",
            "ARCHIVED",
          ])
          .optional(),
        startsAt: z.coerce.date().optional(),
        endsAt: z.coerce.date().nullable().optional(),
      }),
      req.body,
    );
    const exam = await prisma.examination.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "EXAMINATION_UPDATED",
      entityType: "Examination",
      entityId: exam.id,
      metadata: body,
    });
    ok(res, exam);
  }),
);

router.post(
  "/:id/subjects",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        subjectId: z.string(),
        classId: z.string(),
        maxScore: z.number().positive().default(100),
        examDate: z.coerce.date().optional(),
        startTime: z.string().optional(),
        endTime: z.string().optional(),
        room: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.examinationSubject.create({
      data: { ...body, examinationId: param(req, 'id') },
    });
    await audit(req, {
      action: "EXAM_SUBJECT_ADDED",
      entityType: "Examination",
      entityId: param(req, 'id'),
      metadata: body,
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/:id/approvals/:stage",
  allowRoles("ADMINISTRATOR", "DEPARTMENT_HOD", "ACADEMIC_HOD", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const stage = param(req, 'stage') as (typeof APPROVAL_STAGES)[number];
    if (!APPROVAL_STAGES.includes(stage))
      throw badRequest("Invalid approval stage");
    const body = parse(
      z.object({
        decision: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]),
        comments: z.string().optional(),
      }),
      req.body,
    );

    const roleForStage: Record<string, string> = {
      DEPARTMENT_HOD: "DEPARTMENT_HOD",
      ACADEMIC_HOD: "ACADEMIC_HOD",
      PRINCIPAL: "PRINCIPAL",
    };
    if (!isAdmin(req) && req.user!.role !== roleForStage[stage]) {
      throw forbidden(
        `Only the ${stage.replace("_", " ")} can act on this approval stage`,
      );
    }

    const exam = await prisma.examination.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!exam) throw notFound("Examination not found");

    const approval = await prisma.resultApproval.upsert({
      where: { examinationId_stage: { examinationId: exam.id, stage } },
      update: {
        decision: body.decision,
        approverId: req.user!.id,
        comments: body.comments,
        decidedAt: new Date(),
      },
      create: {
        examinationId: exam.id,
        stage,
        decision: body.decision,
        approverId: req.user!.id,
        comments: body.comments,
        decidedAt: new Date(),
      },
    });

    if (body.decision === "APPROVED") {
      const all = await prisma.resultApproval.findMany({
        where: { examinationId: exam.id },
      });
      const allApproved = APPROVAL_STAGES.every(
        (s) => all.find((a) => a.stage === s)?.decision === "APPROVED",
      );
      if (allApproved) {
        await prisma.examination.update({
          where: { id: exam.id },
          data: { status: "APPROVED" },
        });
      } else {
        await prisma.examination.update({
          where: { id: exam.id },
          data: { status: "UNDER_REVIEW" },
        });
      }
    } else {
      await prisma.examination.update({
        where: { id: exam.id },
        data: { status: "MARKING" },
      });
    }

    await audit(req, {
      action: `RESULT_${body.decision}`,
      entityType: "Examination",
      entityId: exam.id,
      metadata: { stage },
    });
    ok(res, approval);
  }),
);

router.post(
  "/:id/publish",
  allowRoles("ADMINISTRATOR", "PRINCIPAL", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const exam = await prisma.examination.findUnique({
      where: { id: param(req, 'id') },
      include: { approvals: true, subjects: { include: { marks: true } } },
    });
    if (!exam) throw notFound("Examination not found");

    const allApproved = APPROVAL_STAGES.every(
      (s) => exam.approvals.find((a) => a.stage === s)?.decision === "APPROVED",
    );
    if (!allApproved && !isAdmin(req)) {
      throw conflict(
        "All approval stages must be completed before results can be published",
      );
    }

    const missing = exam.subjects.filter((s) => s.marks.length === 0);
    if (missing.length)
      throw conflict(`${missing.length} subject(s) have no marks entered`);

    await prisma.$transaction([
      prisma.examination.update({
        where: { id: exam.id },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      }),
      prisma.examinationSubject.updateMany({
        where: { examinationId: exam.id },
        data: { marksStatus: "PUBLISHED" },
      }),
      prisma.studentMark.updateMany({
        where: { examinationSubject: { examinationId: exam.id } },
        data: { status: "PUBLISHED" },
      }),
    ]);

    const students = await prisma.student.findMany({
      where: {
        marks: { some: { examinationSubject: { examinationId: exam.id } } },
      },
      select: { userId: true },
    });
    await notifyMany(
      students.map((s) => ({
        userId: s.userId,
        title: "Results published",
        body: `Results for ${exam.title} are now available.`,
        type: "ACADEMIC" as const,
        link: "/student/results",
      })),
    );

    await audit(req, {
      action: "RESULTS_PUBLISHED",
      entityType: "Examination",
      entityId: exam.id,
    });
    ok(res, { published: true });
  }),
);

// ---------------------------------------------------------------- Analysis
router.get(
  "/:id/analysis",
  VIEW,
  asyncHandler(async (req, res) => {
    const exam = await prisma.examination.findUnique({
      where: { id: param(req, 'id') },
      include: {
        subjects: {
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
        },
      },
    });
    if (!exam) throw notFound("Examination not found");

    const bySubject = exam.subjects.map((s) => {
      const scores = s.marks
        .map((m) => m.score)
        .filter((v): v is number => v !== null);
      const avg = scores.length
        ? scores.reduce((a, b) => a + b, 0) / scores.length
        : 0;
      return {
        subjectId: s.subjectId,
        subject: s.subject.name,
        department: s.subject.department.name,
        classId: s.classId,
        entered: scores.length,
        expected: s.marks.length,
        average: round2(avg),
        averagePercent: round2((avg / s.maxScore) * 100),
        highest: scores.length ? Math.max(...scores) : 0,
        lowest: scores.length ? Math.min(...scores) : 0,
        missing: s.marks.filter((m) => m.score === null).length,
      };
    });

    const allScores = exam.subjects
      .flatMap((s) =>
        s.marks.map((m) =>
          m.score === null ? null : (m.score / s.maxScore) * 100,
        ),
      )
      .filter((v): v is number => v !== null);
    ok(res, {
      examination: { id: exam.id, title: exam.title, status: exam.status },
      bySubject,
      overall: {
        average: allScores.length
          ? round2(allScores.reduce((a, b) => a + b, 0) / allScores.length)
          : 0,
        entries: allScores.length,
      },
    });
  }),
);


// ---------------------------------------------------------------- Report remarks
/**
 * Class teacher and principal remarks printed on a student's report card.
 *
 * Remarks are stored per (student, examination) so they can be edited as the
 * marking cycle closes without touching any mark. Only the class teacher of
 * the student's class may write the class-teacher remark; only the principal
 * and administrators may write the principal remark. Both edits are audited.
 */
const remarkSchema = z.object({
  classTeacher: z.string().max(600).nullable().optional(),
  conduct: z.string().max(200).nullable().optional(),
  attendanceNote: z.string().max(300).nullable().optional(),
});

const principalRemarkSchema = z.object({
  principal: z.string().max(600).nullable().optional(),
});

const REMARK_WRITE = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "CLASS_TEACHER",
);

router.get(
  "/:examinationId/remarks",
  VIEW,
  asyncHandler(async (req, res) => {
    const examinationId = param(req, "examinationId");
    const classId = queryString(req, "classId");
    const remarks = await prisma.reportRemark.findMany({
      where: {
        examinationId,
        ...(classId ? { student: { classId } } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { student: { lastName: "asc" } },
    });
    ok(res, remarks);
  }),
);

/** Upserts the class-teacher remark for one student on one examination. */
router.put(
  "/:examinationId/remarks/:studentId",
  REMARK_WRITE,
  asyncHandler(async (req, res) => {
    const body = parse(remarkSchema, req.body);
    const examinationId = param(req, "examinationId");
    const studentId = param(req, "studentId");

    const [examination, student] = await Promise.all([
      prisma.examination.findUnique({
        where: { id: examinationId },
        select: { id: true, title: true, status: true },
      }),
      prisma.student.findUnique({
        where: { id: studentId },
        select: { id: true, classId: true, userId: true, firstName: true, lastName: true },
      }),
    ]);
    if (!examination) throw notFound("Examination not found");
    if (!student) throw notFound("Student not found");

    if (!isAdmin(req) && !["PRINCIPAL", "DEPUTY_PRINCIPAL"].includes(req.user!.role)) {
      if (req.user!.role !== "CLASS_TEACHER") {
        throw forbidden("Only the class teacher can write this remark");
      }
      if (!student.classId || !req.user!.classIds.includes(student.classId)) {
        throw forbidden("You can only write remarks for your own class");
      }
    }

    const existing = await prisma.reportRemark.findUnique({
      where: {
        studentId_examinationId: { studentId, examinationId },
      },
    });

    // A remark written after publication changes an already-issued document, so
    // it is recorded as an amendment in the audit trail rather than a new note.
    const action =
      existing && examination.status === "PUBLISHED"
        ? "REPORT_REMARK_AMENDED_AFTER_PUBLICATION"
        : "REPORT_REMARK_SAVED";

    const remark = await prisma.reportRemark.upsert({
      where: { studentId_examinationId: { studentId, examinationId } },
      update: {
        ...body,
        teacherNoteId: req.user!.id,
        teacherNoteAt: new Date(),
      },
      create: {
        studentId,
        examinationId,
        ...body,
        teacherNoteId: req.user!.id,
        teacherNoteAt: new Date(),
      },
    });

    await audit(req, {
      action,
      entityType: "ReportRemark",
      entityId: remark.id,
      metadata: { examinationId, studentId, examinationStatus: examination.status },
    });
    ok(res, remark);
  }),
);

/** Upserts the principal's remark, which appears signed on the report card. */
router.put(
  "/:examinationId/remarks/:studentId/principal",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const body = parse(principalRemarkSchema, req.body);
    const examinationId = param(req, "examinationId");
    const studentId = param(req, "studentId");

    const remark = await prisma.reportRemark.upsert({
      where: { studentId_examinationId: { studentId, examinationId } },
      update: {
        principal: body.principal,
        principalNoteId: req.user!.id,
        principalNoteAt: new Date(),
      },
      create: {
        studentId,
        examinationId,
        principal: body.principal,
        principalNoteId: req.user!.id,
        principalNoteAt: new Date(),
      },
    });
    await audit(req, {
      action: "REPORT_PRINCIPAL_REMARK_SAVED",
      entityType: "ReportRemark",
      entityId: remark.id,
      metadata: { examinationId, studentId },
    });
    ok(res, remark);
  }),
);

export default router;
