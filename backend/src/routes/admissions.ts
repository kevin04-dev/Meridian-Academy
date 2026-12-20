import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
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
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notifyMany } from "../lib/notify.js";
import { dispatchMessage } from "../lib/communication.js";
import { storeFile, deleteStoredFile } from "../lib/storage.js";
import { kenyanPhone, email as emailSchema } from "../lib/validation.js";
import { authenticate, allowRoles } from "../middleware/auth.js";
import { nextSequence, issueInvoice } from "../lib/ledger.js";

/**
 * Online admissions.
 *
 * The application form is public (with a rate limit on the server). Review,
 * interviews, decisions and conversion into a student record require an
 * administrator, principal or deputy.
 */

const REVIEWERS = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ADMISSION_OFFICER",
);

const publicApplicationSchema = z.object({
  academicYearId: z.string().optional(),
  classId: z.string().optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  otherNames: z.string().optional(),
  gender: z.enum(["Male", "Female"]).optional(),
  dateOfBirth: z.coerce.date().optional(),
  nationality: z.string().optional(),
  religion: z.string().optional(),
  bloodGroup: z.string().optional(),
  medicalNotes: z.string().optional(),
  address: z.string().optional(),
  guardianName: z.string().min(2),
  guardianRelationship: z.string().default("Parent"),
  guardianPhone: kenyanPhone,
  guardianEmail: emailSchema.optional(),
  guardianOccupation: z.string().optional(),
  guardianAddress: z.string().optional(),
  emergencyContact: z.string().optional(),
  previousSchool: z.string().optional(),
  previousClass: z.string().optional(),
  previousResults: z.string().optional(),
  transferReason: z.string().optional(),
  documents: z
    .array(
      z.object({
        type: z.enum([
          "BIRTH_CERTIFICATE",
          "PHOTO",
          "PREVIOUS_REPORT",
          "TRANSFER_LETTER",
          "MEDICAL_RECORD",
          "OTHER",
        ]),
        fileName: z.string(),
        mimeType: z.string(),
        fileBase64: z.string(),
      }),
    )
    .max(10)
    .optional(),
});

function trackingNumber() {
  const year = new Date().getFullYear();
  return `ADM-${year}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

/** Public: admission settings the portal page needs to render the form. */
export function publicAdmissionRouter() {
  const router = Router();

  router.get(
    "/settings",
    asyncHandler(async (_req, res) => {
      const settings = await prisma.schoolSettings.findUnique({
        where: { id: "singleton" },
      });
      const [year, classes] = await Promise.all([
        prisma.academicYear.findFirst({ where: { isCurrent: true } }),
        prisma.classGroup.findMany({
          where: { isActive: true },
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            capacity: true,
            _count: { select: { students: true } },
          },
        }),
      ]);
      ok(res, {
        open: settings?.admissionsOpen ?? false,
        requirements: settings?.admissionRequirements ?? [],
        instructions: settings?.admissionInstructions ?? null,
        schoolName: settings?.schoolName ?? "Meridian Academy",
        academicYear: year ? { id: year.id, name: year.name } : null,
        classes: classes.map((c) => ({
          id: c.id,
          name: c.name,
          spaces: Math.max(0, (c.capacity ?? 0) - c._count.students),
        })),
      });
    }),
  );

  router.post(
    "/applications",
    asyncHandler(async (req, res) => {
      const body = parse(publicApplicationSchema, req.body);

      const settings = await prisma.schoolSettings.findUnique({
        where: { id: "singleton" },
      });
      if (settings && !settings.admissionsOpen) {
        throw badRequest(
          "Admissions are currently closed. Please check back later.",
        );
      }

      // Reject obvious duplicates from the same guardian for the same child.
      const duplicate = await prisma.admissionApplication.findFirst({
        where: {
          guardianPhone: body.guardianPhone,
          firstName: { equals: body.firstName, mode: "insensitive" },
          lastName: { equals: body.lastName, mode: "insensitive" },
          status: { in: ["PENDING", "UNDER_REVIEW", "WAITLISTED", "APPROVED"] },
        },
      });
      if (duplicate) {
        throw conflict(
          `An application for this child already exists. Use tracking number ${duplicate.trackingNumber} to check its status.`,
        );
      }

      const stored = (body.documents ?? []).map((d) => {
        const buffer = Buffer.from(d.fileBase64, "base64");
        const file = storeFile(buffer, d.fileName, d.mimeType, "admissions");
        return { type: d.type, ...file };
      });

      const { documents: _docs, ...fields } = body;
      const application = await prisma.admissionApplication.create({
        data: {
          ...fields,
          trackingNumber: trackingNumber(),
          documents: stored.length
            ? {
                create: stored.map((d) => ({
                  type: d.type,
                  fileName: d.fileName,
                  storageKey: d.storageKey,
                  mimeType: d.mimeType,
                  sizeBytes: d.sizeBytes,
                })),
              }
            : undefined,
          statusHistory: {
            create: { toStatus: "PENDING", note: "Application submitted" },
          },
        },
        select: {
          id: true,
          trackingNumber: true,
          firstName: true,
          lastName: true,
          status: true,
          createdAt: true,
        },
      });

      await audit(req, {
        action: "ADMISSION_APPLICATION_SUBMITTED",
        entityType: "AdmissionApplication",
        entityId: application.id,
      });

      // Acknowledge by SMS when a provider is configured; the log records the truth.
      await dispatchMessage({
        channel: "SMS",
        recipient: body.guardianPhone,
        body: `Meridian Academy: application received for ${body.firstName} ${body.lastName}. Tracking number ${application.trackingNumber}.`,
        relatedType: "AdmissionApplication",
        relatedId: application.id,
      });

      ok(res, application, 201);
    }),
  );

  /** Status lookup by tracking number, guarded by the guardian's phone. */
  router.post(
    "/applications/status",
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          trackingNumber: z.string().min(5),
          guardianPhone: kenyanPhone,
        }),
        req.body,
      );
      const application = await prisma.admissionApplication.findFirst({
        where: {
          trackingNumber: body.trackingNumber.trim().toUpperCase(),
          guardianPhone: body.guardianPhone,
        },
        select: {
          trackingNumber: true,
          firstName: true,
          lastName: true,
          status: true,
          waitlistPosition: true,
          createdAt: true,
          updatedAt: true,
          decisionAt: true,
          reviewNotes: true,
          class: { select: { name: true } },
          interviews: {
            select: {
              scheduledAt: true,
              location: true,
              mode: true,
              status: true,
            },
          },
          statusHistory: {
            orderBy: { createdAt: "asc" },
            select: { toStatus: true, note: true, createdAt: true },
          },
        },
      });
      if (!application) throw notFound("No application matches those details");
      ok(res, application);
    }),
  );

  return router;
}

/** Authenticated administration of applications. */
const router = Router();
router.use(authenticate);

router.get(
  "/",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const status = queryString(req, "status");
    const where = {
      ...(status ? { status: status as never } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              {
                trackingNumber: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                guardianName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              { guardianPhone: { contains: search } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.admissionApplication.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          class: { select: { name: true } },
          academicYear: { select: { name: true } },
          reviewedBy: { select: { name: true } },
          _count: { select: { documents: true, interviews: true } },
        },
      }),
      prisma.admissionApplication.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/stats",
  REVIEWERS,
  asyncHandler(async (_req, res) => {
    const [byStatus, total, classes] = await Promise.all([
      prisma.admissionApplication.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.admissionApplication.count(),
      prisma.admissionApplication.groupBy({
        by: ["classId"],
        where: { status: { in: ["APPROVED", "WAITLISTED"] } },
        _count: { _all: true },
      }),
    ]);
    const year = new Date().getFullYear();
    const monthly = await prisma.$queryRaw<{ month: string; count: bigint }[]>`
      SELECT to_char("createdAt", 'YYYY-MM') AS month, COUNT(*)::bigint AS count
      FROM "AdmissionApplication"
      WHERE EXTRACT(YEAR FROM "createdAt") = ${year}
      GROUP BY 1 ORDER BY 1`;
    const classNames = await prisma.classGroup.findMany({
      where: {
        id: {
          in: classes.map((c) => c.classId).filter((x): x is string => !!x),
        },
      },
      select: { id: true, name: true },
    });
    ok(res, {
      total,
      byStatus: Object.fromEntries(
        byStatus.map((s) => [s.status, s._count._all]),
      ),
      byClass: classes.map((c) => ({
        classId: c.classId,
        name: classNames.find((n) => n.id === c.classId)?.name ?? "Unassigned",
        count: c._count._all,
      })),
      monthly: monthly.map((m) => ({ month: m.month, count: Number(m.count) })),
    });
  }),
);

router.get(
  "/:id",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const application = await prisma.admissionApplication.findUnique({
      where: { id: param(req, "id") },
      include: {
        documents: {
          select: {
            id: true,
            type: true,
            fileName: true,
            sizeBytes: true,
            uploadedAt: true,
          },
        },
        interviews: {
          orderBy: { scheduledAt: "asc" },
          include: { interviewer: { select: { name: true } } },
        },
        statusHistory: { orderBy: { createdAt: "asc" } },
        reviewedBy: { select: { name: true } },
        class: { select: { name: true } },
        academicYear: { select: { name: true } },
        student: { select: { id: true, admissionNumber: true } },
      },
    });
    if (!application) throw notFound("Application not found");
    ok(res, application);
  }),
);

router.patch(
  "/:id/status",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum([
          "PENDING",
          "UNDER_REVIEW",
          "APPROVED",
          "REJECTED",
          "WAITLISTED",
        ]),
        note: z.string().optional(),
        rejectionReason: z.string().optional(),
        waitlistPosition: z.number().int().positive().optional(),
        classId: z.string().optional(),
        academicYearId: z.string().optional(),
      }),
      req.body,
    );

    const application = await prisma.admissionApplication.findUnique({
      where: { id: param(req, "id") },
    });
    if (!application) throw notFound("Application not found");
    if (application.status === "APPROVED" && body.status !== "APPROVED") {
      throw conflict(
        "An approved application cannot be moved back. Withdraw the student instead.",
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.admissionApplication.update({
        where: { id: application.id },
        data: {
          status: body.status,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          reviewNotes: body.note,
          rejectionReason: body.rejectionReason,
          waitlistPosition: body.waitlistPosition,
          classId: body.classId ?? application.classId,
          academicYearId: body.academicYearId ?? application.academicYearId,
          decisionAt: ["APPROVED", "REJECTED", "WAITLISTED"].includes(
            body.status,
          )
            ? new Date()
            : undefined,
        },
      });
      await tx.admissionStatusHistory.create({
        data: {
          applicationId: record.id,
          fromStatus: application.status,
          toStatus: body.status,
          changedById: req.user!.id,
          note: body.note ?? body.rejectionReason,
        },
      });
      return record;
    });

    await audit(req, {
      action: "ADMISSION_STATUS_CHANGED",
      entityType: "AdmissionApplication",
      entityId: updated.id,
      metadata: { from: application.status, to: body.status },
    });

    await dispatchMessage({
      channel: "SMS",
      recipient: updated.guardianPhone,
      body: `Meridian Academy: application ${updated.trackingNumber} is now ${updated.status.replace("_", " ")}.`,
      relatedType: "AdmissionApplication",
      relatedId: updated.id,
    });

    ok(res, updated);
  }),
);

router.post(
  "/:id/interviews",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        scheduledAt: z.coerce.date(),
        location: z.string().optional(),
        mode: z.enum(["IN_PERSON", "ONLINE", "PHONE"]).default("IN_PERSON"),
        interviewerId: z.string().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const application = await prisma.admissionApplication.findUnique({
      where: { id: param(req, "id") },
    });
    if (!application) throw notFound("Application not found");
    const interview = await prisma.admissionInterview.create({
      data: { ...body, applicationId: application.id },
    });
    await prisma.admissionApplication.update({
      where: { id: application.id },
      data: { status: "UNDER_REVIEW" },
    });
    await audit(req, {
      action: "ADMISSION_INTERVIEW_SCHEDULED",
      entityType: "AdmissionInterview",
      entityId: interview.id,
    });
    ok(res, interview, 201);
  }),
);

router.patch(
  "/interviews/:id",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum(["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"])
          .optional(),
        score: z.number().min(0).max(100).optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const interview = await prisma.admissionInterview.update({
      where: { id: param(req, "id") },
      data: body,
    });
    ok(res, interview);
  }),
);

/**
 * Converts an approved application into a real student record: creates the
 * user account, student, guardian links, fee account and (optionally) an
 * invoice — all in one transaction, so a partial student can never be created.
 */
router.post(
  "/:id/approve-to-student",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        classId: z.string(),
        password: z.string().min(8).optional(),
        email: z.string().email().optional(),
        feeAmount: z.number().nonnegative().optional(),
        bloodGroup: z.string().optional(),
      }),
      req.body,
    );

    const application = await prisma.admissionApplication.findUnique({
      where: { id: param(req, "id") },
      include: { documents: true },
    });
    if (!application) throw notFound("Application not found");
    if (application.status !== "APPROVED") {
      throw badRequest(
        "Only an approved application can be converted to a student record",
      );
    }
    if (application.studentId)
      throw conflict("This application has already been converted");

    const year = new Date().getFullYear();
    const prefix = `MA-${year}-`;
    const last = await prisma.student.findFirst({
      where: { admissionNumber: { startsWith: prefix } },
      orderBy: { admissionNumber: "desc" },
      select: { admissionNumber: true },
    });
    const seq = last
      ? Number(last.admissionNumber.slice(prefix.length)) + 1
      : 1;
    const admissionNumber =
      application.admissionNumber ?? `${prefix}${String(seq).padStart(4, "0")}`;

    const email =
      body.email ??
      application.guardianEmail ??
      `${application.firstName}.${application.lastName}.${admissionNumber.slice(-4)}@student.meridian.academy`.toLowerCase();

    const passwordHash = await bcrypt.hash(
      body.password ?? `Meridian@${admissionNumber.slice(-4)}`,
      12,
    );

    const currentYear = await prisma.academicYear.findFirst({
      where: { isCurrent: true },
    });

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: `${application.firstName} ${application.lastName}`,
          email,
          passwordHash,
          role: "STUDENT",
          mustChangePassword: true,
        },
      });
      const student = await tx.student.create({
        data: {
          userId: user.id,
          admissionNumber,
          firstName: application.firstName,
          lastName: application.lastName,
          gender: application.gender,
          dateOfBirth: application.dateOfBirth,
          classId: body.classId,
          address: application.address,
          bloodGroup: body.bloodGroup ?? application.bloodGroup,
          guardians: {
            create: [
              {
                name: application.guardianName,
                relationship: application.guardianRelationship,
                phone: application.guardianPhone,
                email: application.guardianEmail,
                occupation: application.guardianOccupation,
                address: application.guardianAddress,
                isPrimary: true,
                isEmergency: true,
              },
            ],
          },
        },
      });
      await tx.studentFeeAccount.create({ data: { studentId: student.id } });
      if (currentYear) {
        await tx.studentEnrollment.create({
          data: {
            studentId: student.id,
            classId: body.classId,
            academicYearId: currentYear.id,
          },
        });
      }
      if (body.feeAmount && body.feeAmount > 0) {
        await issueInvoice(tx, {
          studentId: student.id,
          amount: body.feeAmount,
          description: `Admission fees — ${application.trackingNumber}`,
          classId: body.classId,
          academicYearId: currentYear?.id,
          issuedById: req.user!.id,
        });
      }
      await tx.admissionApplication.update({
        where: { id: application.id },
        data: {
          studentId: student.id,
          admissionNumber,
          statusHistory: {
            create: {
              fromStatus: application.status,
              toStatus: "APPROVED",
              changedById: req.user!.id,
              note: `Converted to student ${admissionNumber}`,
            },
          },
        },
      });
      return { student, user };
    });

    await audit(req, {
      action: "ADMISSION_CONVERTED",
      entityType: "Student",
      entityId: result.student.id,
      metadata: { applicationId: application.id, admissionNumber },
    });

    ok(
      res,
      {
        ...result.student,
        temporaryPassword: body.password
          ? undefined
          : `Meridian@${admissionNumber.slice(-4)}`,
      },
      201,
    );
  }),
);

/** Document download — reviewers only, streamed from private storage. */
router.get(
  "/documents/:id/download",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const doc = await prisma.admissionDocument.findUnique({
      where: { id: param(req, "id") },
    });
    if (!doc) throw notFound("Document not found");
    const { resolveStoredPath } = await import("../lib/storage.js");
    await audit(req, {
      action: "ADMISSION_DOCUMENT_DOWNLOADED",
      entityType: "AdmissionDocument",
      entityId: doc.id,
    });
    res.download(resolveStoredPath(doc.storageKey), doc.fileName);
  }),
);

router.delete(
  "/documents/:id",
  REVIEWERS,
  asyncHandler(async (req, res) => {
    const doc = await prisma.admissionDocument.findUnique({
      where: { id: param(req, "id") },
    });
    if (!doc) throw notFound("Document not found");
    deleteStoredFile(doc.storageKey);
    await prisma.admissionDocument.delete({ where: { id: doc.id } });
    ok(res, { success: true });
  }),
);

/** Waits list management: returns applications in position order. */
router.get(
  "/waitlist",
  REVIEWERS,
  asyncHandler(async (_req, res) => {
    const data = await prisma.admissionApplication.findMany({
      where: { status: "WAITLISTED" },
      orderBy: [{ waitlistPosition: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        trackingNumber: true,
        firstName: true,
        lastName: true,
        waitlistPosition: true,
        classId: true,
        class: { select: { name: true } },
        createdAt: true,
      },
    });
    ok(res, data);
  }),
);

export default router;
