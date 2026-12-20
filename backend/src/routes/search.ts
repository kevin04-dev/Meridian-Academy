import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { asyncHandler, ok, parse, queryString } from "../lib/http.js";
import { authenticate, isAdmin } from "../middleware/auth.js";
import { getPermissions, type PermissionKey } from "../lib/permissions.js";

/**
 * Unified, permission-aware global search.
 *
 * Each entity group is only queried when the caller holds the permission that
 * governs it, and results are scoped by the caller's role — a class teacher
 * only finds students in their classes, a parent only their own children.
 */

const router = Router();
router.use(authenticate);

type Group =
  | "students"
  | "parents"
  | "staff"
  | "classes"
  | "subjects"
  | "payments"
  | "invoices"
  | "admissions"
  | "documents"
  | "books";

interface SearchHit {
  id: string;
  title: string;
  subtitle?: string;
  href: string;
}

const GROUP_PERMISSION: Record<Group, PermissionKey> = {
  students: "students.view",
  parents: "parents.view",
  staff: "students.view",
  classes: "students.view",
  subjects: "exams.view",
  payments: "payments.view",
  invoices: "finance.view",
  admissions: "admissions.view",
  documents: "documents.view",
  books: "reports.view",
};

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { q, limit } = parse(
      z.object({
        q: z.string().min(2),
        limit: z.coerce.number().int().min(1).max(20).default(5),
      }),
      req.query,
    );
    const requested = queryString(req, "groups");
    const only = requested ? new Set(requested.split(",")) : null;

    // Parents and students get a narrow, self-scoped search only.
    if (req.user!.role === "PARENT")
      return ok(res, await parentSearch(req.user!.id, q, limit));
    if (req.user!.role === "STUDENT")
      return ok(res, await studentSearch(req.user!, q));

    const perms = await getPermissions(req);
    const groups: Group[] = (Object.keys(GROUP_PERMISSION) as Group[]).filter(
      (g) =>
        (isAdmin(req) || perms.has(GROUP_PERMISSION[g])) &&
        (!only || only.has(g)),
    );

    const results: Partial<Record<Group, SearchHit[]>> = {};
    const contains = { contains: q, mode: "insensitive" as const };

    const scopedClassIds =
      !isAdmin(req) &&
      ["CLASS_TEACHER", "TEACHER", "SENIOR_TEACHER"].includes(req.user!.role)
        ? req.user!.classIds
        : undefined;

    if (groups.includes("students")) {
      const rows = await prisma.student.findMany({
        where: {
          ...(scopedClassIds ? { classId: { in: scopedClassIds } } : {}),
          OR: [
            { firstName: contains },
            { lastName: contains },
            { admissionNumber: contains },
            { user: { email: contains } },
          ],
        },
        take: limit,
        orderBy: { lastName: "asc" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          admissionNumber: true,
          class: { select: { name: true } },
        },
      });
      results.students = rows.map((s) => ({
        id: s.id,
        title: `${s.firstName} ${s.lastName}`,
        subtitle: `${s.admissionNumber} · ${s.class?.name ?? "No class"}`,
        href: `/app/students/${s.id}`,
      }));
    }

    if (groups.includes("parents")) {
      const rows = await prisma.parent.findMany({
        where: {
          OR: [
            { firstName: contains },
            { lastName: contains },
            { phone: contains },
            { user: { email: contains } },
          ],
        },
        take: limit,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          children: {
            select: {
              student: { select: { firstName: true, lastName: true } },
            },
          },
        },
      });
      results.parents = rows.map((p) => ({
        id: p.id,
        title: `${p.firstName} ${p.lastName}`,
        subtitle: `${p.phone}${p.children.length ? ` · ${p.children.length} child(ren)` : ""}`,
        href: `/app/parents?open=${p.id}`,
      }));
    }

    if (groups.includes("staff")) {
      const rows = await prisma.staff.findMany({
        where: {
          OR: [
            { firstName: contains },
            { lastName: contains },
            { staffNumber: contains },
            { user: { email: contains } },
          ],
        },
        take: limit,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          staffNumber: true,
          jobTitle: true,
        },
      });
      results.staff = rows.map((s) => ({
        id: s.id,
        title: `${s.firstName} ${s.lastName}`,
        subtitle: `${s.staffNumber}${s.jobTitle ? ` · ${s.jobTitle}` : ""}`,
        href: `/app/staff-performance?open=${s.id}`,
      }));
    }

    if (groups.includes("classes")) {
      const rows = await prisma.classGroup.findMany({
        where: { name: contains },
        take: limit,
        select: {
          id: true,
          name: true,
          _count: { select: { students: true } },
        },
      });
      results.classes = rows.map((c) => ({
        id: c.id,
        title: c.name,
        subtitle: `${c._count.students} students`,
        href: `/app/classes`,
      }));
    }

    if (groups.includes("subjects")) {
      const rows = await prisma.subject.findMany({
        where: { OR: [{ name: contains }, { code: contains }] },
        take: limit,
        select: { id: true, name: true, code: true },
      });
      results.subjects = rows.map((s) => ({
        id: s.id,
        title: s.name,
        subtitle: s.code,
        href: `/app/subjects`,
      }));
    }

    if (groups.includes("payments")) {
      const rows = await prisma.payment.findMany({
        where: {
          OR: [
            { reference: contains },
            { student: { admissionNumber: contains } },
            { student: { lastName: contains } },
          ],
        },
        take: limit,
        orderBy: { paidAt: "desc" },
        select: {
          id: true,
          reference: true,
          amount: true,
          student: { select: { firstName: true, lastName: true } },
        },
      });
      results.payments = rows.map((p) => ({
        id: p.id,
        title: p.reference,
        subtitle: `${p.student.firstName} ${p.student.lastName} · KES ${p.amount.toLocaleString("en-KE")}`,
        href: `/app/finance`,
      }));
    }

    if (groups.includes("invoices")) {
      const rows = await prisma.feeInvoice.findMany({
        where: {
          OR: [
            { invoiceNumber: contains },
            { student: { admissionNumber: contains } },
            { student: { lastName: contains } },
          ],
        },
        take: limit,
        orderBy: { issuedAt: "desc" },
        select: {
          id: true,
          invoiceNumber: true,
          amount: true,
          status: true,
          student: { select: { firstName: true, lastName: true } },
        },
      });
      results.invoices = rows.map((i) => ({
        id: i.id,
        title: i.invoiceNumber,
        subtitle: `${i.student.firstName} ${i.student.lastName} · ${i.status}`,
        href: `/app/finance/invoices`,
      }));
    }

    if (groups.includes("admissions")) {
      const rows = await prisma.admissionApplication.findMany({
        where: {
          OR: [
            { firstName: contains },
            { lastName: contains },
            { trackingNumber: contains },
            { guardianName: contains },
            { guardianPhone: contains },
          ],
        },
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          trackingNumber: true,
          status: true,
        },
      });
      results.admissions = rows.map((a) => ({
        id: a.id,
        title: `${a.firstName} ${a.lastName}`,
        subtitle: `${a.trackingNumber} · ${a.status}`,
        href: `/app/admissions?open=${a.id}`,
      }));
    }

    if (groups.includes("documents")) {
      const rows = await prisma.document.findMany({
        where: { OR: [{ title: contains }, { fileName: contains }] },
        take: limit,
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, category: true },
      });
      results.documents = rows.map((d) => ({
        id: d.id,
        title: d.title,
        subtitle: d.category,
        href: `/app/documents`,
      }));
    }

    if (groups.includes("books")) {
      const rows = await prisma.libraryBook.findMany({
        where: {
          OR: [
            { title: contains },
            { authors: contains },
            { catalogCode: contains },
          ],
        },
        take: limit,
        select: { id: true, title: true, authors: true },
      });
      results.books = rows.map((b) => ({
        id: b.id,
        title: b.title,
        subtitle: b.authors,
        href: `/app/library?open=${b.id}`,
      }));
    }

    const total = Object.values(results).reduce(
      (a, list) => a + (list?.length ?? 0),
      0,
    );
    ok(res, { query: q, groups: results, total });
  }),
);

/** Parents may only find their own children and their teachers. */
async function parentSearch(userId: string, q: string, limit: number) {
  const parent = await prisma.parent.findUnique({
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
            },
          },
        },
      },
    },
  });
  const lower = q.toLowerCase();
  const children = (parent?.children ?? [])
    .filter((c) =>
      `${c.student.firstName} ${c.student.lastName} ${c.student.admissionNumber}`
        .toLowerCase()
        .includes(lower),
    )
    .slice(0, limit)
    .map((c) => ({
      id: c.student.id,
      title: `${c.student.firstName} ${c.student.lastName}`,
      subtitle: c.student.admissionNumber,
      href: "/parent",
    }));

  const teachers = await prisma.staff.findMany({
    where: {
      user: { isActive: true },
      OR: [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
      ],
    },
    take: limit,
    select: { id: true, firstName: true, lastName: true, jobTitle: true },
  });

  return {
    query: q,
    groups: {
      children,
      teachers: teachers.map((t) => ({
        id: t.id,
        title: `${t.firstName} ${t.lastName}`,
        subtitle: t.jobTitle ?? "Teacher",
        href: "/parent/messages",
      })),
    },
    total: children.length + teachers.length,
  };
}

/** Students may only find books and their own class subjects. */
async function studentSearch(user: { studentId?: string }, q: string) {
  const student = user.studentId
    ? await prisma.student.findUnique({
        where: { id: user.studentId },
        select: { classId: true },
      })
    : null;

  const books = await prisma.libraryBook.findMany({
    where: {
      isArchived: false,
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { authors: { contains: q, mode: "insensitive" } },
      ],
    },
    take: 8,
    select: { id: true, title: true, authors: true },
  });

  const subjects = student?.classId
    ? await prisma.teacherAssignment.findMany({
        where: {
          classId: student.classId,
          subject: { name: { contains: q, mode: "insensitive" } },
        },
        take: 8,
        include: { subject: { select: { name: true, code: true } } },
      })
    : [];

  return {
    query: q,
    groups: {
      books: books.map((b) => ({
        id: b.id,
        title: b.title,
        subtitle: b.authors,
        href: "/app/library",
      })),
      subjects: subjects.map((s) => ({
        id: s.subject.code,
        title: s.subject.name,
        subtitle: s.subject.code,
        href: "/app/my-results",
      })),
    },
    total: books.length + subjects.length,
  };
}

export default router;
