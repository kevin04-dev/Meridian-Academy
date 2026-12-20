import {
  Router } from "express";
import { prisma } from "../config/prisma.js";
import { asyncHandler,
  dateOnly,
  ok,
  round2,
  todayUtc,
  param,
  queryString,
} from "../lib/http.js";
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const REPORT_ROLES = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "LIBRARIAN",
  "GAMES_TEACHER",
);

/** Converts an array of objects to CSV. */
function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(",")),
  ].join("\n");
}

router.get(
  "/:type",
  REPORT_ROLES,
  asyncHandler(async (req, res) => {
    const type = param(req, 'type');
    const from = req.query.from
      ? dateOnly(queryString(req, 'from') ?? '')
      : new Date(Date.now() - 30 * 86400000);
    const to = req.query.to ? dateOnly(queryString(req, 'to') ?? '') : todayUtc();
    const classId = req.query.classId ? queryString(req, 'classId') : undefined;
    const departmentId = req.query.departmentId
      ? queryString(req, 'departmentId')
      : undefined;

    let rows: Record<string, unknown>[] = [];
    let title = "";

    switch (type) {
      case "enrollment": {
        title = "Student enrollment";
        const students = await prisma.student.findMany({
          where: { status: "ACTIVE", ...(classId ? { classId } : {}) },
          include: { class: { select: { name: true } } },
          orderBy: [{ lastName: "asc" }],
        });
        rows = students.map((s) => ({
          admissionNumber: s.admissionNumber,
          name: `${s.firstName} ${s.lastName}`,
          class: s.class?.name ?? "",
          gender: s.gender ?? "",
          admissionDate: s.admissionDate.toISOString().slice(0, 10),
          status: s.status,
        }));
        break;
      }
      case "attendance": {
        title = "Attendance report";
        const records = await prisma.attendance.findMany({
          where: {
            date: { gte: from, lte: to },
            ...(classId ? { classId } : {}),
          },
          include: {
            student: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
                class: { select: { name: true } },
              },
            },
          },
          orderBy: { date: "desc" },
          take: 5000,
        });
        rows = records.map((r) => ({
          date: r.date.toISOString().slice(0, 10),
          admissionNumber: r.student.admissionNumber,
          student: `${r.student.firstName} ${r.student.lastName}`,
          class: r.student.class?.name ?? "",
          status: r.status,
          reason: r.reason ?? "",
        }));
        break;
      }
      case "academic-performance": {
        title = "Academic performance";
        const marks = await prisma.studentMark.findMany({
          where: {
            score: { not: null },
            ...(classId ? { examinationSubject: { classId } } : {}),
          },
          include: {
            student: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
            examinationSubject: {
              include: {
                subject: { select: { name: true, departmentId: true } },
                examination: { select: { title: true } },
              },
            },
          },
          take: 5000,
        });
        rows = marks
          .filter(
            (m) =>
              !departmentId ||
              m.examinationSubject.subject.departmentId === departmentId,
          )
          .map((m) => ({
            examination: m.examinationSubject.examination.title,
            subject: m.examinationSubject.subject.name,
            admissionNumber: m.student.admissionNumber,
            student: `${m.student.firstName} ${m.student.lastName}`,
            score: m.score,
            maxScore: m.examinationSubject.maxScore,
            percent: round2(
              ((m.score ?? 0) / m.examinationSubject.maxScore) * 100,
            ),
            grade: m.grade ?? "",
          }));
        break;
      }
      case "fees": {
        title = "Fees and balances";
        const accounts = await prisma.studentFeeAccount.findMany({
          include: {
            student: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
                class: { select: { name: true } },
              },
            },
          },
          orderBy: { balance: "desc" },
        });
        rows = accounts.map((a) => ({
          admissionNumber: a.student.admissionNumber,
          student: `${a.student.firstName} ${a.student.lastName}`,
          class: a.student.class?.name ?? "",
          billed: a.totalBilled,
          paid: a.totalPaid,
          balance: a.balance,
        }));
        break;
      }
      case "discipline": {
        title = "Discipline cases";
        const cases = await prisma.disciplineCase.findMany({
          include: {
            student: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
          },
          orderBy: { occurredAt: "desc" },
        });
        rows = cases.map((c) => ({
          date: c.occurredAt.toISOString().slice(0, 10),
          admissionNumber: c.student.admissionNumber,
          student: `${c.student.firstName} ${c.student.lastName}`,
          category: c.category,
          severity: c.severity,
          status: c.status,
        }));
        break;
      }
      case "staff-workload": {
        title = "Staff workload";
        const staff = await prisma.staff.findMany({
          where: { isTeaching: true, employmentStatus: "ACTIVE" },
          include: {
            assignments: {
              include: {
                subject: { select: { name: true } },
                class: { select: { name: true } },
              },
            },
          },
        });
        rows = staff.map((s) => ({
          staffNumber: s.staffNumber,
          name: `${s.firstName} ${s.lastName}`,
          jobTitle: s.jobTitle ?? "",
          assignments: s.assignments.length,
          weeklyLessons: s.assignments.reduce(
            (a, x) => a + x.lessonsPerWeek,
            0,
          ),
          subjects: [...new Set(s.assignments.map((a) => a.subject.name))].join(
            "; ",
          ),
        }));
        break;
      }
      case "library-inventory": {
        title = "Library inventory";
        const copies = await prisma.bookCopy.findMany({
          include: { book: { select: { title: true, catalogCode: true } } },
        });
        rows = copies.map((c) => ({
          copyCode: c.copyCode,
          title: c.book.title,
          catalogCode: c.book.catalogCode,
          shelf: c.shelfLocation ?? "",
          condition: c.condition,
          status: c.status,
        }));
        break;
      }
      case "library-borrowing": {
        title = "Library borrowing";
        const loans = await prisma.libraryLoan.findMany({
          include: {
            book: { select: { title: true } },
            borrower: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
              },
            },
          },
          orderBy: { issuedAt: "desc" },
          take: 5000,
        });
        rows = loans.map((l) => ({
          issuedAt: l.issuedAt.toISOString().slice(0, 10),
          dueAt: l.dueAt.toISOString().slice(0, 10),
          returnedAt: l.returnedAt?.toISOString().slice(0, 10) ?? "",
          book: l.book.title,
          borrower: `${l.borrower.firstName} ${l.borrower.lastName}`,
          admissionNumber: l.borrower.admissionNumber,
          status: l.status,
        }));
        break;
      }
      case "sports": {
        title = "Sports participation";
        const members = await prisma.teamMembership.findMany({
          where: { isActive: true },
          include: {
            team: { include: { sport: { select: { name: true } } } },
            student: {
              select: {
                firstName: true,
                lastName: true,
                admissionNumber: true,
                class: { select: { name: true } },
              },
            },
          },
        });
        rows = members.map((m) => ({
          sport: m.team.sport.name,
          team: m.team.name,
          admissionNumber: m.student.admissionNumber,
          student: `${m.student.firstName} ${m.student.lastName}`,
          class: m.student.class?.name ?? "",
          position: m.position ?? "",
        }));
        break;
      }
      case "recruitment": {
        title = "Recruitment";
        const apps = await prisma.jobApplication.findMany({
          include: { vacancy: { select: { title: true, department: true } } },
          orderBy: { createdAt: "desc" },
        });
        rows = apps.map((a) => ({
          reference: a.reference,
          vacancy: a.vacancy.title,
          department: a.vacancy.department,
          applicant: a.applicantName,
          email: a.applicantEmail,
          status: a.status,
          appliedAt: a.createdAt.toISOString().slice(0, 10),
        }));
        break;
      }
      case "syllabus-coverage": {
        title = "Syllabus coverage";
        const topics = await prisma.syllabusTopic.findMany({
          include: {
            syllabus: { include: { subject: { select: { name: true } } } },
            coverage: true,
          },
        });
        rows = topics.map((t) => ({
          subject: t.syllabus.subject.name,
          topic: t.title,
          status: t.coverage[0]?.status ?? "NOT_STARTED",
          completedAt:
            t.coverage[0]?.completedAt?.toISOString().slice(0, 10) ?? "",
        }));
        break;
      }
      case "audit-logs": {
        title = "Audit logs";
        const logs = await prisma.auditLog.findMany({
          where: {
            createdAt: { gte: from, lte: new Date(to.getTime() + 86400000) },
          },
          include: { actor: { select: { name: true, role: true } } },
          orderBy: { createdAt: "desc" },
          take: 5000,
        });
        rows = logs.map((l) => ({
          createdAt: l.createdAt.toISOString(),
          actor: l.actor?.name ?? "System",
          role: l.actor?.role ?? "",
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId ?? "",
          ip: l.ipAddress ?? "",
        }));
        break;
      }
      default:
        throw notFound("Unknown report type");
    }

    await audit(req, {
      action: "REPORT_GENERATED",
      entityType: "Report",
      entityId: type,
      metadata: { rows: rows.length },
    });

    if (req.query.format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
      );
      return res.send(toCsv(rows));
    }

    ok(res, { title, type, generatedAt: new Date(), count: rows.length, rows });
  }),
);

export default router;
