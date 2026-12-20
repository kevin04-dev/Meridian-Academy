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
import { forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notify.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const MANAGERS = allowRoles(
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
);

// ---------------------------------------------------------------- Tasks
router.get(
  "/tasks",
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const mine = req.query.mine !== "false" && !isAdmin(req);
    const where = {
      ...(mine ? { assignedToId: req.user!.id } : {}),
      ...(req.query.status
        ? { status: queryString(req, 'status') as never }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.staffTask.findMany({
        where,
        skip,
        take,
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        include: {
          assignedBy: { select: { name: true } },
          assignedTo: { select: { id: true, name: true, role: true } },
          _count: { select: { comments: true } },
        },
      }),
      prisma.staffTask.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/tasks/:id",
  asyncHandler(async (req, res) => {
    const task = await prisma.staffTask.findUnique({
      where: { id: param(req, 'id') },
      include: {
        assignedBy: { select: { name: true } },
        assignedTo: { select: { id: true, name: true } },
        comments: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!task) throw notFound("Task not found");
    if (
      !isAdmin(req) &&
      task.assignedToId !== req.user!.id &&
      task.assignedById !== req.user!.id
    ) {
      throw forbidden("You do not have access to this task");
    }
    ok(res, task);
  }),
);

router.post(
  "/tasks",
  MANAGERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        description: z.string().optional(),
        instructions: z.string().optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
        dueAt: z.coerce.date().optional(),
        departmentId: z.string().optional(),
        assignedToId: z.string(),
      }),
      req.body,
    );
    const task = await prisma.staffTask.create({
      data: { ...body, assignedById: req.user!.id },
    });
    await notify({
      userId: body.assignedToId,
      title: "New task assigned",
      body: body.title,
      type: "TASK",
      link: "/tasks",
    });
    await audit(req, {
      action: "STAFF_TASK_CREATED",
      entityType: "StaffTask",
      entityId: task.id,
    });
    ok(res, task, 201);
  }),
);

router.patch(
  "/tasks/:id",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum([
            "ASSIGNED",
            "ACCEPTED",
            "IN_PROGRESS",
            "AWAITING_REVIEW",
            "CHANGES_REQUESTED",
            "COMPLETED",
            "CANCELLED",
          ])
          .optional(),
        completionNotes: z.string().optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
      }),
      req.body,
    );
    const task = await prisma.staffTask.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!task) throw notFound("Task not found");
    if (
      !isAdmin(req) &&
      task.assignedToId !== req.user!.id &&
      task.assignedById !== req.user!.id
    ) {
      throw forbidden("You do not have access to this task");
    }
    const updated = await prisma.staffTask.update({
      where: { id: task.id },
      data: {
        ...body,
        completedAt: body.status === "COMPLETED" ? new Date() : undefined,
      },
    });
    if (body.status && task.assignedById !== req.user!.id) {
      await notify({
        userId: task.assignedById,
        title: "Task status updated",
        body: `${task.title} is now ${body.status.replace("_", " ").toLowerCase()}`,
        type: "TASK",
      });
    }
    await audit(req, {
      action: "STAFF_TASK_UPDATED",
      entityType: "StaffTask",
      entityId: task.id,
      metadata: body,
    });
    ok(res, updated);
  }),
);

router.post(
  "/tasks/:id/comments",
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ body: z.string().min(1) }), req.body);
    const comment = await prisma.staffTaskComment.create({
      data: { taskId: param(req, 'id'), authorId: req.user!.id, body: body.body },
    });
    ok(res, comment, 201);
  }),
);

// ---------------------------------------------------------------- Requests
router.get(
  "/requests",
  asyncHandler(async (req, res) => {
    const mine = !isAdmin(req) && req.query.all !== "true";
    const data = await prisma.staffRequest.findMany({
      where: mine ? { raisedById: req.user!.id } : {},
      orderBy: { createdAt: "desc" },
      include: {
        raisedBy: { select: { name: true, role: true } },
        handledBy: { select: { name: true } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/requests",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        type: z.enum(["LEAVE", "MAINTENANCE", "SUPPLY", "INCIDENT", "OTHER"]),
        title: z.string().min(3),
        description: z.string().optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
      }),
      req.body,
    );
    const request = await prisma.staffRequest.create({
      data: { ...body, raisedById: req.user!.id },
    });
    await audit(req, {
      action: "STAFF_REQUEST_CREATED",
      entityType: "StaffRequest",
      entityId: request.id,
      metadata: { type: body.type },
    });
    ok(res, request, 201);
  }),
);

router.patch(
  "/requests/:id",
  MANAGERS,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum([
          "SUBMITTED",
          "IN_REVIEW",
          "APPROVED",
          "REJECTED",
          "COMPLETED",
          "CANCELLED",
        ]),
        response: z.string().optional(),
      }),
      req.body,
    );
    const request = await prisma.staffRequest.update({
      where: { id: param(req, 'id') },
      data: { ...body, handledById: req.user!.id },
    });
    await notify({
      userId: request.raisedById,
      title: "Request updated",
      body: `${request.title}: ${body.status.replace("_", " ").toLowerCase()}`,
      type: "TASK",
    });
    await audit(req, {
      action: "STAFF_REQUEST_UPDATED",
      entityType: "StaffRequest",
      entityId: request.id,
      metadata: body,
    });
    ok(res, request);
  }),
);

// ---------------------------------------------------------------- My profile
router.get(
  "/me",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        avatarUrl: true,
        lastLoginAt: true,
        staff: {
          select: {
            id: true,
            staffNumber: true,
            jobTitle: true,
            employmentStatus: true,
            employmentDate: true,
            departments: {
              select: {
                department: { select: { id: true, name: true } },
                isHod: true,
              },
            },
            classTeacherOf: { select: { id: true, name: true } },
            assignments: {
              select: {
                subject: { select: { name: true } },
                class: { select: { name: true } },
              },
            },
          },
        },
        student: {
          select: {
            id: true,
            admissionNumber: true,
            firstName: true,
            lastName: true,
            status: true,
            class: { select: { id: true, name: true } },
            guardians: true,
          },
        },
      },
    });
    ok(res, user);
  }),
);

router.patch(
  "/me",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        phone: z.string().nullable().optional(),
        avatarUrl: z.string().nullable().optional(),
      }),
      req.body,
    );
    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: body,
      select: { id: true, phone: true, avatarUrl: true },
    });
    ok(res, user);
  }),
);

export default router;
