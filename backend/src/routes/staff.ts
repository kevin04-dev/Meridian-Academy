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
  parse,
  param,
  queryString,
} from "../lib/http.js";
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const STAFF_VIEW = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "HR_MANAGER",
);

const roleEnum = z.enum([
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
  "NON_TEACHING_STAFF",
]);

const createStaffSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  staffNumber: z.string().min(1).optional(),
  jobTitle: z.string().optional(),
  role: roleEnum,
  isTeaching: z.boolean().default(true),
  phone: z.string().optional(),
  nationalId: z.string().optional(),
  address: z.string().optional(),
  qualifications: z.string().optional(),
  password: z.string().min(8).optional(),
  departmentIds: z.array(z.string()).optional(),
  isHodOf: z.string().optional(),
});

async function nextStaffNumber(): Promise<string> {
  const last = await prisma.staff.findFirst({
    orderBy: { staffNumber: "desc" },
    select: { staffNumber: true },
  });
  const seq = last ? Number(last.staffNumber.replace(/\D/g, "")) + 1 : 1;
  return `ST-${String(seq).padStart(3, "0")}`;
}

router.get(
  "/",
  STAFF_VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const isTeaching =
      req.query.isTeaching === undefined
        ? undefined
        : req.query.isTeaching === "true";
    const departmentId = req.query.departmentId
      ? queryString(req, 'departmentId')
      : undefined;

    const where = {
      ...(isTeaching === undefined ? {} : { isTeaching }),
      ...(departmentId ? { departments: { some: { departmentId } } } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              {
                staffNumber: { contains: search, mode: "insensitive" as const },
              },
              {
                user: {
                  name: { contains: search, mode: "insensitive" as const },
                },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.staff.findMany({
        where,
        skip,
        take,
        orderBy: [{ lastName: "asc" }],
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              isActive: true,
            },
          },
          departments: {
            include: { department: { select: { id: true, name: true } } },
          },
          _count: { select: { assignments: true } },
        },
      }),
      prisma.staff.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  STAFF_VIEW,
  asyncHandler(async (req, res) => {
    const staff = await prisma.staff.findUnique({
      where: { id: param(req, 'id') },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            lastLoginAt: true,
          },
        },
        departments: {
          include: { department: { select: { id: true, name: true } } },
        },
        assignments: {
          include: {
            subject: { select: { name: true, code: true } },
            class: { select: { name: true } },
          },
        },
        classTeacherOf: { select: { id: true, name: true } },
        documents: true,
      },
    });
    if (!staff) throw notFound("Staff member not found");
    ok(res, staff);
  }),
);

router.post(
  "/",
  allowRoles("ADMINISTRATOR", "HR_MANAGER"),
  asyncHandler(async (req, res) => {
    const body = parse(createStaffSchema, req.body);
    const staffNumber = body.staffNumber ?? (await nextStaffNumber());
    const passwordHash = await bcrypt.hash(
      body.password ?? `Meridian@${staffNumber.replace(/\D/g, "")}`,
      12,
    );

    const staff = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: `${body.firstName} ${body.lastName}`,
          email: body.email.toLowerCase(),
          passwordHash,
          role: body.role,
          phone: body.phone,
          mustChangePassword: true,
        },
      });
      const created = await tx.staff.create({
        data: {
          userId: user.id,
          staffNumber,
          firstName: body.firstName,
          lastName: body.lastName,
          jobTitle: body.jobTitle,
          category: body.isTeaching ? "TEACHING" : "NON_TEACHING",
          isTeaching: body.isTeaching,
          phone: body.phone,
          nationalId: body.nationalId,
          address: body.address,
          qualifications: body.qualifications,
          departments: body.departmentIds?.length
            ? {
                create: body.departmentIds.map((id) => ({
                  departmentId: id,
                  isHod: body.isHodOf === id,
                })),
              }
            : undefined,
        },
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
          departments: true,
        },
      });
      return created;
    });

    await audit(req, {
      action: "STAFF_CREATED",
      entityType: "Staff",
      entityId: staff.id,
      metadata: { staffNumber, role: body.role },
    });
    ok(res, staff, 201);
  }),
);

router.patch(
  "/:id",
  allowRoles("ADMINISTRATOR", "HR_MANAGER"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        firstName: z.string().min(1).optional(),
        lastName: z.string().min(1).optional(),
        jobTitle: z.string().nullable().optional(),
        phone: z.string().nullable().optional(),
        address: z.string().nullable().optional(),
        qualifications: z.string().nullable().optional(),
        employmentStatus: z
          .enum([
            "ACTIVE",
            "ON_LEAVE",
            "SUSPENDED",
            "RESIGNED",
            "RETIRED",
            "TERMINATED",
          ])
          .optional(),
        isTeaching: z.boolean().optional(),
      }),
      req.body,
    );
    const staff = await prisma.staff.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "STAFF_UPDATED",
      entityType: "Staff",
      entityId: staff.id,
      metadata: body,
    });
    ok(res, staff);
  }),
);

router.post(
  "/:id/departments",
  allowRoles("ADMINISTRATOR", "HR_MANAGER"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ departmentId: z.string(), isHod: z.boolean().optional() }),
      req.body,
    );
    const link = await prisma.staffDepartment.upsert({
      where: {
        staffId_departmentId: {
          staffId: param(req, 'id'),
          departmentId: body.departmentId,
        },
      },
      update: { isHod: body.isHod ?? false },
      create: {
        staffId: param(req, 'id'),
        departmentId: body.departmentId,
        isHod: body.isHod ?? false,
      },
    });
    await audit(req, {
      action: "STAFF_DEPARTMENT_ASSIGNED",
      entityType: "Staff",
      entityId: param(req, 'id'),
      metadata: body,
    });
    ok(res, link, 201);
  }),
);

router.delete(
  "/:id/departments/:departmentId",
  allowRoles("ADMINISTRATOR", "HR_MANAGER"),
  asyncHandler(async (req, res) => {
    await prisma.staffDepartment.delete({
      where: {
        staffId_departmentId: {
          staffId: param(req, 'id'),
          departmentId: param(req, 'departmentId'),
        },
      },
    });
    ok(res, { success: true });
  }),
);

export default router;