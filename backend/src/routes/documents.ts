import { Router } from "express";
import fs from "node:fs";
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
import { forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate, isAdmin } from "../middleware/auth.js";
import { resolveStoredPath, storeFile, fileExists } from "../lib/storage.js";

/**
 * Central document management with versioning.
 *
 * Files live in private storage and are only streamed through this router after
 * a permission check. Confidential documents are limited to administrators.
 * Uploaded file types and sizes are validated by the storage layer.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("documents.view");
const MANAGE = requirePermission("documents.manage");

/** Vault summary: totals by category and anything expiring soon. */
router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const in30Days = new Date(Date.now() + 30 * 86400000);
    const [total, byCategory, expiring, confidential] = await Promise.all([
      prisma.document.count(),
      prisma.document.groupBy({ by: ["category"], _count: { _all: true } }),
      prisma.document.count({
        where: { expiresAt: { not: null, lte: in30Days } },
      }),
      prisma.document.count({ where: { isConfidential: true } }),
    ]);
    ok(res, {
      total,
      confidential,
      expiringSoon: expiring,
      byCategory: byCategory.map((c) => ({
        category: c.category,
        count: c._count._all,
      })),
    });
  }),
);

router.get(
  "/",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const category = queryString(req, "category");
    const studentId = queryString(req, "studentId");
    const search = String(req.query.search ?? "").trim();

    const where = {
      parentId: null, // versions are shown on the detail view
      ...(category ? { category: category as never } : {}),
      ...(studentId ? { studentId } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { fileName: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
      // Confidential records are administrator-only.
      ...(!isAdmin(req) ? { isConfidential: false } : {}),
    };

    const [data, total] = await Promise.all([
      prisma.document.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          staff: {
            select: { firstName: true, lastName: true, staffNumber: true },
          },
          uploadedBy: { select: { name: true } },
          _count: { select: { versions: true } },
        },
      }),
      prisma.document.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findUnique({
      where: { id: param(req, "id") },
      include: {
        student: {
          select: { firstName: true, lastName: true, admissionNumber: true },
        },
        staff: { select: { firstName: true, lastName: true } },
        uploadedBy: { select: { name: true } },
        versions: { orderBy: { version: "desc" } },
      },
    });
    if (!doc) throw notFound("Document not found");
    if (doc.isConfidential && !isAdmin(req))
      throw forbidden("This document is confidential");
    ok(res, doc);
  }),
);

router.post(
  "/",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(2),
        category: z.enum([
          "STUDENT",
          "STAFF",
          "ADMISSION",
          "ACADEMIC",
          "FINANCIAL",
          "LEGAL",
          "POLICY",
          "OTHER",
        ]),
        studentId: z.string().optional(),
        staffId: z.string().optional(),
        expiresAt: z.coerce.date().optional(),
        isConfidential: z.boolean().default(false),
        fileName: z.string(),
        mimeType: z.string(),
        fileBase64: z.string(),
      }),
      req.body,
    );

    const buffer = Buffer.from(body.fileBase64, "base64");
    // storeFile enforces the size limit, allowed MIME types and magic bytes.
    const file = storeFile(buffer, body.fileName, body.mimeType, "documents");

    const created = await prisma.document.create({
      data: {
        title: body.title,
        category: body.category,
        studentId: body.studentId,
        staffId: body.staffId,
        expiresAt: body.expiresAt,
        isConfidential: body.isConfidential,
        fileName: file.fileName,
        storageKey: file.storageKey,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        uploadedById: req.user!.id,
      },
    });
    await audit(req, {
      action: "DOCUMENT_UPLOADED",
      entityType: "Document",
      entityId: created.id,
      metadata: { category: body.category, confidential: body.isConfidential },
    });
    ok(res, created, 201);
  }),
);

/** Uploads a new version of an existing document, keeping the history. */
router.post(
  "/:id/versions",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        fileName: z.string(),
        mimeType: z.string(),
        fileBase64: z.string(),
      }),
      req.body,
    );

    const parent = await prisma.document.findUnique({
      where: { id: param(req, "id") },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    if (!parent) throw notFound("Document not found");

    const file = storeFile(
      Buffer.from(body.fileBase64, "base64"),
      body.fileName,
      body.mimeType,
      "documents",
    );
    const nextVersion = (parent.versions[0]?.version ?? parent.version) + 1;

    const created = await prisma.document.create({
      data: {
        title: parent.title,
        category: parent.category,
        studentId: parent.studentId,
        staffId: parent.staffId,
        expiresAt: parent.expiresAt,
        isConfidential: parent.isConfidential,
        fileName: file.fileName,
        storageKey: file.storageKey,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        uploadedById: req.user!.id,
        parentId: parent.id,
        version: nextVersion,
      },
    });
    await audit(req, {
      action: "DOCUMENT_VERSION_UPLOADED",
      entityType: "Document",
      entityId: created.id,
      metadata: { parentId: parent.id, version: nextVersion },
    });
    ok(res, created, 201);
  }),
);

router.get(
  "/:id/download",
  VIEW,
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findUnique({
      where: { id: param(req, "id") },
    });
    if (!doc) throw notFound("Document not found");
    if (doc.isConfidential && !isAdmin(req))
      throw forbidden("This document is confidential");
    if (!fileExists(doc.storageKey))
      throw notFound("The stored file is missing");

    await audit(req, {
      action: "DOCUMENT_DOWNLOADED",
      entityType: "Document",
      entityId: doc.id,
    });
    res.download(resolveStoredPath(doc.storageKey), doc.fileName);
  }),
);

router.get(
  "/:id/view",
  VIEW,
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findUnique({
      where: { id: param(req, "id") },
    });
    if (!doc) throw notFound("Document not found");
    if (doc.isConfidential && !isAdmin(req))
      throw forbidden("This document is confidential");
    const fullPath = resolveStoredPath(doc.storageKey);
    if (!fs.existsSync(fullPath)) throw notFound("The stored file is missing");

    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    fs.createReadStream(fullPath).pipe(res);
  }),
);

router.delete(
  "/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findUnique({
      where: { id: param(req, "id") },
    });
    if (!doc) throw notFound("Document not found");
    await prisma.document.delete({ where: { id: doc.id } });
    await audit(req, {
      action: "DOCUMENT_DELETED",
      entityType: "Document",
      entityId: doc.id,
    });
    ok(res, { success: true });
  }),
);

/** Documents expiring within 30 days — surfaced for renewal. */
router.get(
  "/reports/expiring",
  VIEW,
  asyncHandler(async (req, res) => {
    const soon = new Date(Date.now() + 30 * 86400000);
    const docs = await prisma.document.findMany({
      where: {
        expiresAt: { not: null, lte: soon },
        parentId: null,
        ...(!isAdmin(req) ? { isConfidential: false } : {}),
      },
      orderBy: { expiresAt: "asc" },
      include: {
        student: { select: { firstName: true, lastName: true } },
        staff: { select: { firstName: true, lastName: true } },
      },
    });
    ok(
      res,
      docs.map((d) => ({
          id: d.id,
          title: d.title,
          category: d.category,
          expiresAt: d.expiresAt,
          expired: d.expiresAt ? d.expiresAt < new Date() : false,
          owner: d.student
            ? `${d.student.firstName} ${d.student.lastName}`
            : d.staff
              ? `${d.staff.firstName} ${d.staff.lastName}`
              : null,
      })),
    );
  }),
);

router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [byCategory, expiring, total] = await Promise.all([
      prisma.document.groupBy({
        by: ["category"],
        _count: { _all: true },
        where: { parentId: null },
      }),
      prisma.document.count({
        where: {
          parentId: null,
          expiresAt: { not: null, lte: new Date(Date.now() + 30 * 86400000) },
        },
      }),
      prisma.document.count({ where: { parentId: null } }),
    ]);
    ok(res, {
      total,
      expiringSoon: expiring,
      byCategory: byCategory.map((c) => ({
        category: c.category,
        count: c._count._all,
      })),
    });
  }),
);

export default router;
