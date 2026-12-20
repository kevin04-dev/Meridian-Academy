import {
  Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { asyncHandler,
  ok,
  parse,
  param,
  queryString,
} from "../lib/http.js";
import { badRequest, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const ADMIN = allowRoles("ADMINISTRATOR");
const ACADEMIC_VIEW = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
  "GAMES_TEACHER",
  "LIBRARIAN",
);

// ---------------------------------------------------------------- Academic years
router.get(
  "/academic-years",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.academicYear.findMany({
      orderBy: { startDate: "desc" },
      include: { terms: { orderBy: { startDate: "asc" } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/academic-years",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(4),
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        isCurrent: z.boolean().optional(),
        terms: z
          .array(
            z.object({
              name: z.string().min(1),
              startDate: z.coerce.date(),
              endDate: z.coerce.date(),
              isCurrent: z.boolean().optional(),
            }),
          )
          .optional(),
      }),
      req.body,
    );
    if (body.endDate <= body.startDate)
      throw badRequest("End date must be after the start date");

    const year = await prisma.$transaction(async (tx) => {
      if (body.isCurrent)
        await tx.academicYear.updateMany({ data: { isCurrent: false } });
      const created = await tx.academicYear.create({
        data: {
          name: body.name,
          startDate: body.startDate,
          endDate: body.endDate,
          isCurrent: body.isCurrent ?? false,
          terms: body.terms ? { create: body.terms } : undefined,
        },
        include: { terms: true },
      });
      if (body.isCurrent) {
        await tx.schoolSettings.upsert({
          where: { id: "singleton" },
          update: { currentAcademicYearId: created.id },
          create: { id: "singleton", currentAcademicYearId: created.id },
        });
      }
      return created;
    });
    await audit(req, {
      action: "ACADEMIC_YEAR_CREATED",
      entityType: "AcademicYear",
      entityId: year.id,
    });
    ok(res, year, 201);
  }),
);

router.patch(
  "/academic-years/:id",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(4).optional(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        isCurrent: z.boolean().optional(),
      }),
      req.body,
    );
    const year = await prisma.$transaction(async (tx) => {
      if (body.isCurrent)
        await tx.academicYear.updateMany({ data: { isCurrent: false } });
      const updated = await tx.academicYear.update({
        where: { id: param(req, 'id') },
        data: body,
      });
      if (body.isCurrent) {
        await tx.schoolSettings.upsert({
          where: { id: "singleton" },
          update: { currentAcademicYearId: updated.id },
          create: { id: "singleton", currentAcademicYearId: updated.id },
        });
      }
      return updated;
    });
    await audit(req, {
      action: "ACADEMIC_YEAR_UPDATED",
      entityType: "AcademicYear",
      entityId: year.id,
    });
    ok(res, year);
  }),
);

// ---------------------------------------------------------------- Terms
router.get(
  "/terms",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.term.findMany({
      where: req.query.academicYearId
        ? { academicYearId: queryString(req, 'academicYearId') }
        : {},
      orderBy: { startDate: "asc" },
      include: { academicYear: { select: { name: true } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/terms",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        academicYearId: z.string(),
        name: z.string().min(1),
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        isCurrent: z.boolean().optional(),
      }),
      req.body,
    );
    const term = await prisma.$transaction(async (tx) => {
      if (body.isCurrent)
        await tx.term.updateMany({ data: { isCurrent: false } });
      const created = await tx.term.create({ data: body });
      if (body.isCurrent) {
        await tx.schoolSettings.upsert({
          where: { id: "singleton" },
          update: { currentTermId: created.id },
          create: { id: "singleton", currentTermId: created.id },
        });
      }
      return created;
    });
    await audit(req, {
      action: "TERM_CREATED",
      entityType: "Term",
      entityId: term.id,
    });
    ok(res, term, 201);
  }),
);

router.patch(
  "/terms/:id",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(1).optional(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        isCurrent: z.boolean().optional(),
      }),
      req.body,
    );
    const term = await prisma.$transaction(async (tx) => {
      if (body.isCurrent)
        await tx.term.updateMany({ data: { isCurrent: false } });
      const updated = await tx.term.update({
        where: { id: param(req, 'id') },
        data: body,
      });
      if (body.isCurrent) {
        await tx.schoolSettings.upsert({
          where: { id: "singleton" },
          update: { currentTermId: updated.id },
          create: { id: "singleton", currentTermId: updated.id },
        });
      }
      return updated;
    });
    ok(res, term);
  }),
);

// ---------------------------------------------------------------- Departments
router.get(
  "/departments",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.department.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: { select: { subjects: true, staff: true } },
        staff: {
          where: { isHod: true },
          select: {
            staff: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                user: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/departments",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        code: z.string().optional(),
        description: z.string().optional(),
      }),
      req.body,
    );
    const dept = await prisma.department.create({ data: body });
    await audit(req, {
      action: "DEPARTMENT_CREATED",
      entityType: "Department",
      entityId: dept.id,
    });
    ok(res, dept, 201);
  }),
);

router.patch(
  "/departments/:id",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2).optional(),
        code: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      }),
      req.body,
    );
    const dept = await prisma.department.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "DEPARTMENT_UPDATED",
      entityType: "Department",
      entityId: dept.id,
    });
    ok(res, dept);
  }),
);

router.get(
  "/departments/:id",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const dept = await prisma.department.findUnique({
      where: { id: param(req, 'id') },
      include: {
        subjects: { orderBy: { name: "asc" } },
        staff: {
          include: {
            staff: {
              include: {
                user: {
                  select: { id: true, name: true, email: true, role: true },
                },
              },
            },
          },
        },
        reports: {
          orderBy: { createdAt: "desc" },
          take: 10,
          include: { author: { select: { name: true } } },
        },
        meetings: { orderBy: { heldAt: "desc" }, take: 10 },
      },
    });
    if (!dept) throw notFound("Department not found");
    ok(res, dept);
  }),
);

// ---------------------------------------------------------------- Subjects
router.get(
  "/subjects",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.subject.findMany({
      where: req.query.departmentId
        ? { departmentId: queryString(req, 'departmentId') }
        : {},
      orderBy: { name: "asc" },
      include: {
        department: { select: { id: true, name: true } },
        _count: { select: { assignments: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/subjects",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        code: z.string().min(1),
        departmentId: z.string(),
        description: z.string().optional(),
      }),
      req.body,
    );
    const subject = await prisma.subject.create({ data: body });
    await audit(req, {
      action: "SUBJECT_CREATED",
      entityType: "Subject",
      entityId: subject.id,
    });
    ok(res, subject, 201);
  }),
);

router.patch(
  "/subjects/:id",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2).optional(),
        code: z.string().min(1).optional(),
        departmentId: z.string().optional(),
        description: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      }),
      req.body,
    );
    const subject = await prisma.subject.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "SUBJECT_UPDATED",
      entityType: "Subject",
      entityId: subject.id,
    });
    ok(res, subject);
  }),
);

// ---------------------------------------------------------------- Classes
router.get(
  "/classes",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.classGroup.findMany({
      orderBy: [{ yearLevel: "asc" }, { name: "asc" }],
      include: {
        classTeacher: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            user: { select: { name: true } },
          },
        },
        _count: { select: { students: true, assignments: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/classes",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(1),
        yearLevel: z.number().int().optional(),
        stream: z.string().optional(),
        capacity: z.number().int().optional(),
        classTeacherId: z.string().optional(),
      }),
      req.body,
    );
    const cls = await prisma.classGroup.create({ data: body });
    await audit(req, {
      action: "CLASS_CREATED",
      entityType: "ClassGroup",
      entityId: cls.id,
    });
    ok(res, cls, 201);
  }),
);

router.patch(
  "/classes/:id",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(1).optional(),
        yearLevel: z.number().int().nullable().optional(),
        stream: z.string().nullable().optional(),
        capacity: z.number().int().nullable().optional(),
        classTeacherId: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
      }),
      req.body,
    );
    const cls = await prisma.classGroup.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "CLASS_UPDATED",
      entityType: "ClassGroup",
      entityId: cls.id,
    });
    ok(res, cls);
  }),
);

// ---------------------------------------------------------------- Classrooms
router.get(
  "/classrooms",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    ok(res, await prisma.classroom.findMany({ orderBy: { name: "asc" } }));
  }),
);

router.post(
  "/classrooms",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(1),
        capacity: z.number().int().optional(),
        building: z.string().optional(),
      }),
      req.body,
    );
    ok(res, await prisma.classroom.create({ data: body }), 201);
  }),
);

// ---------------------------------------------------------------- Teacher assignments
router.get(
  "/teacher-assignments",
  ACADEMIC_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.teacherAssignment.findMany({
      where: {
        ...(req.query.staffId ? { staffId: queryString(req, 'staffId') } : {}),
        ...(req.query.classId ? { classId: queryString(req, 'classId') } : {}),
        ...(req.query.subjectId
          ? { subjectId: queryString(req, 'subjectId') }
          : {}),
      },
      include: {
        staff: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            user: { select: { name: true } },
          },
        },
        subject: {
          select: { id: true, name: true, code: true, departmentId: true },
        },
        class: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    ok(res, data);
  }),
);

router.post(
  "/teacher-assignments",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        staffId: z.string(),
        subjectId: z.string(),
        classId: z.string(),
        academicYearId: z.string().optional(),
        lessonsPerWeek: z.number().int().min(1).max(20).optional(),
      }),
      req.body,
    );
    const assignment = await prisma.teacherAssignment.create({ data: body });
    await audit(req, {
      action: "TEACHER_ASSIGNED",
      entityType: "TeacherAssignment",
      entityId: assignment.id,
      metadata: body,
    });
    ok(res, assignment, 201);
  }),
);

router.delete(
  "/teacher-assignments/:id",
  allowRoles("ADMINISTRATOR", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    await prisma.teacherAssignment.delete({ where: { id: param(req, 'id') } });
    await audit(req, {
      action: "TEACHER_ASSIGNMENT_REMOVED",
      entityType: "TeacherAssignment",
      entityId: param(req, 'id'),
    });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- Grading scales
router.get(
  "/grading-scales",
  ACADEMIC_VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.gradingScale.findMany({
        include: { bands: { orderBy: { minScore: "desc" } } },
      }),
    );
  }),
);

router.post(
  "/grading-scales",
  ADMIN,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        isDefault: z.boolean().optional(),
        bands: z
          .array(
            z.object({
              grade: z.string(),
              minScore: z.number(),
              maxScore: z.number(),
              points: z.number().optional(),
              remark: z.string().optional(),
            }),
          )
          .min(1),
      }),
      req.body,
    );
    const scale = await prisma.$transaction(async (tx) => {
      if (body.isDefault)
        await tx.gradingScale.updateMany({ data: { isDefault: false } });
      return tx.gradingScale.create({
        data: {
          name: body.name,
          isDefault: body.isDefault ?? false,
          bands: { create: body.bands },
        },
        include: { bands: true },
      });
    });
    await audit(req, {
      action: "GRADING_SCALE_CREATED",
      entityType: "GradingScale",
      entityId: scale.id,
    });
    ok(res, scale, 201);
  }),
);

export default router;
