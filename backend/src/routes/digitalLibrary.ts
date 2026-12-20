import {
  Router } from "express";
import fs from "node:fs";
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
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notifyRoles } from "../lib/notify.js";
import { fileExists, resolveStoredPath, storeFile } from "../lib/storage.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const LIBRARY_STAFF = allowRoles("ADMINISTRATOR", "LIBRARIAN");

/**
 * Enforces digital access policy on the server. Returns the resource when the
 * requesting user is allowed to read it, otherwise throws.
 */
async function assertCanRead(
  req: Parameters<typeof isAdmin>[0],
  resourceId: string,
) {
  const resource = await prisma.digitalResource.findUnique({
    where: { id: resourceId },
    include: {
      book: { select: { title: true, authors: true } },
      subject: { select: { name: true } },
    },
  });
  if (!resource) throw notFound("Resource not found");

  const staff = isAdmin(req) || req.user!.role === "LIBRARIAN";
  if (staff) return resource;

  if (resource.status !== "PUBLISHED")
    throw forbidden("This resource is not published");
  if (resource.accessExpiresAt && resource.accessExpiresAt < new Date())
    throw forbidden("Access to this resource has expired");
  if (!resource.allowedRoles.includes(req.user!.role))
    throw forbidden("You do not have access to this resource");

  if (
    resource.accessPolicy === "CLASS_RESTRICTED" &&
    resource.allowedClassIds.length
  ) {
    const student = req.user!.studentId
      ? await prisma.student.findUnique({
          where: { id: req.user!.studentId },
          select: { classId: true },
        })
      : null;
    if (
      !student?.classId ||
      !resource.allowedClassIds.includes(student.classId)
    ) {
      throw forbidden("This resource is restricted to specific classes");
    }
  }
  return resource;
}

// ---------------------------------------------------------------- Browse
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const subjectId = req.query.subjectId
      ? queryString(req, 'subjectId')
      : undefined;
    const format = req.query.format ? queryString(req, 'format') : undefined;
    const staff = isAdmin(req) || req.user!.role === "LIBRARIAN";

    const where = {
      ...(staff
        ? req.query.status
          ? { status: queryString(req, 'status') as never }
          : {}
        : { status: "PUBLISHED" as const }),
      ...(subjectId ? { subjectId } : {}),
      ...(format ? { format: format as never } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              {
                description: { contains: search, mode: "insensitive" as const },
              },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.digitalResource.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          description: true,
          format: true,
          accessPolicy: true,
          status: true,
          coverImageUrl: true,
          downloadAllowed: true,
          fileSizeBytes: true,
          publishedAt: true,
          allowedRoles: true,
          allowedClassIds: true,
          accessExpiresAt: true,
          book: { select: { id: true, title: true, authors: true } },
          subject: { select: { id: true, name: true } },
          _count: { select: { readingProgress: true } },
        },
      }),
      prisma.digitalResource.count({ where }),
    ]);

    // Filter out resources the user cannot access (defence in depth).
    const visible = staff
      ? data
      : data.filter(
          (r) =>
            r.allowedRoles.includes(req.user!.role) &&
            (!r.accessExpiresAt || r.accessExpiresAt > new Date()),
        );

    res.json(
      paginated(visible, staff ? total : visible.length, page, pageSize),
    );
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const resource = await assertCanRead(req, param(req, 'id'));
    const progress = await prisma.readingProgress.findUnique({
      where: {
        userId_digitalResourceId: {
          userId: req.user!.id,
          digitalResourceId: resource.id,
        },
      },
    });
    ok(res, {
      ...resource,
      storageKey: undefined,
      externalUrl:
        resource.format === "LINK" ? resource.externalUrl : undefined,
      progress,
    });
  }),
);

// ---------------------------------------------------------------- Upload / manage
router.post(
  "/",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(1),
        description: z.string().optional(),
        bookId: z.string().optional(),
        subjectId: z.string().optional(),
        categoryId: z.string().optional(),
        format: z.enum(["PDF", "EPUB", "LINK", "AUDIO", "VIDEO", "DOCUMENT"]),
        externalUrl: z.string().url().optional(),
        coverImageUrl: z.string().optional(),
        accessPolicy: z
          .enum([
            "PUBLIC",
            "SCHOOL_ONLY",
            "CLASS_RESTRICTED",
            "SUBJECT_RESTRICTED",
            "LICENSED",
            "TIME_LIMITED",
          ])
          .default("SCHOOL_ONLY"),
        allowedRoles: z
          .array(
            z.enum([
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
              "STUDENT",
            ]),
          )
          .default(["STUDENT"]),
        allowedClassIds: z.array(z.string()).optional(),
        downloadAllowed: z.boolean().default(false),
        accessExpiresAt: z.coerce.date().optional(),
        publish: z.boolean().default(false),
        fileName: z.string().optional(),
        mimeType: z.string().optional(),
        fileBase64: z.string().optional(),
      }),
      req.body,
    );

    if (body.format === "LINK" && !body.externalUrl)
      throw badRequest("An external URL is required for link resources");
    if (body.format !== "LINK" && !body.fileBase64)
      throw badRequest("A file is required for this resource type");
    if (
      body.accessPolicy === "CLASS_RESTRICTED" &&
      !body.allowedClassIds?.length
    ) {
      throw badRequest(
        "Select at least one class for a class-restricted resource",
      );
    }

    let stored: {
      storageKey: string;
      mimeType: string;
      sizeBytes: number;
    } | null = null;
    if (body.fileBase64) {
      const buffer = Buffer.from(body.fileBase64, "base64");
      const file = storeFile(
        buffer,
        body.fileName ?? "resource",
        body.mimeType ?? "application/pdf",
        "digital-library",
      );
      stored = {
        storageKey: file.storageKey,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      };
    }

    const resource = await prisma.digitalResource.create({
      data: {
        title: body.title,
        description: body.description,
        bookId: body.bookId,
        subjectId: body.subjectId,
        categoryId: body.categoryId,
        format: body.format,
        externalUrl: body.externalUrl,
        coverImageUrl: body.coverImageUrl,
        storageKey: stored?.storageKey,
        mimeType: stored?.mimeType,
        fileSizeBytes: stored?.sizeBytes,
        accessPolicy: body.accessPolicy,
        allowedRoles: body.allowedRoles,
        allowedClassIds: body.allowedClassIds ?? [],
        downloadAllowed: body.downloadAllowed,
        accessExpiresAt: body.accessExpiresAt,
        status: body.publish ? "PUBLISHED" : "DRAFT",
        publishedAt: body.publish ? new Date() : null,
        uploadedById: req.user!.id,
      },
    });

    if (body.publish) {
      await notifyRoles(body.allowedRoles, {
        title: "New digital resource",
        body: `"${resource.title}" is now available in the online library.`,
        type: "LIBRARY",
        link: "/student/library",
      });
    }

    await audit(req, {
      action: "DIGITAL_RESOURCE_CREATED",
      entityType: "DigitalResource",
      entityId: resource.id,
      metadata: { format: body.format },
    });
    ok(res, { ...resource, storageKey: undefined }, 201);
  }),
);

router.patch(
  "/:id",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(1).optional(),
        description: z.string().nullable().optional(),
        subjectId: z.string().nullable().optional(),
        categoryId: z.string().nullable().optional(),
        accessPolicy: z
          .enum([
            "PUBLIC",
            "SCHOOL_ONLY",
            "CLASS_RESTRICTED",
            "SUBJECT_RESTRICTED",
            "LICENSED",
            "TIME_LIMITED",
          ])
          .optional(),
        allowedRoles: z
          .array(
            z.enum([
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
              "STUDENT",
            ]),
          )
          .optional(),
        allowedClassIds: z.array(z.string()).optional(),
        downloadAllowed: z.boolean().optional(),
        accessExpiresAt: z.coerce.date().nullable().optional(),
        status: z
          .enum(["DRAFT", "PUBLISHED", "UNPUBLISHED", "ARCHIVED"])
          .optional(),
      }),
      req.body,
    );
    const resource = await prisma.digitalResource.update({
      where: { id: param(req, 'id') },
      data: {
        ...body,
        publishedAt: body.status === "PUBLISHED" ? new Date() : undefined,
      },
    });
    await audit(req, {
      action: "DIGITAL_RESOURCE_UPDATED",
      entityType: "DigitalResource",
      entityId: resource.id,
      metadata: body,
    });
    ok(res, { ...resource, storageKey: undefined });
  }),
);

router.delete(
  "/:id",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const resource = await prisma.digitalResource.update({
      where: { id: param(req, 'id') },
      data: { status: "ARCHIVED" },
    });
    await audit(req, {
      action: "DIGITAL_RESOURCE_ARCHIVED",
      entityType: "DigitalResource",
      entityId: resource.id,
    });
    ok(res, { success: true });
  }),
);

/** Verifies the stored file is present and readable. */
router.get(
  "/:id/verify",
  LIBRARY_STAFF,
  asyncHandler(async (req, res) => {
    const resource = await prisma.digitalResource.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!resource) throw notFound("Resource not found");
    if (resource.format === "LINK") {
      return ok(res, {
        ok: !!resource.externalUrl,
        message: resource.externalUrl
          ? "External link is configured"
          : "No external URL set",
      });
    }
    const exists = !!resource.storageKey && fileExists(resource.storageKey);
    ok(res, {
      ok: exists,
      message: exists
        ? "File is present and readable"
        : "File is missing from storage",
    });
  }),
);

// ---------------------------------------------------------------- Secure reading
/** Streams the file inline for authorized readers. Never exposes the storage path. */
router.get(
  "/:id/file",
  asyncHandler(async (req, res) => {
    const resource = await assertCanRead(req, param(req, 'id'));
    if (resource.format === "LINK")
      throw badRequest("This resource is an external link");
    if (!resource.storageKey)
      throw notFound("No file is attached to this resource");

    const fullPath = resolveStoredPath(resource.storageKey);
    if (!fs.existsSync(fullPath)) throw notFound("The stored file is missing");

    const stat = fs.statSync(fullPath);
    const range = req.headers.range;

    res.setHeader(
      "Content-Type",
      resource.mimeType ?? "application/octet-stream",
    );
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(resource.title)}"`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      const start = match?.[1] ? Number(match[1]) : 0;
      const end = match?.[2] ? Number(match[2]) : stat.size - 1;
      if (start >= stat.size) {
        res.status(416).setHeader("Content-Range", `bytes */${stat.size}`);
        return res.end();
      }
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Content-Length", end - start + 1);
      return fs.createReadStream(fullPath, { start, end }).pipe(res);
    }

    res.setHeader("Content-Length", stat.size);
    res.setHeader("Accept-Ranges", "bytes");
    fs.createReadStream(fullPath).pipe(res);
  }),
);

/** Download endpoint — only when the licence permits it. */
router.get(
  "/:id/download",
  asyncHandler(async (req, res) => {
    const resource = await assertCanRead(req, param(req, 'id'));
    if (!resource.downloadAllowed)
      throw forbidden("Downloading is not permitted for this resource");
    if (!resource.storageKey)
      throw notFound("No file is attached to this resource");
    const fullPath = resolveStoredPath(resource.storageKey);
    if (!fs.existsSync(fullPath)) throw notFound("The stored file is missing");
    await audit(req, {
      action: "DIGITAL_RESOURCE_DOWNLOADED",
      entityType: "DigitalResource",
      entityId: resource.id,
    });
    res.download(
      fullPath,
      `${resource.title}${resource.storageKey.slice(resource.storageKey.lastIndexOf("."))}`,
    );
  }),
);

// ---------------------------------------------------------------- Reading progress
router.post(
  "/:id/progress",
  asyncHandler(async (req, res) => {
    const resource = await assertCanRead(req, param(req, 'id'));
    const body = parse(
      z.object({
        currentPage: z.number().int().min(1),
        totalPages: z.number().int().min(1).optional(),
      }),
      req.body,
    );
    const percent = body.totalPages
      ? Math.min(100, Math.round((body.currentPage / body.totalPages) * 100))
      : 0;

    const progress = await prisma.readingProgress.upsert({
      where: {
        userId_digitalResourceId: {
          userId: req.user!.id,
          digitalResourceId: resource.id,
        },
      },
      update: {
        currentPage: body.currentPage,
        totalPages: body.totalPages,
        percentComplete: percent,
        lastReadAt: new Date(),
      },
      create: {
        userId: req.user!.id,
        digitalResourceId: resource.id,
        studentId: req.user!.studentId,
        currentPage: body.currentPage,
        totalPages: body.totalPages,
        percentComplete: percent,
      },
    });
    ok(res, progress);
  }),
);

router.get(
  "/my/progress",
  asyncHandler(async (req, res) => {
    const data = await prisma.readingProgress.findMany({
      where: { userId: req.user!.id },
      orderBy: { lastReadAt: "desc" },
      include: {
        digitalResource: {
          select: {
            id: true,
            title: true,
            format: true,
            coverImageUrl: true,
            status: true,
          },
        },
      },
    });
    ok(res, data);
  }),
);

export default router;
