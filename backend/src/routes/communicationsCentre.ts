import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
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
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";
import {
  dispatchMessage,
  dispatchMany,
  renderTemplate,
} from "../lib/communication.js";
import { resolveRecipients, type AudienceType } from "../lib/audience.js";

/**
 * Communication centre: templates, bulk and scheduled messaging, delivery
 * tracking and logs. Delivery status always reflects what the provider did.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("communication.view");
const SEND = requirePermission("communication.send");

const audienceSchema = z.object({
  audience: z.enum([
    "ALL",
    "ROLE",
    "CLASS",
    "STUDENTS",
    "PARENTS",
    "STUDENT",
    "USER",
  ]),
  role: z.string().optional(),
  classId: z.string().optional(),
  studentId: z.string().optional(),
  userId: z.string().optional(),
});

// ---------------------------------------------------------------- provider status
router.get(
  "/providers",
  VIEW,
  asyncHandler(async (_req, res) => {
    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    ok(res, {
      sms: {
        provider: env.SMS_PROVIDER,
        configured: env.SMS_PROVIDER !== "NONE" && Boolean(env.SMS_API_KEY),
        senderId: env.SMS_SENDER_ID ?? settings?.smsSenderId ?? null,
      },
      email: {
        configured: Boolean(env.SMTP_HOST && env.SMTP_PORT),
        host: env.SMTP_HOST ?? null,
        from: env.SMTP_FROM ?? settings?.emailFromAddress ?? null,
      },
      inApp: { configured: true },
    });
  }),
);

// ---------------------------------------------------------------- templates
router.get(
  "/templates",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.notificationTemplate.findMany({ orderBy: { name: "asc" } }),
    );
  }),
);

router.post(
  "/templates",
  SEND,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        key: z
          .string()
          .min(2)
          .regex(/^[A-Z0-9_]+$/, "Use uppercase letters and underscores"),
        name: z.string().min(3),
        channel: z.enum(["SMS", "EMAIL", "IN_APP"]).default("IN_APP"),
        subject: z.string().optional(),
        body: z.string().min(5),
        variables: z.array(z.string()).default([]),
      }),
      req.body,
    );
    const created = await prisma.notificationTemplate.create({
      data: { ...body, createdById: req.user!.id },
    });
    await audit(req, {
      action: "TEMPLATE_CREATED",
      entityType: "NotificationTemplate",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/templates/:id",
  SEND,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(3).optional(),
        channel: z.enum(["SMS", "EMAIL", "IN_APP"]).optional(),
        subject: z.string().nullable().optional(),
        body: z.string().min(5).optional(),
        variables: z.array(z.string()).optional(),
        isActive: z.boolean().optional(),
      }),
      req.body,
    );
    const updated = await prisma.notificationTemplate.update({
      where: { id: param(req, "id") },
      data: body,
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- send now
router.post(
  "/send",
  SEND,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(2),
        message: z.string().min(2),
        channels: z.array(z.enum(["SMS", "EMAIL", "IN_APP"])).min(1),
        ...audienceSchema.shape,
        templateKey: z.string().optional(),
      }),
      req.body,
    );

    // Reject ambiguous targeting before resolving, so a missing class or role
    // is reported as an error rather than silently sending to nobody.
    if (body.audience === "CLASS" && !body.classId) {
      throw badRequest("Select a class for a class-targeted message");
    }
    if (body.audience === "ROLE" && !body.role) {
      throw badRequest("Select a role for a role-targeted message");
    }

    const recipients = await resolveRecipients(
      body as Parameters<typeof resolveRecipients>[0],
    );
    if (!recipients.length)
      throw badRequest("No recipients match this audience");

    let title = body.title;
    let message = body.message;
    if (body.templateKey) {
      const tpl = await prisma.notificationTemplate.findUnique({
        where: { key: body.templateKey },
      });
      if (tpl) {
        title = tpl.subject ?? tpl.name;
        message = tpl.body;
      }
    }

    const messages = recipients
      .flatMap((r) =>
        body.channels.map((channel) => ({
          channel,
          recipient: channel === "EMAIL" ? r.email : (r.phone ?? r.email),
          userId: r.userId,
          subject: title,
          body: renderTemplate(message, { name: r.name }),
          relatedType: "BulkMessage",
        })),
      )
      .filter((m) => m.recipient);

    const results = await dispatchMany(messages);
    const delivered = results.filter((r) => r.delivered).length;

    await audit(req, {
      action: "BULK_MESSAGE_SENT",
      entityType: "CommunicationLog",
      metadata: {
        recipients: recipients.length,
        channels: body.channels,
        delivered,
      },
    });

    ok(res, {
      recipients: recipients.length,
      attempted: messages.length,
      delivered,
      failed: messages.length - delivered,
      results: results.filter((r) => !r.delivered).slice(0, 10),
    });
  }),
);

// ---------------------------------------------------------------- scheduled
router.get(
  "/scheduled",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const where = status ? { status: status as never } : {};
    const [data, total] = await Promise.all([
      prisma.scheduledNotification.findMany({
        where,
        skip,
        take,
        orderBy: { scheduledFor: "desc" },
        include: { createdBy: { select: { name: true } } },
      }),
      prisma.scheduledNotification.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/scheduled",
  SEND,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(2),
        body: z.string().min(2),
        channel: z.enum(["SMS", "EMAIL", "IN_APP"]).default("IN_APP"),
        scheduledFor: z.coerce.date(),
        ...audienceSchema.shape,
      }),
      req.body,
    );
    if (body.scheduledFor.getTime() < Date.now() - 60_000) {
      throw badRequest("Schedule this in the future");
    }
    const created = await prisma.scheduledNotification.create({
      data: {
        title: body.title,
        body: body.body,
        channel: body.channel,
        audience: body.audience,
        targetRole: (body.role as never) ?? null,
        targetClassId: body.classId,
        targetStudentId: body.studentId,
        targetUserId: body.userId,
        scheduledFor: body.scheduledFor,
        createdById: req.user!.id,
      },
    });
    await audit(req, {
      action: "NOTIFICATION_SCHEDULED",
      entityType: "ScheduledNotification",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.delete(
  "/scheduled/:id",
  SEND,
  asyncHandler(async (req, res) => {
    const record = await prisma.scheduledNotification.findUnique({
      where: { id: param(req, "id") },
    });
    if (!record) throw notFound("Scheduled notification not found");
    if (record.status !== "QUEUED")
      throw conflict("This notification has already been sent");
    await prisma.scheduledNotification.delete({ where: { id: record.id } });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- delivery log
router.get(
  "/logs",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const channel = queryString(req, "channel");
    const status = queryString(req, "status");
    const search = String(req.query.search ?? "").trim();
    const where = {
      ...(channel ? { channel: channel as never } : {}),
      ...(status ? { status: status as never } : {}),
      ...(search
        ? {
            OR: [
              { recipient: { contains: search, mode: "insensitive" as const } },
              { subject: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [data, total, byStatus] = await Promise.all([
      prisma.communicationLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
      }),
      prisma.communicationLog.count({ where }),
      prisma.communicationLog.groupBy({
        by: ["status"],
        _count: { _all: true },
        where: { createdAt: { gte: new Date(Date.now() - 30 * 86400000) } },
      }),
    ]);
    res.json({
      ...paginated(data, total, page, pageSize),
      meta: {
        ...paginated(data, total, page, pageSize).meta,
        byStatus: Object.fromEntries(
          byStatus.map((s) => [s.status, s._count._all]),
        ),
      },
    });
  }),
);

/** Re-attempts a failed delivery. */
router.post(
  "/logs/:id/retry",
  SEND,
  asyncHandler(async (req, res) => {
    const log = await prisma.communicationLog.findUnique({
      where: { id: param(req, "id") },
    });
    if (!log) throw notFound("Log entry not found");
    if (log.status !== "FAILED")
      throw conflict("Only failed messages can be retried");

    const result = await dispatchMessage({
      channel: log.channel,
      recipient: log.recipient,
      subject: log.subject ?? undefined,
      body: log.body ?? "",
      relatedType: log.relatedType ?? undefined,
      relatedId: log.relatedId ?? undefined,
    });
    ok(res, result);
  }),
);

// ---------------------------------------------------------------- statistics
router.get(
  "/stats",
  VIEW,
  asyncHandler(async (_req, res) => {
    const since = new Date(Date.now() - 30 * 86400000);
    const [logs, scheduled, templates, unread] = await Promise.all([
      prisma.communicationLog.groupBy({
        by: ["channel", "status"],
        _count: { _all: true },
        where: { createdAt: { gte: since } },
      }),
      prisma.scheduledNotification.count({ where: { status: "QUEUED" } }),
      prisma.notificationTemplate.count({ where: { isActive: true } }),
      prisma.notification.count({ where: { isRead: false } }),
    ]);

    const byChannel: Record<string, { sent: number; failed: number }> = {};
    for (const row of logs) {
      const entry = byChannel[row.channel] ?? { sent: 0, failed: 0 };
      if (row.status === "FAILED") entry.failed += row._count._all;
      else entry.sent += row._count._all;
      byChannel[row.channel] = entry;
    }

    ok(res, {
      byChannel: Object.entries(byChannel).map(([channel, v]) => ({
        channel,
        ...v,
      })),
      scheduledPending: scheduled,
      activeTemplates: templates,
      unreadInApp: unread,
    });
  }),
);

export default router;

// Re-exported for the automation scheduler.
export type { AudienceType };
