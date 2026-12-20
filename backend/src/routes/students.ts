import {
  Router } from "express";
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
  queryString,
} from "../lib/http.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { issueInvoice } from "../lib/ledger.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const STAFF_VIEW = allowRoles(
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

const guardianSchema = z.object({
  name: z.string().min(2),
  relationship: z.string().min(2),
  phone: z.string().min(6),
  email: z.string().email().optional(),
  occupation: z.string().optional(),
  address: z.string().optional(),
  isPrimary: z.boolean().optional(),
  isEmergency: z.boolean().optional(),
});

const createStudentSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  admissionNumber: z.string().min(1).optional(),
  gender: z.string().optional(),
  dateOfBirth: z.coerce.date().optional(),
  classId: z.string().optional(),
  address: z.string().optional(),
  bloodGroup: z.string().optional(),
  medicalNotes: z.string().optional(),
  password: z.string().min(8).optional(),
  guardians: z.array(guardianSchema).optional(),

  // Admission paperwork. Everything is optional so the plain "add student"
  // path keeps working with just a name, email and class.
  admissionFormNo: z.string().optional(),
  registrationNo: z.string().optional(),
  religion: z.string().optional(),
  nationality: z.string().optional(),
  category: z.string().optional(),
  medium: z.string().optional(),
  previousSchool: z.string().optional(),
  previousClass: z.string().optional(),
  transferCertNo: z.string().optional(),
  district: z.string().optional(),
  pinCode: z.string().optional(),
  /** Sibling already enrolled; recorded as a second guardian link. */
  siblingName: z.string().optional(),
  siblingAdmissionNumber: z.string().optional(),

  // Fee account created alongside the student, mirroring the online-
  // application conversion flow.
  feeAmount: z.number().nonnegative().optional(),
});

const updateStudentSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  gender: z.string().nullable().optional(),
  dateOfBirth: z.coerce.date().nullable().optional(),
  classId: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  bloodGroup: z.string().nullable().optional(),
  medicalNotes: z.string().nullable().optional(),
  status: z
    .enum(["ACTIVE", "TRANSFERRED", "WITHDRAWN", "GRADUATED", "SUSPENDED"])
    .optional(),
});

async function nextAdmissionNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `MA-${year}-`;
  const last = await prisma.student.findFirst({
    where: { admissionNumber: { startsWith: prefix } },
    orderBy: { admissionNumber: "desc" },
    select: { admissionNumber: true },
  });
  const seq = last ? Number(last.admissionNumber.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

router.get(
  "/",
  STAFF_VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const classId = req.query.classId ? queryString(req, 'classId') : undefined;
    const status = req.query.status ? queryString(req, 'status') : undefined;

    // Class teachers and teachers only see students in their assigned classes.
    const scopedClassIds =
      !isAdmin(req) &&
      ["CLASS_TEACHER", "TEACHER", "SENIOR_TEACHER"].includes(req.user!.role)
        ? req.user!.classIds
        : undefined;

    const where = {
      ...(classId ? { classId } : {}),
      ...(scopedClassIds ? { classId: { in: scopedClassIds } } : {}),
      ...(status ? { status: status as never } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              {
                admissionNumber: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.student.findMany({
        where,
        skip,
        take,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        include: {
          user: {
            select: { id: true, name: true, email: true, isActive: true },
          },
          class: { select: { id: true, name: true } },
        },
      }),
      prisma.student.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  STAFF_VIEW,
  asyncHandler(async (req, res) => {
    const student = await prisma.student.findUnique({
      where: { id: param(req, 'id') },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            lastLoginAt: true,
          },
        },
        class: { select: { id: true, name: true } },
        guardians: true,
        enrollments: {
          include: {
            class: { select: { name: true } },
            academicYear: { select: { name: true } },
          },
          orderBy: { enrolledAt: "desc" },
        },
        feeAccount: true,
        teamMemberships: {
          include: {
            team: { select: { name: true, sport: { select: { name: true } } } },
          },
        },
        _count: {
          select: {
            attendance: true,
            marks: true,
            loans: true,
            disciplineCases: true,
          },
        },
      },
    });
    if (!student) throw notFound("Student not found");
    if (
      !isAdmin(req) &&
      ["CLASS_TEACHER", "TEACHER"].includes(req.user!.role)
    ) {
      if (!student.classId || !req.user!.classIds.includes(student.classId)) {
        throw forbidden("You can only view students in your assigned classes");
      }
    }
    ok(res, student);
  }),
);

router.post(
  "/",
  allowRoles("ADMINISTRATOR", "ADMISSION_OFFICER"),
  asyncHandler(async (req, res) => {
    const body = parse(createStudentSchema, req.body);
    const admissionNumber =
      body.admissionNumber ?? (await nextAdmissionNumber());
    const passwordHash = await bcrypt.hash(
      body.password ?? `Meridian@${admissionNumber.slice(-4)}`,
      12,
    );

    const student = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: `${body.firstName} ${body.lastName}`,
          email: body.email.toLowerCase(),
          passwordHash,
          role: "STUDENT",
          mustChangePassword: true,
        },
      });
      const created = await tx.student.create({
        data: {
          userId: user.id,
          admissionNumber,
          firstName: body.firstName,
          lastName: body.lastName,
          gender: body.gender,
          dateOfBirth: body.dateOfBirth,
          classId: body.classId,
          address: body.address,
          bloodGroup: body.bloodGroup,
          medicalNotes: body.medicalNotes,
          admissionFormNo: body.admissionFormNo,
          registrationNo: body.registrationNo,
          religion: body.religion,
          nationality: body.nationality,
          category: body.category,
          medium: body.medium,
          previousSchool: body.previousSchool,
          previousClass: body.previousClass,
          transferCertNo: body.transferCertNo,
          district: body.district,
          pinCode: body.pinCode,
          guardians: body.guardians ? { create: body.guardians } : undefined,
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          class: true,
        },
      });
      await tx.studentFeeAccount.create({ data: { studentId: created.id } });

      const year = await tx.academicYear.findFirst({
        where: { isCurrent: true },
      });
      if (body.classId) {
        if (year) {
          await tx.studentEnrollment.create({
            data: {
              studentId: created.id,
              classId: body.classId,
              academicYearId: year.id,
            },
          });
        }
      }
      if (body.feeAmount && body.feeAmount > 0) {
        await issueInvoice(tx, {
          studentId: created.id,
          amount: body.feeAmount,
          description: `Admission fees — ${admissionNumber}`,
          classId: body.classId,
          academicYearId: year?.id,
          issuedById: req.user!.id,
        });
      }
      return created;
    });

    await audit(req, {
      action: "STUDENT_CREATED",
      entityType: "Student",
      entityId: student.id,
      metadata: { admissionNumber },
    });
    ok(res, student, 201);
  }),
);

router.patch(
  "/:id",
  allowRoles("ADMINISTRATOR", "ADMISSION_OFFICER"),
  asyncHandler(async (req, res) => {
    const body = parse(updateStudentSchema, req.body);
    const student = await prisma.student.update({
      where: { id: param(req, 'id') },
      data: body,
      include: { user: { select: { id: true, name: true } }, class: true },
    });
    if (body.firstName || body.lastName) {
      await prisma.user.update({
        where: { id: student.userId },
        data: { name: `${student.firstName} ${student.lastName}` },
      });
    }
    await audit(req, {
      action: "STUDENT_UPDATED",
      entityType: "Student",
      entityId: student.id,
      metadata: body,
    });
    ok(res, student);
  }),
);

router.post(
  "/:id/guardians",
  allowRoles("ADMINISTRATOR", "CLASS_TEACHER"),
  asyncHandler(async (req, res) => {
    const body = parse(guardianSchema, req.body);
    const guardian = await prisma.guardian.create({
      data: { ...body, studentId: param(req, 'id') },
    });
    await audit(req, {
      action: "GUARDIAN_ADDED",
      entityType: "Student",
      entityId: param(req, 'id'),
    });
    ok(res, guardian, 201);
  }),
);

router.post(
  "/:id/promote",
  allowRoles("ADMINISTRATOR", "ADMISSION_OFFICER"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ classId: z.string(), academicYearId: z.string().optional() }),
      req.body,
    );
    const year = body.academicYearId
      ? await prisma.academicYear.findUnique({
          where: { id: body.academicYearId },
        })
      : await prisma.academicYear.findFirst({ where: { isCurrent: true } });
    if (!year) throw badRequest("No academic year available for promotion");

    const result = await prisma.$transaction(async (tx) => {
      await tx.studentEnrollment.updateMany({
        where: { studentId: param(req, 'id'), status: "ACTIVE" },
        data: { status: "TRANSFERRED", leftAt: new Date() },
      });
      const enrollment = await tx.studentEnrollment.upsert({
        where: {
          studentId_academicYearId: {
            studentId: param(req, 'id'),
            academicYearId: year.id,
          },
        },
        update: { classId: body.classId, status: "ACTIVE", leftAt: null },
        create: {
          studentId: param(req, 'id'),
          classId: body.classId,
          academicYearId: year.id,
        },
      });
      const student = await tx.student.update({
        where: { id: param(req, 'id') },
        data: { classId: body.classId },
      });
      return { enrollment, student };
    });
    await audit(req, {
      action: "STUDENT_PROMOTED",
      entityType: "Student",
      entityId: param(req, 'id'),
      metadata: body,
    });
    ok(res, result);
  }),
);

router.post(
  "/:id/withdraw",
  allowRoles("ADMINISTRATOR", "ADMISSION_OFFICER"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        reason: z.string().optional(),
        status: z
          .enum(["TRANSFERRED", "WITHDRAWN", "GRADUATED", "SUSPENDED"])
          .default("WITHDRAWN"),
      }),
      req.body,
    );
    const student = await prisma.$transaction(async (tx) => {
      const updated = await tx.student.update({
        where: { id: param(req, 'id') },
        data: { status: body.status, isActive: false },
      });
      await tx.user.update({
        where: { id: updated.userId },
        data: { isActive: false },
      });
      await tx.studentEnrollment.updateMany({
        where: { studentId: updated.id, status: "ACTIVE" },
        data: { status: body.status, leftAt: new Date() },
      });
      return updated;
    });
    await audit(req, {
      action: "STUDENT_WITHDRAWN",
      entityType: "Student",
      entityId: student.id,
      metadata: body,
    });
    ok(res, student);
  }),
);

router.get(
  "/:id/attendance",
  STAFF_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.attendance.findMany({
      where: { studentId: param(req, 'id') },
      orderBy: { date: "desc" },
      take: 200,
    });
    ok(res, data);
  }),
);

router.get(
  "/:id/results",
  STAFF_VIEW,
  asyncHandler(async (req, res) => {
    const data = await prisma.studentMark.findMany({
      where: { studentId: param(req, 'id') },
      include: {
        examinationSubject: {
          include: {
            subject: { select: { name: true, code: true } },
            examination: {
              select: { id: true, title: true, status: true, startsAt: true },
            },
          },
        },
      },
      orderBy: { enteredAt: "desc" },
    });
    ok(res, data);
  }),
);

export default router;