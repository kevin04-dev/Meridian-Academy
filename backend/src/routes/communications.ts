import {
  Router } from "express";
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
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const PUBLISHERS = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "CLASS_TEACHER",
  "LIBRARIAN",
  "GAMES_TEACHER",
);

// ---------------------------------------------------------------- Announcements
router.get(
  "/announcements",
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const staff = isAdmin(req) || req.user!.role !== "STUDENT";
    const role = req.user!.role;

    const where =
      staff && req.query.all === "true"
        ? {}
        : {
            isPublished: true,
            OR: [
              { audience: "ALL" as const },
              { audience: "ROLES" as const, targetRoles: { has: role } },
              {
                audience: "STAFF" as const,
                ...(role === "STUDENT" ? { id: "__none__" } : {}),
              },
              {
                audience: "STUDENTS" as const,
                ...(role !== "STUDENT" ? { id: "__none__" } : {}),
              },
              {
                audience: "CLASS" as const,
                classId: { in: req.user!.classIds },
              },
              {
                audience: "DEPARTMENT" as const,
                departmentId: { in: req.user!.departmentIds },
              },
            ],
          };

    const [data, total] = await Promise.all([
      prisma.announcement.findMany({
        where,
        skip,
        take,
        orderBy: { publishedAt: "desc" },
        include: {
          author: { select: { name: true, role: true } },
          class: { select: { name: true } },
          department: { select: { name: true } },
        },
      }),
      prisma.announcement.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/announcements",
  PUBLISHERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        body: z.string().min(5),
        category: z.string().default("GENERAL"),
        audience: z
          .enum(["ALL", "ROLES", "CLASS", "DEPARTMENT", "STAFF", "STUDENTS"])
          .default("ALL"),
        targetRoles: z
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
        classId: z.string().optional(),
        departmentId: z.string().optional(),
        publish: z.boolean().default(true),
        expiresAt: z.coerce.date().optional(),
      }),
      req.body,
    );

    const announcement = await prisma.announcement.create({
      data: {
        title: body.title,
        body: body.body,
        category: body.category,
        audience: body.audience,
        targetRoles: body.targetRoles ?? [],
        classId: body.classId,
        departmentId: body.departmentId,
        expiresAt: body.expiresAt,
        isPublished: body.publish,
        publishedAt: body.publish ? new Date() : null,
        authorId: req.user!.id,
      },
    });

    if (body.publish) {
      // Fan out in-app notifications to the intended audience.
      const users = await prisma.user.findMany({
        where: {
          isActive: true,
          ...(body.audience === "ROLES" && body.targetRoles?.length
            ? { role: { in: body.targetRoles } }
            : {}),
          ...(body.audience === "STAFF" ? { role: { not: "STUDENT" } } : {}),
          ...(body.audience === "STUDENTS" ? { role: "STUDENT" } : {}),
          ...(body.audience === "CLASS" && body.classId
            ? { student: { classId: body.classId } }
            : {}),
        },
        select: { id: true },
      });
      if (users.length) {
        await prisma.notification.createMany({
          data: users.map((u) => ({
            userId: u.id,
            title: body.title,
            body: body.body.slice(0, 200),
            type: "INFO" as const,
            link: "/announcements",
          })),
        });
      }
    }

    await audit(req, {
      action: "ANNOUNCEMENT_PUBLISHED",
      entityType: "Announcement",
      entityId: announcement.id,
      metadata: { audience: body.audience },
    });
    ok(res, announcement, 201);
  }),
);

router.delete(
  "/announcements/:id",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    await prisma.announcement.delete({ where: { id: param(req, 'id') } });
    await audit(req, {
      action: "ANNOUNCEMENT_DELETED",
      entityType: "Announcement",
      entityId: param(req, 'id'),
    });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- Notifications
router.get(
  "/notifications",
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const where = {
      userId: req.user!.id,
      ...(req.query.unread === "true" ? { isRead: false } : {}),
    };
    const [data, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: { userId: req.user!.id, isRead: false },
      }),
    ]);
    res.json({
      ...paginated(data, total, page, pageSize),
      meta: { ...paginated(data, total, page, pageSize).meta, unread },
    });
  }),
);

router.post(
  "/notifications/:id/read",
  asyncHandler(async (req, res) => {
    const notification = await prisma.notification.findFirst({
      where: { id: param(req, 'id'), userId: req.user!.id },
    });
    if (!notification) throw notFound("Notification not found");
    ok(
      res,
      await prisma.notification.update({
        where: { id: notification.id },
        data: { isRead: true, readAt: new Date() },
      }),
    );
  }),
);

router.post(
  "/notifications/read-all",
  asyncHandler(async (req, res) => {
    const result = await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    ok(res, { updated: result.count });
  }),
);

// ---------------------------------------------------------------- Events
router.get(
  "/events",
  asyncHandler(async (req, res) => {
    const from = req.query.from
      ? new Date(queryString(req, 'from') ?? '')
      : new Date(Date.now() - 30 * 86400000);
    const data = await prisma.schoolEvent.findMany({
      where: { startsAt: { gte: from } },
      orderBy: { startsAt: "asc" },
      take: 200,
    });
    ok(res, data);
  }),
);

router.post(
  "/events",
  allowRoles("ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ACADEMIC_HOD"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        description: z.string().optional(),
        type: z
          .enum([
            "ACADEMIC",
            "EXAMINATION",
            "HOLIDAY",
            "SPORTS",
            "MEETING",
            "TRAINING",
            "OTHER",
          ])
          .default("OTHER"),
        startsAt: z.coerce.date(),
        endsAt: z.coerce.date().optional(),
        location: z.string().optional(),
        isPublic: z.boolean().default(true),
      }),
      req.body,
    );
    const event = await prisma.schoolEvent.create({
      data: { ...body, createdById: req.user!.id },
    });
    await audit(req, {
      action: "EVENT_CREATED",
      entityType: "SchoolEvent",
      entityId: event.id,
    });
    ok(res, event, 201);
  }),
);

router.delete(
  "/events/:id",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    await prisma.schoolEvent.delete({ where: { id: param(req, 'id') } });
    ok(res, { success: true });
  }),
);

export default router;
