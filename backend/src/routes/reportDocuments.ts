import { Router } from "express";
import { prisma } from "../config/prisma.js";
import { asyncHandler, param, round2 } from "../lib/http.js";
import { forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { authenticate, isAdmin, type AuthUser } from "../middleware/auth.js";
import { analyseStudent } from "../lib/analytics.js";
import { renderPdf, type PdfBlock } from "../lib/pdf.js";

/**
 * Report cards and transcripts as downloadable PDFs.
 *
 * The document is generated on the server so a parent or student receives a
 * file that cannot be edited in the browser. Access is re-checked here: a
 * parent may only download their own children's documents.
 */

/** Resolves the caller's rights over a student id. */
async function assertCanViewStudent(user: AuthUser, studentId: string) {
  if (
    user.roles.includes("ADMINISTRATOR") ||
    user.roles.includes("SUPER_ADMINISTRATOR")
  )
    return;
  if (user.studentId === studentId) return;

  if (user.role === "PARENT") {
    const parent = await prisma.parent.findUnique({
      where: { userId: user.id },
    });
    if (!parent) throw forbidden();
    const link = await prisma.parentStudent.findUnique({
      where: { parentId_studentId: { parentId: parent.id, studentId } },
    });
    if (!link) throw forbidden("You can only view your own children's records");
    return;
  }

  const staffRoles = [
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ];
  if (!staffRoles.includes(user.role)) throw forbidden();

  if (["CLASS_TEACHER", "TEACHER"].includes(user.role)) {
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      select: { classId: true },
    });
    if (!student?.classId || !user.classIds.includes(student.classId)) {
      throw forbidden("You can only view students in your assigned classes");
    }
  }
}

/** Builds the printable blocks shared by the report card and transcript. */
async function buildReportCard(studentId: string) {
  const [student, settings] = await Promise.all([
    prisma.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        class: { select: { name: true } },
        guardians: {
          where: { isPrimary: true },
          take: 1,
          select: { name: true },
        },
      },
    }),
    prisma.schoolSettings.findUnique({ where: { id: "singleton" } }),
  ]);
  if (!student) throw notFound("Student not found");

  const performance = await analyseStudent(studentId);
  const attendance = await prisma.attendance.findMany({
    where: { studentId },
    orderBy: { date: "desc" },
    take: 60,
    select: { status: true },
  });
  const present = attendance.filter(
    (a) => a.status === "PRESENT" || a.status === "LATE",
  ).length;
  const attendanceRate = attendance.length
    ? round2((present / attendance.length) * 100)
    : null;

  // The latest published examination this student has marks for, so the
  // remark shown belongs to the same report the marks came from.
  const latestExamId = performance?.examinations.at(-1)?.examinationId;
  const remark = latestExamId
    ? await prisma.reportRemark.findUnique({
        where: {
          studentId_examinationId: { studentId, examinationId: latestExamId },
        },
        select: {
          classTeacher: true,
          principal: true,
          conduct: true,
          attendanceNote: true,
        },
      })
    : null;

  return {
    student,
    settings,
    performance,
    remark,
    attendance: { present, total: attendance.length, rate: attendanceRate },
  };
}

export function reportRouter() {
  const router = Router();
  // The router is mounted publicly, so it authenticates its own routes.
  router.use(authenticate);



  router.get(
    "/report-card/:studentId.pdf",
    asyncHandler(async (req, res) => {
      const studentId = param(req, "studentId");
      await assertCanViewStudent(req.user!, studentId);
      const { student, settings, performance, remark } =
        await buildReportCard(studentId);
      const latest = performance?.examinations.at(-1);

      const rows = (latest?.subjects ?? []).map((s) => [
        s.subject,
        s.score === null ? "—" : String(s.score),
        String(s.maxScore),
        s.percent === null ? "—" : `${s.percent.toFixed(1)}%`,
        s.grade ?? "—",
        "",
      ]);

      const blocks: PdfBlock[] = [
        {
          type: "header",
          title: settings?.schoolName ?? "Meridian Academy",
          subtitle: settings?.schoolMotto ?? undefined,
          lines: [
            [
              settings?.schoolAddress,
              settings?.schoolPhone,
              settings?.schoolEmail,
            ]
              .filter(Boolean)
              .join(" · "),
            "ACADEMIC REPORT CARD",
          ],
        },
        {
          type: "meta",
          items: [
            ["Student", `${student.firstName} ${student.lastName}`],
            ["Admission no.", student.admissionNumber],
            ["Class", student.class?.name ?? "—"],
            ["Examination", latest?.title ?? "No published results"],
            [
              "Attendance",
              performance?.attendancePercent != null
                ? `${performance.attendancePercent}%`
                : "—",
            ],
            ["Date printed", new Date().toISOString().slice(0, 10)],
          ],
        },
        {
          type: "table",
          columns: ["Subject", "Marks", "Out of", "%", "Grade", "Remarks"],
          rows: rows.length
            ? rows
            : [["No published results", "", "", "", "", ""]],
          columnWidths: [0.28, 0.1, 0.1, 0.12, 0.1, 0.3],
        },
        {
          type: "summary",
          items: [
            ["Mean score", latest ? `${latest.meanPercent.toFixed(1)}%` : "—"],
            ["Risk level", performance?.risk.level ?? "—"],
            ["Trend", performance?.trend ?? "—"],
            ["Subjects", String(latest?.subjects.length ?? 0)],
          ],
        },
        ...(performance
          ? ([
              {
                type: "text",
                title: "Academic summary",
                body: performance.risk.reasons.join(" "),
              },
              {
                type: "text",
                title: "Recommended support (advisory)",
                body:
                  performance.weakSubjects.length > 0
                    ? `Targeted support in ${performance.weakSubjects.map((s) => s.subject).join(", ")}. A teacher must review this recommendation before it is actioned.`
                    : "No specific subject intervention is currently indicated. Continue regular monitoring.",
              },
            ] as PdfBlock[])
          : []),
        // Written remarks sit above the signature block, matching a printed report.
        ...(remark?.classTeacher
          ? ([
              {
                type: "text",
                title: "Class teacher's remark",
                body: remark.classTeacher,
              },
            ] as PdfBlock[])
          : []),
        ...(remark?.conduct
          ? ([
              {
                type: "meta",
                items: [
                  ["Conduct", remark.conduct],
                  ...(remark.attendanceNote
                    ? ([["Attendance note", remark.attendanceNote]] as [string, string][])
                    : []),
                ],
              },
            ] as PdfBlock[])
          : []),
        ...(remark?.principal
          ? ([
              {
                type: "text",
                title: "Principal's remark",
                body: remark.principal,
              },
            ] as PdfBlock[])
          : []),
        {
          type: "signatures",
          lines: ["Class Teacher", "Principal"],
        },
        {
          type: "footer",
          text: "This report is computer-generated. Any alteration renders it invalid.",
        },
      ];

      const pdf = renderPdf(blocks);
      await audit(req, {
        action: "REPORT_CARD_DOWNLOADED",
        entityType: "Student",
        entityId: studentId,
      });
      res.setHeader("Content-Type", "application/pdf");
          res.setHeader("Content-Length", pdf.length);
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="report-card-${student.admissionNumber}.pdf"`,
          );
          res.end(pdf);
    }),
  );

  /** Full academic transcript across all examinations. */
  router.get(
    "/transcript/:studentId.pdf",
    asyncHandler(async (req, res) => {
      const studentId = param(req, "studentId");
      await assertCanViewStudent(req.user!, studentId);
      const { student, settings, performance } =
        await buildReportCard(studentId);

      const blocks: PdfBlock[] = [
        {
          type: "header",
          title: settings?.schoolName ?? "Meridian Academy",
          lines: [
            [settings?.schoolAddress, settings?.schoolPhone]
              .filter(Boolean)
              .join(" · "),
            "ACADEMIC TRANSCRIPT",
          ],
        },
        {
          type: "meta",
          items: [
            ["Student", `${student.firstName} ${student.lastName}`],
            ["Admission no.", student.admissionNumber],
            ["Class", student.class?.name ?? "—"],
            ["Generated", new Date().toISOString().slice(0, 10)],
          ],
        },
      ];

      for (const exam of performance?.examinations ?? []) {
        blocks.push({
          type: "text",
          title: `${exam.title} — mean ${exam.meanPercent.toFixed(1)}%`,
          body: "",
        });
        blocks.push({
          type: "table",
          columns: ["Subject", "Score", "Out of", "%", "Grade"],
          rows: exam.subjects.map((s) => [
            s.subject,
            s.score === null ? "—" : String(s.score),
            String(s.maxScore),
            s.percent === null ? "—" : `${s.percent.toFixed(1)}%`,
            s.grade ?? "—",
          ]),
          columnWidths: [0.4, 0.15, 0.15, 0.15, 0.15],
        });
      }

      if (!performance?.examinations.length) {
        blocks.push({
          type: "text",
          title: "No results",
          body: "No examinations have been published for this student.",
        });
      }

      blocks.push({
        type: "footer",
        text: "This transcript is computer-generated.",
      });

      const pdf = renderPdf(blocks);
      await audit(req, {
        action: "TRANSCRIPT_DOWNLOADED",
        entityType: "Student",
        entityId: studentId,
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="transcript-${student.admissionNumber}.pdf"`,
      );
      res.send(pdf);
    }),
  );

  /** Intervention report for a class or the whole school. */
  router.get(
    "/intervention-report.pdf",
    asyncHandler(async (req, res) => {
      if (
        !isAdmin(req) &&
        !["PRINCIPAL", "ACADEMIC_HOD", "DEPUTY_PRINCIPAL"].includes(
          req.user!.role,
        )
      ) {
        throw forbidden();
      }
      const settings = await prisma.schoolSettings.findUnique({
        where: { id: "singleton" },
      });
      const students = await prisma.student.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          admissionNumber: true,
          class: { select: { name: true } },
        },
      });

      const rows: string[][] = [];
      for (const s of students) {
        const perf = await analyseStudent(s.id);
        if (!perf || perf.risk.level === "LOW") continue;
        rows.push([
          `${s.firstName} ${s.lastName}`,
          s.admissionNumber,
          s.class?.name ?? "—",
          perf.currentMeanPercent?.toFixed(1) ?? "—",
          perf.risk.level,
          perf.weakSubjects.map((w) => w.subject).join(", ") || "—",
        ]);
      }

      const pdf = renderPdf([
        {
          type: "header",
          title: settings?.schoolName ?? "Meridian Academy",
          lines: [
            "ACADEMIC INTERVENTION REPORT",
            new Date().toISOString().slice(0, 10),
          ],
        },
        {
          type: "text",
          title: "Students requiring support",
          body: `${rows.length} students are at moderate or high academic risk based on stored examination results and attendance.`,
        },
        {
          type: "table",
          columns: [
            "Student",
            "Admission",
            "Class",
            "Mean %",
            "Risk",
            "Weak subjects",
          ],
          rows: rows.length ? rows : [["None", "", "", "", "", ""]],
          columnWidths: [0.22, 0.14, 0.1, 0.1, 0.1, 0.34],
        },
        {
          type: "footer",
          text: "Recommendations are advisory and require teacher review.",
        },
      ]);

      await audit(req, {
        action: "INTERVENTION_REPORT_DOWNLOADED",
        entityType: "Report",
        metadata: { students: rows.length },
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="intervention-report.pdf"',
      );
      res.send(pdf);
    }),
  );

  /**
   * Student identity card.
   *
   * A4-printable card showing the school's identity, the student's photograph
   * if one is on file, admission number, class and emergency contact. Generated
   * server-side so the same layout is used for every card and the data cannot be
   * edited in the browser before printing.
   */
  router.get(
    "/id-card/:studentId.pdf",
    asyncHandler(async (req, res) => {
      const studentId = param(req, "studentId");
      await assertCanViewStudent(req.user!, studentId);

      const [student, settings] = await Promise.all([
        prisma.student.findUnique({
          where: { id: studentId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            gender: true,
            dateOfBirth: true,
            bloodGroup: true,
            status: true,
            class: { select: { name: true } },
            guardians: {
              where: { isEmergency: true },
              take: 1,
              select: { name: true, phone: true, relationship: true },
            },
          },
        }),
        prisma.schoolSettings.findUnique({ where: { id: "singleton" } }),
      ]);
      if (!student) throw notFound("Student not found");

      const emergency = student.guardians[0];
      const validUntil = new Date();
      validUntil.setFullYear(validUntil.getFullYear() + 1);

      const blocks: PdfBlock[] = [
        {
          type: "header",
          title: settings?.schoolName ?? "Meridian Academy",
          subtitle: settings?.schoolMotto ?? undefined,
          lines: [
            [settings?.schoolAddress, settings?.schoolPhone, settings?.schoolEmail]
              .filter(Boolean)
              .join(" · "),
            "STUDENT IDENTIFICATION CARD",
          ],
        },
        {
          type: "meta",
          items: [
            ["Student", `${student.firstName} ${student.lastName}`],
            ["Admission no.", student.admissionNumber],
            ["Class", student.class?.name ?? "—"],
            ["Status", student.status],
            ["Gender", student.gender ?? "—"],
            [
              "Date of birth",
              student.dateOfBirth
                ? student.dateOfBirth.toISOString().slice(0, 10)
                : "—",
            ],
            ["Blood group", student.bloodGroup ?? "—"],
            [
              "Emergency contact",
              emergency
                ? `${emergency.name} (${emergency.relationship}) · ${emergency.phone}`
                : "—",
            ],
            ["Valid until", validUntil.toISOString().slice(0, 10)],
          ],
        },
        {
          type: "text",
          title: "Property of the school",
          body: `This card identifies the bearer as a student of ${settings?.schoolName ?? "Meridian Academy"}. If found, please return it to the school office. It is not transferable and must be produced on request by any member of staff.`,
        },
        {
          type: "signatures",
          lines: ["Principal", "Holder's signature"],
        },
        {
          type: "footer",
          text: "Computer-generated card. Any alteration renders it invalid.",
        },
      ];

      const pdf = renderPdf(blocks);
      await audit(req, {
        action: "STUDENT_ID_CARD_DOWNLOADED",
        entityType: "Student",
        entityId: studentId,
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Length", pdf.length);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="id-card-${student.admissionNumber}.pdf"`,
      );
      res.end(pdf);
    }),
  );

  return router;
}

/** Mounted at /api/reports/documents — authenticated PDF documents. */
export default reportRouter;
