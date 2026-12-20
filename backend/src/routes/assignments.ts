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
import { badRequest, forbidden, notFound, conflict } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify, notifyMany } from "../lib/notify.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

/**
 * Assignments and homework.
 *
 * Teachers create an assignment for one of their assigned class/subject
 * combinations. Students see and submit only assignments for their own class.
 * Marking is limited to the teacher who set it (or the leadership team), and a
 * mark can never exceed the assignment's total.
 */

const router = Router();
router.use(authenticate);

const MANAGE = allowRoles(
  "ADMINISTRATOR",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
);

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
  "PARENT",
);

const ASSIGNMENT_TYPES = [
  "HOMEWORK",
  "ASSIGNMENT",
  "PROJECT",
  "PRACTICAL",
  "REVISION",
] as const;

const attachmentSchema = z.object({
  name: z.string().min(1),
  url: z.string().min(3),
  sizeBytes: z.number().int().nonnegative().optional(),
});

const createSchema = z.object({
  title: z.string().min(3),
  description: z.string().optional(),
  instructions: z.string().optional(),
  type: z.enum(ASSIGNMENT_TYPES).default("ASSIGNMENT"),
  classId: z.string(),
  subjectId: z.string(),
  totalMarks: z.number().positive().max(1000).default(20),
  assignedAt: z.coerce.date().optional(),
  dueAt: z.coerce.date(),
  allowLateSubmission: z.boolean().default(false),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

const submissionSchema = z.object({
  content: z.string().max(20000).optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

/** Confirms the teacher is assigned to the class+subject pair. */
async function assertTaught(
  req: Parameters<typeof isAdmin>[0],
  classId: string,
  subjectId: string,
) {
  if (isAdmin(req)) return;
  if (!req.user!.staffId)
    throw forbidden("Only teaching staff can manage assignments");
  const assignment = await prisma.teacherAssignment.findFirst({
    where: { staffId: req.user!.staffId, classId, subjectId },
    select: { id: true },
  });
  if (!assignment) {
    throw forbidden("You are not assigned to this class and subject");
  }
}

function submissionState(
  assignment: {
    dueAt: Date;
    allowLateSubmission: boolean;
  },
  submittedAt: Date,
) {
  if (submittedAt <= assignment.dueAt) return "ON_TIME";
  return assignment.allowLateSubmission ? "LATE" : "LATE";
}

// ---------------------------------------------------------------- list
router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const classId = queryString(req, "classId");
    const subjectId = queryString(req, "subjectId");
    const type = queryString(req, "type");
    const status = queryString(req, "status");
    const mine = req.query.mine === "true";

    // Students only ever see their own class; parents see their children's class.
    let scopedClassIds: string[] | undefined;
    if (req.user!.role === "STUDENT") {
      const student = await prisma.student.findUnique({
        where: { id: req.user!.studentId ?? "" },
        select: { classId: true },
      });
      if (!student?.classId) return res.json(paginated([], 0, page, pageSize));
      scopedClassIds = [student.classId];
    } else if (req.user!.role === "PARENT" && classId) {
      const parent = await prisma.parent.findUnique({
        where: { userId: req.user!.id },
        select: { children: { select: { studentId: true } } },
      });
      const childIds = parent?.children.map((c) => c.studentId) ?? [];
      const children = await prisma.student.findMany({
        where: { id: { in: childIds }, classId },
        select: { id: true },
      });
      if (!children.length) return res.json(paginated([], 0, page, pageSize));
    } else if (
      ["TEACHER", "CLASS_TEACHER"].includes(req.user!.role) &&
      !isAdmin(req)
    ) {
      const taught = await prisma.teacherAssignment.findMany({
        where: { staffId: req.user!.staffId ?? "" },
        select: { classId: true },
        distinct: ["classId"],
      });
      scopedClassIds = taught.map((t) => t.classId);
      if (!scopedClassIds.length)
        return res.json(paginated([], 0, page, pageSize));
    }

    const where = {
      ...(classId ? { classId } : {}),
      ...(scopedClassIds ? { classId: { in: scopedClassIds } } : {}),
      ...(subjectId ? { subjectId } : {}),
      ...(type ? { type: type as never } : {}),
      ...(mine && req.user!.staffId ? { teacherId: req.user!.staffId } : {}),
      ...(status === "overdue" ? { dueAt: { lt: new Date() } } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              {
                description: { contains: search, mode: "insensitive" as const },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.assignment.findMany({
        where,
        skip,
        take,
        orderBy: [{ dueAt: "desc" }],
        include: {
          class: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true } },
          _count: { select: { submissions: true } },
        },
      }),
      prisma.assignment.count({ where }),
    ]);
    res.json({ ...paginated(data, total, page, pageSize) });
  }),
);

// ---------------------------------------------------------------- student view
router.get(
  "/my",
  allowRoles("STUDENT"),
  asyncHandler(async (req, res) => {
    const student = await prisma.student.findUnique({
      where: { id: req.user!.studentId ?? "" },
      select: { id: true, classId: true },
    });
    if (!student?.classId) return ok(res, { assignments: [], summary: null });

    const assignments = await prisma.assignment.findMany({
      where: { classId: student.classId },
      orderBy: { dueAt: "asc" },
      include: {
        subject: { select: { name: true, code: true } },
        teacher: { select: { firstName: true, lastName: true } },
        submissions: {
          where: { studentId: student.id },
        },
      },
    });

    const now = new Date();
    const items = assignments.map((a) => {
      const submission = a.submissions[0] ?? null;
      return {
        id: a.id,
        title: a.title,
        description: a.description,
        instructions: a.instructions,
        type: a.type,
        subject: a.subject,
        teacher: a.teacher,
        totalMarks: a.totalMarks,
        assignedAt: a.assignedAt,
        dueAt: a.dueAt,
        attachments: a.attachments,
        allowLateSubmission: a.allowLateSubmission,
        submission: submission
          ? {
              id: submission.id,
              content: submission.content,
              submittedAt: submission.submittedAt,
              state: submission.state,
              score: submission.score,
              grade: submission.grade,
              feedback: submission.feedback,
              markedAt: submission.markedAt,
            }
          : null,
        status: submission
          ? submission.markedAt
            ? "MARKED"
            : "SUBMITTED"
          : a.dueAt < now
            ? "OVERDUE"
            : "PENDING",
      };
    });

    ok(res, {
      assignments: items,
      summary: {
        total: items.length,
        pending: items.filter((i) => i.status === "PENDING").length,
        overdue: items.filter((i) => i.status === "OVERDUE").length,
        submitted: items.filter((i) => i.status === "SUBMITTED").length,
        marked: items.filter((i) => i.status === "MARKED").length,
      },
    });
  }),
);

// ---------------------------------------------------------------- detail
router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const assignment = await prisma.assignment.findUnique({
      where: { id: param(req, "id") },
      include: {
        class: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true } },
        submissions: {
          include: {
            student: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
            markedBy: { select: { name: true } },
          },
          orderBy: { submittedAt: "desc" },
        },
      },
    });
    if (!assignment) throw notFound("Assignment not found");

    if (req.user!.role === "STUDENT") {
      const student = await prisma.student.findUnique({
        where: { id: req.user!.studentId ?? "" },
        select: { classId: true },
      });
      if (student?.classId !== assignment.classId) {
        throw forbidden("This assignment belongs to another class");
      }
      // A student never sees classmates' submissions.
      ok(res, {
        ...assignment,
        submissions: assignment.submissions.filter(
          (s) => s.studentId === req.user!.studentId,
        ),
      });
      return;
    }

    if (
      ["TEACHER", "CLASS_TEACHER"].includes(req.user!.role) &&
      !isAdmin(req) &&
      assignment.teacherId !== req.user!.staffId
    ) {
      const taught = await prisma.teacherAssignment.findFirst({
        where: {
          staffId: req.user!.staffId ?? "",
          classId: assignment.classId,
          subjectId: assignment.subjectId,
        },
      });
      if (!taught) throw forbidden("You do not teach this class and subject");
    }
    ok(res, assignment);
  }),
);

// ---------------------------------------------------------------- create
router.post(
  "/",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(createSchema, req.body);
    if (body.dueAt < (body.assignedAt ?? new Date())) {
      throw badRequest("The due date must be after the assignment is issued");
    }
    await assertTaught(req, body.classId, body.subjectId);

    const teacher = req.user!.staffId
      ? await prisma.staff.findUnique({
          where: { id: req.user!.staffId },
          select: { id: true, firstName: true, lastName: true },
        })
      : null;

    const assignment = await prisma.assignment.create({
      data: {
        title: body.title.trim(),
        description: body.description,
        instructions: body.instructions,
        type: body.type,
        classId: body.classId,
        subjectId: body.subjectId,
        teacherId: teacher?.id,
        createdById: req.user!.id,
        totalMarks: body.totalMarks,
        assignedAt: body.assignedAt ?? new Date(),
        dueAt: body.dueAt,
        allowLateSubmission: body.allowLateSubmission,
        attachments: body.attachments ?? [],
      },
      include: {
        class: { select: { name: true } },
        subject: { select: { name: true } },
      },
    });

    // Notify enrolled students so the work reaches the class without a PA announcement.
    const students = await prisma.student.findMany({
      where: { classId: body.classId, status: "ACTIVE" },
      select: { userId: true },
    });
    await notifyMany(
      students.map((s) => ({
        userId: s.userId,
        title: `New ${body.type.toLowerCase()}: ${assignment.title}`,
        body: `${assignment.subject.name} — due ${body.dueAt.toISOString().slice(0, 10)}`,
        type: "ACADEMIC" as const,
        link: "/app/my-assignments",
      })),
    );

    await audit(req, {
      action: "ASSIGNMENT_CREATED",
      entityType: "Assignment",
      entityId: assignment.id,
      metadata: { classId: body.classId, subjectId: body.subjectId },
    });
    ok(res, assignment, 201);
  }),
);

// ---------------------------------------------------------------- update
const updateSchema = z.object({
  title: z.string().min(3).optional(),
  description: z.string().nullable().optional(),
  instructions: z.string().nullable().optional(),
  totalMarks: z.number().positive().max(1000).optional(),
  dueAt: z.coerce.date().optional(),
  allowLateSubmission: z.boolean().optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
  isPublished: z.boolean().optional(),
});

router.patch(
  "/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(updateSchema, req.body);
    const existing = await prisma.assignment.findUnique({
      where: { id: param(req, "id") },
    });
    if (!existing) throw notFound("Assignment not found");
    if (!isAdmin(req) && existing.teacherId !== req.user!.staffId) {
      throw forbidden("Only the teacher who set this assignment can edit it");
    }
    if (
      body.totalMarks !== undefined &&
      body.totalMarks < existing.totalMarks
    ) {
      const above = await prisma.assignmentSubmission.findFirst({
        where: { assignmentId: existing.id, score: { gt: body.totalMarks } },
        select: { id: true },
      });
      if (above) {
        throw conflict(
          "A submission already scored above the new total. Re-mark before reducing the total.",
        );
      }
    }
    const updated = await prisma.assignment.update({
      where: { id: existing.id },
      data: body,
    });
    await audit(req, {
      action: "ASSIGNMENT_UPDATED",
      entityType: "Assignment",
      entityId: updated.id,
      metadata: body,
    });
    ok(res, updated);
  }),
);

router.delete(
  "/:id",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const existing = await prisma.assignment.findUnique({
      where: { id: param(req, "id") },
    });
    if (!existing) throw notFound("Assignment not found");
    await prisma.assignment.delete({ where: { id: existing.id } });
    await audit(req, {
      action: "ASSIGNMENT_DELETED",
      entityType: "Assignment",
      entityId: existing.id,
      metadata: { title: existing.title },
    });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- submissions
router.post(
  "/:id/submissions",
  allowRoles("STUDENT"),
  asyncHandler(async (req, res) => {
    const body = parse(submissionSchema, req.body);
    if (!body.content?.trim() && !body.attachments?.length) {
      throw badRequest("Attach a file or write your answer before submitting");
    }
    const assignment = await prisma.assignment.findUnique({
      where: { id: param(req, "id") },
      select: {
        id: true,
        classId: true,
        dueAt: true,
        allowLateSubmission: true,
        teacherId: true,
        title: true,
        isPublished: true,
      },
    });
    if (!assignment) throw notFound("Assignment not found");
    if (!assignment.isPublished)
      throw badRequest("This assignment is not open yet");

    const student = await prisma.student.findUnique({
      where: { id: req.user!.studentId ?? "" },
      select: { id: true, classId: true },
    });
    if (!student || student.classId !== assignment.classId) {
      throw forbidden("This assignment belongs to another class");
    }
    if (assignment.dueAt < new Date() && !assignment.allowLateSubmission) {
      throw badRequest(
        "The deadline has passed and late submission is not allowed",
      );
    }

    const existing = await prisma.assignmentSubmission.findUnique({
      where: {
        assignmentId_studentId: {
          assignmentId: assignment.id,
          studentId: student.id,
        },
      },
    });
    if (existing?.markedAt) {
      throw conflict(
        "This submission has already been marked and cannot be replaced",
      );
    }
    if (existing) {
      throw conflict("You have already submitted this assignment");
    }

    const submittedAt = new Date();
    const submission = await prisma.assignmentSubmission.create({
      data: {
        assignmentId: assignment.id,
        studentId: student.id,
        content: body.content,
        attachments: body.attachments ?? [],
        submittedAt,
        state: submissionState(assignment, submittedAt),
      },
    });

    if (assignment.teacherId) {
      const staffUser = await prisma.staff.findUnique({
        where: { id: assignment.teacherId },
        select: { userId: true },
      });
      if (staffUser) {
        await notify({
          userId: staffUser.userId,
          title: "New assignment submission",
          body: `${assignment.title} has a new submission`,
          type: "ACADEMIC",
        });
      }
    }

    await audit(req, {
      action: "ASSIGNMENT_SUBMITTED",
      entityType: "AssignmentSubmission",
      entityId: submission.id,
      metadata: { assignmentId: assignment.id },
    });
    ok(res, submission, 201);
  }),
);

const markSchema = z.object({
  score: z.number().nonnegative(),
  feedback: z.string().max(4000).optional(),
  grade: z.string().max(5).optional(),
});

router.patch(
  "/submissions/:submissionId",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(markSchema, req.body);
    const submission = await prisma.assignmentSubmission.findUnique({
      where: { id: param(req, "submissionId") },
      include: {
        assignment: {
          select: { id: true, title: true, totalMarks: true, teacherId: true },
        },
      },
    });
    if (!submission) throw notFound("Submission not found");
    if (
      !isAdmin(req) &&
      submission.assignment.teacherId !== req.user!.staffId &&
      !["ACADEMIC_HOD", "DEPARTMENT_HOD", "SENIOR_TEACHER"].includes(
        req.user!.role,
      )
    ) {
      throw forbidden("Only the teacher who set this assignment can mark it");
    }
    if (body.score > submission.assignment.totalMarks) {
      throw badRequest(
        `Score cannot exceed the assignment total of ${submission.assignment.totalMarks}`,
      );
    }

    const updated = await prisma.assignmentSubmission.update({
      where: { id: submission.id },
      data: {
        score: body.score,
        feedback: body.feedback,
        grade: body.grade,
        markedAt: new Date(),
        markedById: req.user!.id,
      },
    });

    // Tell the student their work has been reviewed.
    const student = await prisma.student.findUnique({
      where: { id: submission.studentId },
      select: { userId: true },
    });
    if (student) {
      const percent = round2(
        (body.score / submission.assignment.totalMarks) * 100,
      );
      await notify({
        userId: student.userId,
        title: "Assignment marked",
        body: `${submission.assignment.title}: ${body.score}/${submission.assignment.totalMarks} (${percent}%)`,
        type: "ACADEMIC",
        link: "/app/my-assignments",
      });
    }

    await audit(req, {
      action: "ASSIGNMENT_MARKED",
      entityType: "AssignmentSubmission",
      entityId: updated.id,
      metadata: { score: body.score },
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- class summary
router.get(
  "/:id/submissions",
  MANAGE,
  asyncHandler(async (req, res) => {
    const assignment = await prisma.assignment.findUnique({
      where: { id: param(req, "id") },
      include: {
        class: { select: { name: true } },
        subject: { select: { name: true } },
        submissions: {
          include: {
            student: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
          },
          orderBy: { submittedAt: "asc" },
        },
      },
    });
    if (!assignment) throw notFound("Assignment not found");

    const roster = await prisma.student.findMany({
      where: { classId: assignment.classId, status: "ACTIVE" },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
      },
      orderBy: { lastName: "asc" },
    });
    const byStudent = new Map(
      assignment.submissions.map((s) => [s.studentId, s]),
    );

    const rows = roster.map((student) => {
      const submission = byStudent.get(student.id) ?? null;
      return {
        student,
        submitted: Boolean(submission),
        state: submission
          ? submission.markedAt
            ? "MARKED"
            : "SUBMITTED"
          : assignment.dueAt < new Date()
            ? "MISSING"
            : "PENDING",
        submission,
      };
    });
    const marked = assignment.submissions.filter(
      (s) => s.markedAt && s.score !== null,
    );
    const average = marked.length
      ? round2(
          marked.reduce((sum, s) => sum + (s.score ?? 0), 0) / marked.length,
        )
      : null;

    ok(res, {
      assignment: {
        id: assignment.id,
        title: assignment.title,
        dueAt: assignment.dueAt,
        totalMarks: assignment.totalMarks,
        class: assignment.class.name,
        subject: assignment.subject.name,
      },
      rows,
      summary: {
        classSize: roster.length,
        submitted: rows.filter((r) => r.submitted).length,
        missing: rows.filter((r) => r.state === "MISSING").length,
        marked: marked.length,
        average,
      },
    });
  }),
);

export default router;
