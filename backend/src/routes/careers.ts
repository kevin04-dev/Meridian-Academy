import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { asyncHandler, ok, parse, param } from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { storeFile } from "../lib/storage.js";

/**
 * PUBLIC careers portal. No authentication is required to browse vacancies or
 * submit an application. Applicants never receive an internal account.
 */
const router = Router();

router.get(
  "/vacancies",
  asyncHandler(async (_req, res) => {
    const data = await prisma.jobVacancy.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        reference: true,
        title: true,
        department: true,
        jobCategory: true,
        description: true,
        requirements: true,
        qualifications: true,
        experienceYears: true,
        positions: true,
        employmentType: true,
        location: true,
        salaryRange: true,
        opensAt: true,
        closingDate: true,
        requiredDocuments: true,
        _count: { select: { applications: true } },
      },
    });
    ok(res, data);
  }),
);

router.get(
  "/vacancies/:id",
  asyncHandler(async (req, res) => {
    const vacancy = await prisma.jobVacancy.findFirst({
      where: { id: param(req, 'id'), status: "PUBLISHED" },
      select: {
        id: true,
        reference: true,
        title: true,
        department: true,
        jobCategory: true,
        description: true,
        requirements: true,
        qualifications: true,
        experienceYears: true,
        positions: true,
        employmentType: true,
        location: true,
        salaryRange: true,
        opensAt: true,
        closingDate: true,
        requiredDocuments: true,
      },
    });
    if (!vacancy) throw notFound("Vacancy not found");
    ok(res, vacancy);
  }),
);

const applicationSchema = z.object({
  vacancyId: z.string(),
  applicantName: z.string().min(2),
  applicantEmail: z.string().email(),
  phone: z.string().min(6),
  nationalId: z.string().optional(),
  address: z.string().optional(),
  education: z.string().optional(),
  experience: z.string().optional(),
  supportingStatement: z
    .string()
    .min(20, "Please provide a supporting statement of at least 20 characters"),
  qualifications: z
    .array(
      z.object({
        institution: z.string(),
        qualification: z.string(),
        fieldOfStudy: z.string().optional(),
        yearCompleted: z.number().int().optional(),
        grade: z.string().optional(),
      }),
    )
    .optional(),
  experiences: z
    .array(
      z.object({
        employer: z.string(),
        role: z.string(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  documents: z
    .array(
      z.object({
        type: z.string().default("CV"),
        fileName: z.string(),
        mimeType: z.string(),
        fileBase64: z.string(),
      }),
    )
    .optional(),
});

router.post(
  "/applications",
  asyncHandler(async (req, res) => {
    const body = parse(applicationSchema, req.body);

    const vacancy = await prisma.jobVacancy.findUnique({
      where: { id: body.vacancyId },
    });
    if (!vacancy) throw notFound("Vacancy not found");
    if (vacancy.status !== "PUBLISHED")
      throw badRequest("This vacancy is not open for applications");

    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    const allowClosed = settings?.allowApplicationsToClosedVacancies ?? false;
    if (
      vacancy.closingDate &&
      vacancy.closingDate < new Date() &&
      !allowClosed
    ) {
      throw badRequest("The application deadline for this vacancy has passed");
    }

    const duplicate = await prisma.jobApplication.findFirst({
      where: {
        vacancyId: vacancy.id,
        applicantEmail: body.applicantEmail.toLowerCase(),
      },
    });
    if (duplicate)
      throw conflict(
        "An application for this vacancy has already been submitted with this email address",
      );

    // Store documents privately before creating the record.
    const storedDocs = (body.documents ?? []).map((d) => {
      const buffer = Buffer.from(d.fileBase64, "base64");
      const file = storeFile(buffer, d.fileName, d.mimeType, "applications");
      return {
        type: d.type,
        fileName: file.fileName,
        storageKey: file.storageKey,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      };
    });

    const reference = `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const application = await prisma.jobApplication.create({
      data: {
        reference,
        vacancyId: vacancy.id,
        applicantName: body.applicantName,
        applicantEmail: body.applicantEmail.toLowerCase(),
        phone: body.phone,
        nationalId: body.nationalId,
        address: body.address,
        education: body.education,
        experience: body.experience,
        supportingStatement: body.supportingStatement,
        documents: storedDocs.length ? { create: storedDocs } : undefined,
        qualifications: body.qualifications?.length
          ? { create: body.qualifications }
          : undefined,
        experiences: body.experiences?.length
          ? { create: body.experiences }
          : undefined,
        statusHistory: {
          create: { toStatus: "SUBMITTED", note: "Application submitted" },
        },
      },
      select: {
        id: true,
        reference: true,
        applicantName: true,
        createdAt: true,
      },
    });

    await audit(req, {
      action: "JOB_APPLICATION_SUBMITTED",
      entityType: "JobApplication",
      entityId: application.id,
      metadata: { vacancyId: vacancy.id },
    });
    ok(
      res,
      {
        ...application,
        message:
          "Your application has been received. Keep your reference number for follow-up.",
      },
      201,
    );
  }),
);

/** Applicants can check the status of their own application using reference + email. */
router.post(
  "/applications/status",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ reference: z.string(), email: z.string().email() }),
      req.body,
    );
    const application = await prisma.jobApplication.findFirst({
      where: {
        reference: body.reference.trim().toUpperCase(),
        applicantEmail: body.email.toLowerCase(),
      },
      select: {
        reference: true,
        applicantName: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        vacancy: { select: { title: true, department: true } },
        interviews: {
          select: {
            scheduledAt: true,
            location: true,
            mode: true,
            outcome: true,
          },
        },
      },
    });
    if (!application)
      throw notFound("No application found for that reference and email");
    ok(res, application);
  }),
);

export default router;
