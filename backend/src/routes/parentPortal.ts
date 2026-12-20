import { Router } from "express";
import bcrypt from "bcryptjs";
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
import { conflict, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { kenyanPhone, email as emailSchema } from "../lib/validation.js";
import { authenticate, loadAuthUser } from "../middleware/auth.js";
import { analyseStudent } from "../lib/analytics.js";
import { signAccessTokenForUser } from "../lib/session.js";

const router = Router();

/**
 * Parent portal.
 *
 * Public routes: registration. Everything else requires an authenticated
 * PARENT account, and every student-scoped route re-checks that the student is
 * linked to the requesting parent — the link is the only source of truth.
 */

// Registration is the only public route; it is mounted before the auth guard.
router.post(
  "/register",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        firstName: z.string().min(1),
        lastName: z.string().min(1),
        email: emailSchema,
        phone: kenyanPhone,
        password: z.string().min(8, "Password must be at least 8 characters"),
        occupation: z.string().optional(),
        address: z.string().optional(),
        /** Admission number of a child — links automatically when it matches. */
        childAdmissionNumber: z.string().min(3),
      }),
      req.body,
    );

    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) throw conflict("An account with this email already exists");

    const student = await prisma.student.findUnique({
      where: { admissionNumber: body.childAdmissionNumber.trim().toUpperCase() },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!student) {
      throw notFound(
        "No student was found with that admission number. Check the number or contact the school office.",
      );
    }

    const passwordHash = await bcrypt.hash(body.password, 12);
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: `${body.firstName} ${body.lastName}`,
          email: body.email,
          passwordHash,
          role: "PARENT",
          phone: body.phone,
        },
      });
      const parent = await tx.parent.create({
        data: {
          userId: user.id,
          firstName: body.firstName,
          lastName: body.lastName,
          phone: body.phone,
          occupation: body.occupation,
          address: body.address,
          isVerified: true,
        },
      });
      await tx.parentStudent.create({
        data: {
          parentId: parent.id,
          studentId: student.id,
          relationship: "Parent",
          isPrimary: true,
        },
      });
      return { user, parent };
    });

    await audit(req, {
      action: "PARENT_REGISTERED",
      entityType: "Parent",
      entityId: result.parent.id,
      metadata: { studentId: student.id },
    });

    const authUser = await loadAuthUser(result.user.id);
    const tokens = await signAccessTokenForUser(result.user.id, req);
    ok(res, { ...tokens, user: authUser }, 201);
  }),
);

// Everything below requires a session.
router.use(authenticate);

// ---------------------------------------------------------------- helpers
async function parentForUser(userId: string) {
  return prisma.parent.findUnique({
    where: { userId },
    include: {
      children: {
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              photoUrl: true,
              status: true,
              class: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });
}

/** Asserts the authenticated parent is linked to the student. */
async function assertChild(userId: string, studentId: string) {
  const parent = await prisma.parent.findUnique({ where: { userId } });
  if (!parent) throw forbidden("Only parent accounts can access this resource");
  const link = await prisma.parentStudent.findUnique({
    where: { parentId_studentId: { parentId: parent.id, studentId } },
  });
  if (!link)
    throw forbidden("You can only view information for your own children");
  return { parent, link };
}

// ---------------------------------------------------------------- auth / profile
router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const parent = await parentForUser(req.user!.id);
    if (!parent) throw notFound("Parent profile not found");
    ok(res, parent);
  }),
);

/**
 * Session bootstrap for the parent portal. Returns the same shape as
 * /auth/me so the shared AuthContext can hydrate a parent session.
 */
router.get(
  "/session",
  authenticate,
  asyncHandler(async (req, res) => {
    const parent = await parentForUser(req.user!.id);
    if (!parent) throw notFound("Parent profile not found");
    ok(res, {
      user: {
        id: req.user!.id,
        name: req.user!.name,
        email: req.user!.email,
        role: req.user!.role,
        roles: req.user!.roles,
        departmentIds: req.user!.departmentIds,
        classIds: req.user!.classIds,
        parentId: parent.id,
      },
      parent: {
        id: parent.id,
        firstName: parent.firstName,
        lastName: parent.lastName,
        phone: parent.phone,
      },
      children: parent.children.map((c) => ({
        ...c.student,
        relationship: c.relationship,
      })),
    });
  }),
);

router.patch(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        phone: kenyanPhone.optional(),
        alternatePhone: kenyanPhone.optional(),
        occupation: z.string().nullable().optional(),
        address: z.string().nullable().optional(),
      }),
      req.body,
    );
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user!.id },
    });
    if (!parent) throw notFound("Parent profile not found");
    const updated = await prisma.parent.update({
      where: { id: parent.id },
      data: body,
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- children
router.get(
  "/children",
  authenticate,
  asyncHandler(async (req, res) => {
    const parent = await parentForUser(req.user!.id);
    if (!parent) throw notFound("Parent profile not found");
    ok(
      res,
      parent.children.map((c) => ({
        ...c.student,
        relationship: c.relationship,
        linkId: c.id,
      })),
    );
  }),
);

router.get(
  "/children/:studentId/overview",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);

    const [
      student,
      attendance,
      account,
      recentDiscipline,
      upcoming,
      performance,
    ] = await Promise.all([
      prisma.student.findUnique({
        where: { id: studentId },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          admissionNumber: true,
          admissionDate: true,
          photoUrl: true,
          status: true,
          class: { select: { id: true, name: true } },
          guardians: true,
        },
      }),
      prisma.attendance.findMany({
        where: { studentId },
        orderBy: { date: "desc" },
        take: 30,
      }),
      prisma.studentFeeAccount.findUnique({ where: { studentId } }),
      prisma.disciplineCase.findMany({
        where: { studentId, status: { not: "CLOSED" } },
        orderBy: { occurredAt: "desc" },
        take: 5,
        select: {
          id: true,
          category: true,
          severity: true,
          status: true,
          occurredAt: true,
          resolution: true,
        },
      }),
      prisma.schoolEvent.findMany({
        where: { startsAt: { gte: new Date() } },
        orderBy: { startsAt: "asc" },
        take: 5,
      }),
      analyseStudent(studentId),
    ]);

    if (!student) throw notFound("Student not found");

    const present = attendance.filter(
      (a) => a.status === "PRESENT" || a.status === "LATE",
    ).length;
    ok(res, {
      student,
      attendance: {
        recent: attendance,
        rate: attendance.length
          ? round2((present / attendance.length) * 100)
          : null,
        absences: attendance.filter((a) => a.status === "ABSENT").length,
      },
      finance: account
        ? {
            totalBilled: account.totalBilled,
            totalPaid: account.totalPaid,
            balance: account.balance,
          }
        : null,
      discipline: recentDiscipline,
      events: upcoming,
      academics: performance
        ? {
            currentMeanPercent: performance.currentMeanPercent,
            trend: performance.trend,
            risk: performance.risk.level,
            weakSubjects: performance.weakSubjects,
            examinations: performance.examinations.slice(-3),
          }
        : null,
    });
  }),
);

// ---------------------------------------------------------------- academics
router.get(
  "/children/:studentId/results",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);
    const marks = await prisma.studentMark.findMany({
      where: { studentId, status: "PUBLISHED" },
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
        subjectCode: m.examinationSubject.subject.code,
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

router.get(
  "/children/:studentId/progress",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);
    const performance = await analyseStudent(studentId);
    if (!performance) throw notFound("Student not found");
    ok(res, performance);
  }),
);

// ---------------------------------------------------------------- attendance
router.get(
  "/children/:studentId/attendance",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);
    const { skip, take, page, pageSize } = getPagination(req.query);
    const [records, total] = await Promise.all([
      prisma.attendance.findMany({
        where: { studentId },
        orderBy: { date: "desc" },
        skip,
        take,
      }),
      prisma.attendance.count({ where: { studentId } }),
    ]);
    res.json(paginated(records, total, page, pageSize));
  }),
);

// ---------------------------------------------------------------- finance
router.get(
  "/children/:studentId/fees",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);
    const [account, invoices, payments] = await Promise.all([
      prisma.studentFeeAccount.findUnique({ where: { studentId } }),
      prisma.feeInvoice.findMany({
        where: { studentId },
        orderBy: { issuedAt: "desc" },
      }),
      prisma.payment.findMany({
        where: { studentId },
        orderBy: { paidAt: "desc" },
        include: { receipt: true, mpesaTransaction: true },
      }),
    ]);
    ok(res, { account, invoices, payments });
  }),
);

router.get(
  "/children/:studentId/receipts/:paymentId",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);
    const payment = await prisma.payment.findFirst({
      where: { id: param(req, "paymentId"), studentId, status: "CONFIRMED" },
      include: {
        receipt: true,
        student: {
          select: {
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { name: true } },
          },
        },
        mpesaTransaction: true,
      },
    });
    if (!payment) throw notFound("Receipt not found");
    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    ok(res, { payment, school: settings });
  }),
);

// ---------------------------------------------------------------- teachers
router.get(
  "/children/:studentId/teachers",
  authenticate,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    await assertChild(req.user!.id, studentId);
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      select: { classId: true },
    });
    if (!student?.classId) return ok(res, []);

    const [assignments, classTeacher] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: { classId: student.classId },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          staff: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              jobTitle: true,
              user: { select: { email: true, id: true } },
            },
          },
        },
      }),
      prisma.classGroup.findUnique({
        where: { id: student.classId },
        select: {
          classTeacher: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              jobTitle: true,
              user: { select: { email: true, id: true } },
            },
          },
        },
      }),
    ]);

    ok(res, {
      classTeacher: classTeacher?.classTeacher ?? null,
      subjects: assignments.map((a) => ({
        subject: a.subject,
        teacher: a.staff,
      })),
    });
  }),
);

// ---------------------------------------------------------------- communication
router.get(
  "/messages",
  authenticate,
  asyncHandler(async (req, res) => {
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user!.id },
    });
    if (!parent) throw forbidden();
    const threads = await prisma.messageThread.findMany({
      where: { parentId: parent.id },
      orderBy: { lastMessageAt: "desc" },
      include: {
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
        startedBy: { select: { id: true, name: true, role: true } },
      },
    });
    ok(res, threads);
  }),
);

router.post(
  "/messages",
  authenticate,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        subject: z.string().min(3),
        body: z.string().min(2),
        staffUserId: z.string().optional(),
        studentId: z.string().optional(),
      }),
      req.body,
    );
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user!.id },
    });
    if (!parent) throw forbidden();
    if (body.studentId) await assertChild(req.user!.id, body.studentId);

    const thread = await prisma.messageThread.create({
      data: {
        subject: body.subject,
        parentId: parent.id,
        studentId: body.studentId,
        startedById: req.user!.id,
        lastMessageAt: new Date(),
        messages: {
          create: {
            senderId: req.user!.id,
            parentId: parent.id,
            body: body.body,
          },
        },
      },
      include: { messages: true, startedBy: { select: { name: true } } },
    });
    await audit(req, {
      action: "PARENT_MESSAGE_SENT",
      entityType: "MessageThread",
      entityId: thread.id,
    });
    ok(res, thread, 201);
  }),
);

router.get(
  "/messages/:id",
  authenticate,
  asyncHandler(async (req, res) => {
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user!.id },
    });
    if (!parent) throw forbidden();
    const thread = await prisma.messageThread.findFirst({
      where: { id: param(req, "id"), parentId: parent.id },
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
          include: { sender: { select: { id: true, name: true, role: true } } },
        },
      },
    });
    if (!thread) throw notFound("Conversation not found");
    // Mark teacher replies as read for the parent.
    await prisma.message.updateMany({
      where: {
        threadId: thread.id,
        senderId: { not: req.user!.id },
        isRead: false,
      },
      data: { isRead: true, readAt: new Date() },
    });
    ok(res, thread);
  }),
);

router.post(
  "/messages/:id/reply",
  authenticate,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ body: z.string().min(1) }), req.body);
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user!.id },
    });
    if (!parent) throw forbidden();
    const thread = await prisma.messageThread.findFirst({
      where: { id: param(req, "id"), parentId: parent.id, isClosed: false },
    });
    if (!thread) throw notFound("Conversation not found or closed");
    const message = await prisma.message.create({
      data: {
        threadId: thread.id,
        senderId: req.user!.id,
        parentId: parent.id,
        body: body.body,
      },
    });
    await prisma.messageThread.update({
      where: { id: thread.id },
      data: { lastMessageAt: new Date() },
    });
    ok(res, message, 201);
  }),
);

// ---------------------------------------------------------------- announcements/events
router.get(
  "/announcements",
  authenticate,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const where = {
      isPublished: true,
      OR: [{ audience: "ALL" as const }, { audience: "STUDENTS" as const }],
    };
    const [data, total] = await Promise.all([
      prisma.announcement.findMany({
        where,
        orderBy: { publishedAt: "desc" },
        skip,
        take,
        include: { author: { select: { name: true, role: true } } },
      }),
      prisma.announcement.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

export default router;
