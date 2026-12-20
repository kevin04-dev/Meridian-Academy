import {
  Router } from "express";
import fs from "node:fs";
import crypto from "node:crypto";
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
import { resolveStoredPath } from "../lib/storage.js";
import { allowRoles, authenticate } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const RECRUITERS = allowRoles("ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL");

// ---------------------------------------------------------------- Vacancies
router.get(
  "/vacancies",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const data = await prisma.jobVacancy.findMany({
      where: req.query.status
        ? { status: queryString(req, 'status') as never }
        : {},
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { applications: true } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/vacancies",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        department: z.string().min(2),
        jobCategory: z.string().optional(),
        description: z.string().min(10),
        requirements: z.string().min(10),
        qualifications: z.string().optional(),
        experienceYears: z.number().int().min(0).optional(),
        positions: z.number().int().min(1).default(1),
        employmentType: z.string().default("Full-time"),
        location: z.string().optional(),
        salaryRange: z.string().optional(),
        opensAt: z.coerce.date().optional(),
        closingDate: z.coerce.date().optional(),
        requiredDocuments: z.array(z.string()).optional(),
        publish: z.boolean().default(false),
      }),
      req.body,
    );
    const reference = `VAC-${new Date().getFullYear()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const vacancy = await prisma.jobVacancy.create({
      data: {
        title: body.title,
        department: body.department,
        jobCategory: body.jobCategory,
        description: body.description,
        requirements: body.requirements,
        qualifications: body.qualifications,
        experienceYears: body.experienceYears,
        positions: body.positions,
        employmentType: body.employmentType,
        location: body.location,
        salaryRange: body.salaryRange,
        opensAt: body.opensAt,
        closingDate: body.closingDate,
        requiredDocuments: body.requiredDocuments,
        reference,
        status: body.publish ? "PUBLISHED" : "DRAFT",
        createdById: req.user!.id,
      },
    });
    await audit(req, {
      action: "VACANCY_CREATED",
      entityType: "JobVacancy",
      entityId: vacancy.id,
      metadata: { publish: body.publish },
    });
    ok(res, vacancy, 201);
  }),
);

router.patch(
  "/vacancies/:id",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3).optional(),
        description: z.string().min(10).optional(),
        requirements: z.string().min(10).optional(),
        closingDate: z.coerce.date().nullable().optional(),
        positions: z.number().int().min(1).optional(),
        status: z.enum(["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"]).optional(),
      }),
      req.body,
    );
    const vacancy = await prisma.jobVacancy.update({
      where: { id: param(req, 'id') },
      data: body,
    });
    await audit(req, {
      action: "VACANCY_UPDATED",
      entityType: "JobVacancy",
      entityId: vacancy.id,
      metadata: body,
    });
    ok(res, vacancy);
  }),
);

// ---------------------------------------------------------------- Applications
router.get(
  "/applications",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const where = {
      ...(req.query.vacancyId
        ? { vacancyId: queryString(req, 'vacancyId') }
        : {}),
      ...(req.query.status
        ? { status: queryString(req, 'status') as never }
        : {}),
      ...(search
        ? {
            OR: [
              {
                applicantName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                applicantEmail: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              { reference: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.jobApplication.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          vacancy: { select: { id: true, title: true, department: true } },
          _count: { select: { documents: true, reviews: true } },
        },
      }),
      prisma.jobApplication.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/applications/:id",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const application = await prisma.jobApplication.findUnique({
      where: { id: param(req, 'id') },
      include: {
        vacancy: true,
        documents: {
          select: {
            id: true,
            type: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            uploadedAt: true,
          },
        },
        qualifications: true,
        experiences: true,
        interviews: { include: { interviewer: { select: { name: true } } } },
        reviews: {
          include: { reviewer: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
        statusHistory: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!application) throw notFound("Application not found");
    await audit(req, {
      action: "APPLICATION_VIEWED",
      entityType: "JobApplication",
      entityId: application.id,
    });
    ok(res, application);
  }),
);

router.patch(
  "/applications/:id/status",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum([
          "SUBMITTED",
          "INITIAL_REVIEW",
          "SHORTLISTED",
          "INTERVIEW_SCHEDULED",
          "ASSESSMENT",
          "SELECTED",
          "UNSUCCESSFUL",
          "WITHDRAWN",
          "CLOSED",
        ]),
        note: z.string().optional(),
      }),
      req.body,
    );
    const current = await prisma.jobApplication.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!current) throw notFound("Application not found");

    const updated = await prisma.$transaction(async (tx) => {
      const app = await tx.jobApplication.update({
        where: { id: current.id },
        data: { status: body.status },
      });
      await tx.recruitmentStatusHistory.create({
        data: {
          applicationId: app.id,
          fromStatus: current.status,
          toStatus: body.status,
          changedById: req.user!.id,
          note: body.note,
        },
      });
      return app;
    });
    await audit(req, {
      action: "APPLICATION_STATUS_CHANGED",
      entityType: "JobApplication",
      entityId: updated.id,
      metadata: { from: current.status, to: body.status },
    });
    ok(res, updated);
  }),
);

router.post(
  "/applications/:id/notes",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ internalNotes: z.string() }), req.body);
    const updated = await prisma.jobApplication.update({
      where: { id: param(req, 'id') },
      data: { internalNotes: body.internalNotes },
    });
    await audit(req, {
      action: "APPLICATION_NOTES_UPDATED",
      entityType: "JobApplication",
      entityId: updated.id,
    });
    ok(res, { success: true });
  }),
);

router.post(
  "/applications/:id/reviews",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        score: z.number().min(0).max(100).optional(),
        recommendation: z.string().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const review = await prisma.recruitmentReview.create({
      data: { ...body, applicationId: param(req, 'id'), reviewerId: req.user!.id },
    });
    await audit(req, {
      action: "APPLICATION_REVIEWED",
      entityType: "JobApplication",
      entityId: param(req, 'id'),
    });
    ok(res, review, 201);
  }),
);

router.post(
  "/applications/:id/interviews",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        scheduledAt: z.coerce.date(),
        location: z.string().optional(),
        mode: z.string().default("IN_PERSON"),
        interviewerId: z.string().optional(),
      }),
      req.body,
    );
    const interview = await prisma.interviewSchedule.create({
      data: { ...body, applicationId: param(req, 'id') },
    });
    await prisma.jobApplication.update({
      where: { id: param(req, 'id') },
      data: { status: "INTERVIEW_SCHEDULED" },
    });
    await audit(req, {
      action: "INTERVIEW_SCHEDULED",
      entityType: "JobApplication",
      entityId: param(req, 'id'),
    });
    ok(res, interview, 201);
  }),
);

/** Streams an applicant document. Restricted to recruiters only. */
router.get(
  "/documents/:id",
  RECRUITERS,
  asyncHandler(async (req, res) => {
    const doc = await prisma.applicationDocument.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!doc) throw notFound("Document not found");
    const fullPath = resolveStoredPath(doc.storageKey);
    if (!fs.existsSync(fullPath))
      throw notFound("The stored document is missing");
    await audit(req, {
      action: "APPLICATION_DOCUMENT_VIEWED",
      entityType: "ApplicationDocument",
      entityId: doc.id,
    });
    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(doc.fileName)}"`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    fs.createReadStream(fullPath).pipe(res);
  }),
);

router.get(
  "/summary",
  RECRUITERS,
  asyncHandler(async (_req, res) => {
    const [vacancies, applications, byStatus, byVacancy] = await Promise.all([
      prisma.jobVacancy.count({ where: { status: "PUBLISHED" } }),
      prisma.jobApplication.count(),
      prisma.jobApplication.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.jobVacancy.findMany({
        where: { status: "PUBLISHED" },
        select: {
          id: true,
          title: true,
          _count: { select: { applications: true } },
        },
      }),
    ]);
    ok(res, {
      publishedVacancies: vacancies,
      totalApplications: applications,
      byStatus,
      byVacancy,
    });
  }),
);

export default router;
