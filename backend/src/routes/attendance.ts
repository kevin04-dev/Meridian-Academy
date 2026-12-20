import {
  Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import {
  asyncHandler,
  dateOnly,
  ok,
  parse,
  round2,
  todayUtc,
  queryString,
} from "../lib/http.js";
import { badRequest, forbidden } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import {
  allowRoles,
  assertClassAccess,
  authenticate,
  isAdmin,
} from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const MARK_ROLES = allowRoles(
  "ADMINISTRATOR",
  "DEPUTY_PRINCIPAL",
  "CLASS_TEACHER",
  "TEACHER",
  "SENIOR_TEACHER",
);
const VIEW_ROLES = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
);

const statusEnum = z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]);

const bulkSchema = z.object({
  classId: z.string(),
  date: z.string(),
  session: z
    .enum(["MORNING", "AFTERNOON", "FULL_DAY", "LESSON"])
    .default("FULL_DAY"),
  records: z
    .array(
      z.object({
        studentId: z.string(),
        status: statusEnum,
        reason: z.string().optional(),
        note: z.string().optional(),
      }),
    )
    .min(1),
});

/** GET /api/attendance?classId=&date= — register for a class on a date. */
router.get(
  "/",
  VIEW_ROLES,
  asyncHandler(async (req, res) => {
    const classId = req.query.classId ? queryString(req, 'classId') : undefined;
    const date = req.query.date ? dateOnly(queryString(req, 'date') ?? '') : todayUtc();
    if (classId) assertClassAccess(req, classId);

    const students = await prisma.student.findMany({
      where: { ...(classId ? { classId } : {}), status: "ACTIVE" },
      orderBy: [{ lastName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        attendance: {
          where: { date },
          select: {
            id: true,
            status: true,
            reason: true,
            note: true,
            session: true,
          },
        },
      },
    });
    ok(res, { date, classId: classId ?? null, students });
  }),
);

/** POST /api/attendance — bulk upsert a class register. */
router.post(
  "/",
  MARK_ROLES,
  asyncHandler(async (req, res) => {
    const body = parse(bulkSchema, req.body);
    assertClassAccess(req, body.classId);
    const date = dateOnly(body.date);

    const studentIds = body.records.map((r) => r.studentId);
    const valid = await prisma.student.findMany({
      where: { id: { in: studentIds }, classId: body.classId },
      select: { id: true },
    });
    if (valid.length !== new Set(studentIds).size) {
      throw badRequest(
        "One or more students do not belong to the selected class",
      );
    }

    const result = await prisma.$transaction(
      body.records.map((r) =>
        prisma.attendance.upsert({
          where: {
            studentId_date_session: {
              studentId: r.studentId,
              date,
              session: body.session,
            },
          },
          update: {
            status: r.status,
            reason: r.reason,
            note: r.note,
            classId: body.classId,
            recordedById: req.user!.id,
          },
          create: {
            studentId: r.studentId,
            classId: body.classId,
            date,
            session: body.session,
            status: r.status,
            reason: r.reason,
            note: r.note,
            recordedById: req.user!.id,
          },
        }),
      ),
    );

    await audit(req, {
      action: "ATTENDANCE_RECORDED",
      entityType: "Attendance",
      entityId: body.classId,
      metadata: {
        date: body.date,
        session: body.session,
        count: result.length,
      },
    });
    ok(res, { saved: result.length, date: body.date });
  }),
);

/** GET /api/attendance/summary?classId=&from=&to= */
router.get(
  "/summary",
  VIEW_ROLES,
  asyncHandler(async (req, res) => {
    const classId = req.query.classId ? queryString(req, 'classId') : undefined;
    if (classId) assertClassAccess(req, classId);
    const from = req.query.from
      ? dateOnly(queryString(req, 'from') ?? '')
      : new Date(Date.now() - 30 * 86400000);
    const to = req.query.to ? dateOnly(queryString(req, 'to') ?? '') : todayUtc();

    const grouped = await prisma.attendance.groupBy({
      by: ["status"],
      where: { date: { gte: from, lte: to }, ...(classId ? { classId } : {}) },
      _count: { _all: true },
    });

    const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
      string,
      number
    >;
    for (const g of grouped) counts[g.status] = g._count._all;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const present = counts.PRESENT + counts.LATE;

    ok(res, {
      from,
      to,
      classId: classId ?? null,
      counts,
      total,
      attendanceRate: total ? round2((present / total) * 100) : 0,
    });
  }),
);

/** GET /api/attendance/trend?days=14 */
router.get(
  "/trend",
  VIEW_ROLES,
  asyncHandler(async (req, res) => {
    const days = Math.min(Number(req.query.days ?? 14), 90);
    const from = new Date(Date.now() - days * 86400000);
    const rows = await prisma.attendance.findMany({
      where: { date: { gte: from } },
      select: { date: true, status: true },
    });
    const byDate = new Map<string, { present: number; total: number }>();
    for (const r of rows) {
      const key = r.date.toISOString().slice(0, 10);
      const entry = byDate.get(key) ?? { present: 0, total: 0 };
      entry.total += 1;
      if (r.status === "PRESENT" || r.status === "LATE") entry.present += 1;
      byDate.set(key, entry);
    }
    const data = [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        rate: v.total ? round2((v.present / v.total) * 100) : 0,
        present: v.present,
        total: v.total,
      }));
    ok(res, data);
  }),
);

/** GET /api/attendance/today — school-wide snapshot for dashboards. */
router.get(
  "/today",
  VIEW_ROLES,
  asyncHandler(async (_req, res) => {
    const date = todayUtc();
    const [studentRows, staffRows, totalStudents, totalStaff] =
      await Promise.all([
        prisma.attendance.groupBy({
          by: ["status"],
          where: { date },
          _count: { _all: true },
        }),
        prisma.staffAttendance.groupBy({
          by: ["status"],
          where: { date },
          _count: { _all: true },
        }),
        prisma.student.count({ where: { status: "ACTIVE" } }),
        prisma.staff.count({ where: { employmentStatus: "ACTIVE" } }),
      ]);
    const tally = (rows: { status: string; _count: { _all: number } }[]) => {
      const out = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
        string,
        number
      >;
      for (const r of rows) out[r.status] = r._count._all;
      return out;
    };
    const students = tally(studentRows);
    const staff = tally(staffRows);
    const studentMarked = Object.values(students).reduce((a, b) => a + b, 0);
    const staffMarked = Object.values(staff).reduce((a, b) => a + b, 0);
    ok(res, {
      date,
      students: {
        ...students,
        marked: studentMarked,
        total: totalStudents,
        rate: studentMarked
          ? round2(((students.PRESENT + students.LATE) / studentMarked) * 100)
          : 0,
      },
      staff: {
        ...staff,
        marked: staffMarked,
        total: totalStaff,
        rate: staffMarked
          ? round2(((staff.PRESENT + staff.LATE) / staffMarked) * 100)
          : 0,
      },
    });
  }),
);

/** GET /api/attendance/me — student's own attendance history. */
router.get(
  "/me",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw forbidden("Only students have a personal attendance record");
    const data = await prisma.attendance.findMany({
      where: { studentId: req.user!.studentId },
      orderBy: { date: "desc" },
      take: 120,
    });
    const present = data.filter(
      (d) => d.status === "PRESENT" || d.status === "LATE",
    ).length;
    ok(res, {
      records: data,
      rate: data.length ? round2((present / data.length) * 100) : 0,
    });
  }),
);

/** Staff attendance */
router.get(
  "/staff",
  allowRoles("ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const date = req.query.date ? dateOnly(queryString(req, 'date') ?? '') : todayUtc();
    const staff = await prisma.staff.findMany({
      where: { employmentStatus: "ACTIVE" },
      orderBy: { lastName: "asc" },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        staffNumber: true,
        jobTitle: true,
        attendance: {
          where: { date },
          select: {
            id: true,
            status: true,
            checkIn: true,
            checkOut: true,
            note: true,
          },
        },
      },
    });
    ok(res, { date, staff });
  }),
);

router.post(
  "/staff",
  allowRoles("ADMINISTRATOR", "DEPUTY_PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        date: z.string(),
        records: z
          .array(
            z.object({
              staffId: z.string(),
              status: statusEnum,
              checkIn: z.string().optional(),
              checkOut: z.string().optional(),
              note: z.string().optional(),
            }),
          )
          .min(1),
      }),
      req.body,
    );
    const date = dateOnly(body.date);
    const result = await prisma.$transaction(
      body.records.map((r) =>
        prisma.staffAttendance.upsert({
          where: { staffId_date: { staffId: r.staffId, date } },
          update: {
            status: r.status,
            checkIn: r.checkIn,
            checkOut: r.checkOut,
            note: r.note,
            recordedById: req.user!.id,
          },
          create: {
            staffId: r.staffId,
            date,
            status: r.status,
            checkIn: r.checkIn,
            checkOut: r.checkOut,
            note: r.note,
            recordedById: req.user!.id,
          },
        }),
      ),
    );
    await audit(req, {
      action: "STAFF_ATTENDANCE_RECORDED",
      entityType: "StaffAttendance",
      metadata: { date: body.date, count: result.length },
    });
    ok(res, { saved: result.length });
  }),
);

/** Repeated absenteeism alerts */
router.get(
  "/alerts",
  allowRoles(
    "ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "CLASS_TEACHER",
    "SENIOR_TEACHER",
  ),
  asyncHandler(async (req, res) => {
    const days = Math.min(Number(req.query.days ?? 30), 120);
    const threshold = Number(req.query.threshold ?? 3);
    const from = new Date(Date.now() - days * 86400000);
    const rows = await prisma.attendance.groupBy({
      by: ["studentId"],
      where: { date: { gte: from }, status: "ABSENT" },
      _count: { _all: true },
      having: { studentId: { _count: { gte: threshold } } },
    });
    const students = await prisma.student.findMany({
      where: { id: { in: rows.map((r) => r.studentId) } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        class: { select: { name: true } },
      },
    });
    const map = new Map(students.map((s) => [s.id, s]));
    const data = rows
      .map((r) => ({ student: map.get(r.studentId), absences: r._count._all }))
      .filter((r) => r.student)
      .sort((a, b) => b.absences - a.absences);
    ok(res, data);
  }),
);

export default router;
