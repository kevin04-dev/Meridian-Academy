import {
  Router } from "express";
import { prisma } from "../config/prisma.js";
import { asyncHandler,
  ok,
  round2,
  todayUtc,
  queryString,
} from "../lib/http.js";
import { authenticate, allowRoles } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

/** School-wide statistics used by the Administrator, Principal and Deputy dashboards. */
async function schoolStats() {
  const today = todayUtc();
  const [
    students,
    teachingStaff,
    nonTeachingStaff,
    classes,
    departments,
    subjects,
    studentAttendance,
    staffAttendance,
    upcomingExams,
    pendingReviews,
    activeLoans,
    overdueLoans,
    feeTotals,
    teams,
    vacancies,
    applications,
    openDiscipline,
    pendingTasks,
    pendingRequests,
    pendingBorrowRequests,
  ] = await Promise.all([
    prisma.student.count({ where: { status: "ACTIVE" } }),
    prisma.staff.count({
      where: { isTeaching: true, employmentStatus: "ACTIVE" },
    }),
    prisma.staff.count({
      where: { isTeaching: false, employmentStatus: "ACTIVE" },
    }),
    prisma.classGroup.count({ where: { isActive: true } }),
    prisma.department.count({ where: { isActive: true } }),
    prisma.subject.count({ where: { isActive: true } }),
    prisma.attendance.groupBy({
      by: ["status"],
      where: { date: today },
      _count: { _all: true },
    }),
    prisma.staffAttendance.groupBy({
      by: ["status"],
      where: { date: today },
      _count: { _all: true },
    }),
    prisma.examination.count({
      where: {
        startsAt: { gte: new Date() },
        status: { in: ["SCHEDULED", "IN_PROGRESS"] },
      },
    }),
    prisma.examination.count({
      where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
    }),
    prisma.libraryLoan.count({ where: { status: "ON_LOAN" } }),
    prisma.libraryLoan.count({ where: { status: "OVERDUE" } }),
    prisma.studentFeeAccount.aggregate({
      _sum: { totalPaid: true, balance: true },
    }),
    prisma.sportsTeam.count({ where: { isActive: true } }),
    prisma.jobVacancy.count({ where: { status: "PUBLISHED" } }),
    prisma.jobApplication.count({
      where: { status: { in: ["SUBMITTED", "INITIAL_REVIEW", "SHORTLISTED"] } },
    }),
    prisma.disciplineCase.count({
      where: { status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_ACTION"] } },
    }),
    prisma.staffTask.count({
      where: {
        status: {
          in: ["ASSIGNED", "ACCEPTED", "IN_PROGRESS", "AWAITING_REVIEW"],
        },
      },
    }),
    prisma.staffRequest.count({
      where: { status: { in: ["SUBMITTED", "IN_REVIEW"] } },
    }),
    prisma.borrowRequest.count({ where: { status: "PENDING" } }),
  ]);

  const tally = (rows: { status: string; _count: { _all: number } }[]) => {
    const out = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
      string,
      number
    >;
    for (const r of rows) out[r.status] = r._count._all;
    return out;
  };
  const sa = tally(studentAttendance);
  const ta = tally(staffAttendance);
  const saTotal = Object.values(sa).reduce((a, b) => a + b, 0);
  const taTotal = Object.values(ta).reduce((a, b) => a + b, 0);

  return {
    totalStudents: students,
    teachingStaff,
    nonTeachingStaff,
    totalClasses: classes,
    totalDepartments: departments,
    totalSubjects: subjects,
    studentAttendanceToday: {
      ...sa,
      marked: saTotal,
      rate: saTotal ? round2(((sa.PRESENT + sa.LATE) / saTotal) * 100) : 0,
    },
    teacherAttendanceToday: {
      ...ta,
      marked: taTotal,
      rate: taTotal ? round2(((ta.PRESENT + ta.LATE) / taTotal) * 100) : 0,
    },
    upcomingExaminations: upcomingExams,
    pendingResultReviews: pendingReviews,
    activeLibraryLoans: activeLoans,
    overdueLibraryBooks: overdueLoans,
    totalFeeCollections: round2(feeTotals._sum.totalPaid ?? 0),
    outstandingFeeBalances: round2(feeTotals._sum.balance ?? 0),
    activeSportsTeams: teams,
    publishedVacancies: vacancies,
    pendingJobApplications: applications,
    openDisciplineCases: openDiscipline,
    pendingTasks,
    pendingStaffRequests: pendingRequests,
    pendingBorrowRequests,
  };
}

router.get(
  "/admin",
  // School-wide totals include fee collections, so this is restricted to the
  // leadership and administration roles — never every authenticated user.
  allowRoles(
    "SUPER_ADMINISTRATOR",
    "ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
  ),
  asyncHandler(async (_req, res) => {
    const stats = await schoolStats();

    const [
      enrollmentByClass,
      staffDistribution,
      recentActivity,
      events,
      announcements,
    ] = await Promise.all([
      prisma.classGroup.findMany({
        where: { isActive: true },
        select: { name: true, _count: { select: { students: true } } },
        orderBy: { name: "asc" },
      }),
      prisma.staff.groupBy({
        by: ["isTeaching"],
        where: { employmentStatus: "ACTIVE" },
        _count: { _all: true },
      }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 15,
        include: { actor: { select: { name: true, role: true } } },
      }),
      prisma.schoolEvent.findMany({
        where: { startsAt: { gte: new Date() } },
        orderBy: { startsAt: "asc" },
        take: 5,
      }),
      prisma.announcement.findMany({
        where: { isPublished: true },
        orderBy: { publishedAt: "desc" },
        take: 5,
        select: { id: true, title: true, category: true, publishedAt: true },
      }),
    ]);

    ok(res, {
      stats,
      enrollmentByClass: enrollmentByClass.map((c) => ({
        name: c.name,
        students: c._count.students,
      })),
      staffDistribution: staffDistribution.map((s) => ({
        type: s.isTeaching ? "Teaching" : "Non-teaching",
        count: s._count._all,
      })),
      recentActivity,
      upcomingEvents: events,
      recentAnnouncements: announcements,
    });
  }),
);

router.get(
  "/principal",
  allowRoles("SUPER_ADMINISTRATOR", "ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (_req, res) => {
    const stats = await schoolStats();
    const [departmentPerformance, examSummary, disciplineSummary] =
      await Promise.all([
        prisma.department.findMany({
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            _count: { select: { subjects: true, staff: true } },
          },
        }),
        prisma.examination.findMany({
          where: { status: { in: ["APPROVED", "PUBLISHED", "UNDER_REVIEW"] } },
          orderBy: { startsAt: "desc" },
          take: 5,
          select: {
            id: true,
            title: true,
            status: true,
            startsAt: true,
            _count: { select: { subjects: true } },
          },
        }),
        prisma.disciplineCase.groupBy({
          by: ["status"],
          _count: { _all: true },
        }),
      ]);
    ok(res, {
      stats,
      departments: departmentPerformance,
      recentExaminations: examSummary,
      discipline: disciplineSummary,
    });
  }),
);

router.get(
  "/deputy",
  asyncHandler(async (_req, res) => {
    const today = todayUtc();
    const [attendance, discipline, timetableIssues, events] = await Promise.all(
      [
        prisma.attendance.groupBy({
          by: ["status"],
          where: { date: today },
          _count: { _all: true },
        }),
        prisma.disciplineCase.findMany({
          where: {
            status: { in: ["OPEN", "UNDER_REVIEW", "AWAITING_ACTION"] },
          },
          orderBy: { occurredAt: "desc" },
          take: 10,
          include: {
            student: {
              select: {
                firstName: true,
                lastName: true,
                class: { select: { name: true } },
              },
            },
          },
        }),
        prisma.timetableConflict.count({
          where: { resolved: false, severity: "CRITICAL" },
        }),
        prisma.schoolEvent.findMany({
          where: { startsAt: { gte: new Date() } },
          orderBy: { startsAt: "asc" },
          take: 5,
        }),
      ],
    );
    const tally = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
      string,
      number
    >;
    for (const a of attendance) tally[a.status] = a._count._all;
    ok(res, {
      attendance: tally,
      openDisciplineCases: discipline,
      timetableIssues,
      upcomingEvents: events,
    });
  }),
);

router.get(
  "/academic-hod",
  asyncHandler(async (_req, res) => {
    const [
      departments,
      subjects,
      academicStaff,
      classes,
      pendingInspections,
      pendingTimetables,
      pendingResults,
      missingMarks,
      coverage,
    ] = await Promise.all([
      prisma.department.count({ where: { isActive: true } }),
      prisma.subject.count({ where: { isActive: true } }),
      prisma.staff.count({
        where: { isTeaching: true, employmentStatus: "ACTIVE" },
      }),
      prisma.classGroup.count({ where: { isActive: true } }),
      prisma.examinationInspection.count({
        where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
      }),
      prisma.timetable.count({
        where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
      }),
      prisma.examination.count({
        where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
      }),
      prisma.examinationSubject.count({
        where: { marksStatus: { in: ["DRAFT", "SUBMITTED"] } },
      }),
      prisma.syllabusTopic.findMany({
        include: { coverage: { select: { status: true } } },
      }),
    ]);
    const completed = coverage.filter((t) =>
      t.coverage.some((c) => c.status === "COMPLETED"),
    ).length;
    ok(res, {
      totalDepartments: departments,
      totalSubjects: subjects,
      academicStaff,
      totalClasses: classes,
      pendingInspections,
      pendingTimetables,
      pendingResults,
      outstandingMarkSubmissions: missingMarks,
      syllabusCoverage: coverage.length
        ? round2((completed / coverage.length) * 100)
        : 0,
    });
  }),
);

router.get(
  "/department-hod",
  asyncHandler(async (req, res) => {
    const departmentId = req.query.departmentId
      ? queryString(req, 'departmentId')
      : req.user!.departmentIds[0];
    if (!departmentId)
      return ok(res, { department: null, message: "No department assigned" });

    const dept = await prisma.department.findUnique({
      where: { id: departmentId },
      include: {
        subjects: { select: { id: true, name: true } },
        staff: {
          include: {
            staff: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
    });
    if (!dept) return ok(res, { department: null });

    const subjectIds = dept.subjects.map((s) => s.id);
    const [examSubjects, classesServed, coverage, reports] = await Promise.all([
      prisma.examinationSubject.findMany({
        where: { subjectId: { in: subjectIds } },
        include: { marks: { select: { score: true } } },
      }),
      prisma.teacherAssignment.findMany({
        where: { subjectId: { in: subjectIds } },
        select: { classId: true },
        distinct: ["classId"],
      }),
      prisma.syllabusTopic.findMany({
        where: { syllabus: { subjectId: { in: subjectIds } } },
        include: { coverage: { select: { status: true } } },
      }),
      prisma.departmentReport.findMany({
        where: { departmentId },
        orderBy: { createdAt: "desc" },
        take: 3,
      }),
    ]);
    const completed = coverage.filter((t) =>
      t.coverage.some((c) => c.status === "COMPLETED"),
    ).length;

    ok(res, {
      department: { id: dept.id, name: dept.name },
      totalSubjects: dept.subjects.length,
      totalTeachers: dept.staff.length,
      classesServed: classesServed.length,
      marksAwaitingSubmission: examSubjects.filter(
        (e) => e.marksStatus === "DRAFT",
      ).length,
      resultsAwaitingReview: examSubjects.filter(
        (e) => e.marksStatus === "SUBMITTED",
      ).length,
      syllabusCoverage: coverage.length
        ? round2((completed / coverage.length) * 100)
        : 0,
      latestReports: reports,
    });
  }),
);

router.get(
  "/class-teacher",
  asyncHandler(async (req, res) => {
    const classId = req.query.classId
      ? queryString(req, 'classId')
      : req.user!.classIds[0];
    if (!classId) return ok(res, { class: null, message: "No class assigned" });
    const today = todayUtc();
    const [cls, attendance, upcomingExams] = await Promise.all([
      prisma.classGroup.findUnique({
        where: { id: classId },
        select: {
          id: true,
          name: true,
          _count: { select: { students: true } },
        },
      }),
      prisma.attendance.groupBy({
        by: ["status"],
        where: { classId, date: today },
        _count: { _all: true },
      }),
      prisma.examinationSubject.findMany({
        where: { classId, examDate: { gte: new Date() } },
        orderBy: { examDate: "asc" },
        take: 5,
        include: {
          subject: { select: { name: true } },
          examination: { select: { title: true } },
        },
      }),
    ]);
    const tally = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
      string,
      number
    >;
    for (const a of attendance) tally[a.status] = a._count._all;
    const marked = Object.values(tally).reduce((a, b) => a + b, 0);
    ok(res, {
      class: cls,
      attendance: {
        ...tally,
        marked,
        rate: marked
          ? round2(((tally.PRESENT + tally.LATE) / marked) * 100)
          : 0,
      },
      upcomingExaminations: upcomingExams,
    });
  }),
);

router.get(
  "/student",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      return ok(res, { message: "No student record linked" });
    const studentId = req.user!.studentId;
    const [attendance, marks, loans, teams, announcements] = await Promise.all([
      prisma.attendance.groupBy({
        by: ["status"],
        where: { studentId },
        _count: { _all: true },
      }),
      prisma.studentMark.findMany({
        where: { studentId, status: "PUBLISHED" },
        include: {
          examinationSubject: {
            select: { maxScore: true, subject: { select: { name: true } } },
          },
        },
        take: 20,
      }),
      prisma.libraryLoan.findMany({
        where: {
          borrowerId: studentId,
          status: { in: ["ON_LOAN", "OVERDUE"] },
        },
        include: { book: { select: { title: true } } },
      }),
      prisma.teamMembership.findMany({
        where: { studentId, isActive: true },
        include: { team: { select: { name: true } } },
      }),
      prisma.announcement.findMany({
        where: { isPublished: true },
        orderBy: { publishedAt: "desc" },
        take: 5,
        select: { id: true, title: true, category: true, publishedAt: true },
      }),
    ]);
    const tally = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
      string,
      number
    >;
    for (const a of attendance) tally[a.status] = a._count._all;
    const total = Object.values(tally).reduce((a, b) => a + b, 0);
    const scores = marks.map((m) =>
      m.score === null ? 0 : (m.score / m.examinationSubject.maxScore) * 100,
    );
    ok(res, {
      attendance: {
        ...tally,
        rate: total ? round2(((tally.PRESENT + tally.LATE) / total) * 100) : 0,
      },
      averageScore: scores.length
        ? round2(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 0,
      recentResults: marks
        .slice(0, 5)
        .map((m) => ({
          subject: m.examinationSubject.subject.name,
          score: m.score,
          grade: m.grade,
        })),
      activeLoans: loans,
      teams,
      announcements,
    });
  }),
);

router.get(
  "/non-teaching",
  asyncHandler(async (req, res) => {
    const [tasks, requests, announcements] = await Promise.all([
      prisma.staffTask.findMany({
        where: { assignedToId: req.user!.id },
        orderBy: { dueAt: "asc" },
        take: 20,
      }),
      prisma.staffRequest.findMany({
        where: { raisedById: req.user!.id },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.announcement.findMany({
        where: { isPublished: true },
        orderBy: { publishedAt: "desc" },
        take: 5,
        select: { id: true, title: true, category: true, publishedAt: true },
      }),
    ]);
    ok(res, {
      assignedTasks: tasks.length,
      pendingTasks: tasks.filter(
        (t) => !["COMPLETED", "CANCELLED"].includes(t.status),
      ).length,
      openRequests: requests.filter((r) =>
        ["SUBMITTED", "IN_REVIEW"].includes(r.status),
      ).length,
      tasks,
      requests,
      announcements,
    });
  }),
);

export default router;
