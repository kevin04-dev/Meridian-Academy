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
  round2,
  param,
  queryString,
} from "../lib/http.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

const FINANCE = allowRoles("ADMINISTRATOR", "PRINCIPAL", "BURSAR");
const FINANCE_WRITE = allowRoles("ADMINISTRATOR", "BURSAR");

// ---------------------------------------------------------------- Fee structures
router.get(
  "/fee-structures",
  FINANCE,
  asyncHandler(async (req, res) => {
    const data = await prisma.feeStructure.findMany({
      where: req.query.academicYearId
        ? { academicYearId: queryString(req, 'academicYearId') }
        : {},
      orderBy: { createdAt: "desc" },
      include: {
        academicYear: { select: { name: true } },
        term: { select: { name: true } },
        items: true,
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/fee-structures",
  FINANCE_WRITE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(3),
        academicYearId: z.string(),
        termId: z.string().optional(),
        classId: z.string().optional(),
        amount: z.number().nonnegative(),
        description: z.string().optional(),
        items: z
          .array(
            z.object({ name: z.string(), amount: z.number().nonnegative() }),
          )
          .optional(),
      }),
      req.body,
    );
    const structure = await prisma.feeStructure.create({
      data: { ...body, items: body.items ? { create: body.items } : undefined },
      include: { items: true },
    });
    await audit(req, {
      action: "FEE_STRUCTURE_CREATED",
      entityType: "FeeStructure",
      entityId: structure.id,
    });
    ok(res, structure, 201);
  }),
);

// ---------------------------------------------------------------- Student accounts
router.get(
  "/student-fees",
  FINANCE,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const where = search
      ? {
          student: {
            OR: [
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
              {
                admissionNumber: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          },
        }
      : {};
    const [data, total] = await Promise.all([
      prisma.studentFeeAccount.findMany({
        where,
        skip,
        take,
        orderBy: { balance: "desc" },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              class: { select: { name: true } },
            },
          },
        },
      }),
      prisma.studentFeeAccount.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/student-fees/:studentId",
  FINANCE,
  asyncHandler(async (req, res) => {
    const account = await prisma.studentFeeAccount.findUnique({
      where: { studentId: param(req, 'studentId') },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { name: true } },
          },
        },
        payments: {
          orderBy: { paidAt: "desc" },
          include: { receipt: true, recordedBy: { select: { name: true } } },
        },
        adjustments: {
          orderBy: { createdAt: "desc" },
          include: { approvedBy: { select: { name: true } } },
        },
      },
    });
    if (!account) throw notFound("Fee account not found");
    ok(res, account);
  }),
);

/** Bills a fee structure to every active student in the matching class. */
router.post(
  "/fee-structures/:id/bill",
  FINANCE_WRITE,
  asyncHandler(async (req, res) => {
    const structure = await prisma.feeStructure.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!structure) throw notFound("Fee structure not found");

    const students = await prisma.student.findMany({
      where: {
        status: "ACTIVE",
        ...(structure.classId ? { classId: structure.classId } : {}),
      },
      select: { id: true },
    });

    await prisma.$transaction(
      students.map((s) =>
        prisma.studentFeeAccount.upsert({
          where: { studentId: s.id },
          update: {
            totalBilled: { increment: structure.amount },
            balance: { increment: structure.amount },
          },
          create: {
            studentId: s.id,
            academicYearId: structure.academicYearId,
            totalBilled: structure.amount,
            balance: structure.amount,
          },
        }),
      ),
    );
    await audit(req, {
      action: "FEES_BILLED",
      entityType: "FeeStructure",
      entityId: structure.id,
      metadata: { students: students.length },
    });
    ok(res, { billed: students.length });
  }),
);

// ---------------------------------------------------------------- Payments
router.get(
  "/payments",
  FINANCE,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const [data, total] = await Promise.all([
      prisma.payment.findMany({
        skip,
        take,
        orderBy: { paidAt: "desc" },
        include: {
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          receipt: true,
          recordedBy: { select: { name: true } },
        },
      }),
      prisma.payment.count(),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/payments",
  FINANCE_WRITE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        amount: z.number().positive(),
        method: z
          .enum([
            "CASH",
            "BANK_TRANSFER",
            "MOBILE_MONEY",
            "CHEQUE",
            "CARD",
            "OTHER",
          ])
          .default("CASH"),
        reference: z.string().min(3),
        paidAt: z.coerce.date().optional(),
        termId: z.string().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );

    const existing = await prisma.payment.findUnique({
      where: { reference: body.reference },
    });
    if (existing)
      throw conflict("A payment with this reference already exists");

    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.studentFeeAccount.upsert({
        where: { studentId: body.studentId },
        update: {},
        create: { studentId: body.studentId },
      });
      const payment = await tx.payment.create({
        data: {
          studentId: body.studentId,
          feeAccountId: account.id,
          amount: round2(body.amount),
          method: body.method,
          reference: body.reference,
          paidAt: body.paidAt ?? new Date(),
          termId: body.termId,
          notes: body.notes,
          recordedById: req.user!.id,
        },
      });
      const receipt = await tx.receipt.create({
        data: {
          paymentId: payment.id,
          receiptNumber: `RCP-${Date.now().toString(36).toUpperCase()}`,
        },
      });
      const totalPaid = round2(account.totalPaid + body.amount);
      await tx.studentFeeAccount.update({
        where: { id: account.id },
        data: { totalPaid, balance: round2(account.totalBilled - totalPaid) },
      });
      return { payment, receipt };
    });

    await audit(req, {
      action: "PAYMENT_RECORDED",
      entityType: "Payment",
      entityId: result.payment.id,
      metadata: { amount: body.amount, reference: body.reference },
    });
    ok(res, result, 201);
  }),
);

router.post(
  "/payments/:id/reverse",
  FINANCE_WRITE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().min(5) }), req.body);
    const payment = await prisma.payment.findUnique({
      where: { id: param(req, 'id') },
    });
    if (!payment) throw notFound("Payment not found");
    if (payment.status === "REVERSED")
      throw conflict("This payment has already been reversed");

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "REVERSED", notes: body.reason },
      });
      if (payment.feeAccountId) {
        const account = await tx.studentFeeAccount.findUnique({
          where: { id: payment.feeAccountId },
        });
        if (account) {
          const totalPaid = round2(account.totalPaid - payment.amount);
          await tx.studentFeeAccount.update({
            where: { id: account.id },
            data: {
              totalPaid,
              balance: round2(account.totalBilled - totalPaid),
            },
          });
        }
      }
    });
    await audit(req, {
      action: "PAYMENT_REVERSED",
      entityType: "Payment",
      entityId: payment.id,
      metadata: { reason: body.reason },
    });
    ok(res, { success: true });
  }),
);

router.post(
  "/adjustments",
  FINANCE_WRITE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        type: z.enum([
          "DISCOUNT",
          "WAIVER",
          "SCHOLARSHIP",
          "PENALTY",
          "CORRECTION",
        ]),
        amount: z.number().positive(),
        reason: z.string().min(5),
      }),
      req.body,
    );
    const adjustment = await prisma.$transaction(async (tx) => {
      const account = await tx.studentFeeAccount.upsert({
        where: { studentId: body.studentId },
        update: {},
        create: { studentId: body.studentId },
      });
      const created = await tx.paymentAdjustment.create({
        data: {
          studentId: body.studentId,
          feeAccountId: account.id,
          type: body.type,
          amount: body.amount,
          reason: body.reason,
          approvedById: req.user!.id,
        },
      });
      const isCredit = ["DISCOUNT", "WAIVER", "SCHOLARSHIP"].includes(
        body.type,
      );
      const newBilled = round2(
        account.totalBilled + (isCredit ? -body.amount : body.amount),
      );
      await tx.studentFeeAccount.update({
        where: { id: account.id },
        data: {
          totalBilled: newBilled,
          balance: round2(newBilled - account.totalPaid),
        },
      });
      return created;
    });
    await audit(req, {
      action: "FEE_ADJUSTMENT_CREATED",
      entityType: "PaymentAdjustment",
      entityId: adjustment.id,
      metadata: body,
    });
    ok(res, adjustment, 201);
  }),
);

// ---------------------------------------------------------------- Student view
router.get(
  "/my-statement",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw forbidden("Only students have a fee statement");
    const account = await prisma.studentFeeAccount.findUnique({
      where: { studentId: req.user!.studentId },
      include: {
        payments: {
          where: { status: "CONFIRMED" },
          orderBy: { paidAt: "desc" },
          include: { receipt: true },
        },
        adjustments: { orderBy: { createdAt: "desc" } },
      },
    });
    ok(res, account);
  }),
);

// ---------------------------------------------------------------- Reports
router.get(
  "/summary",
  FINANCE,
  asyncHandler(async (_req, res) => {
    const [accounts, payments] = await Promise.all([
      prisma.studentFeeAccount.aggregate({
        _sum: { totalBilled: true, totalPaid: true, balance: true },
      }),
      prisma.payment.findMany({
        where: { status: "CONFIRMED" },
        select: { amount: true, paidAt: true },
      }),
    ]);
    const monthly = new Map<string, number>();
    for (const p of payments) {
      const key = p.paidAt.toISOString().slice(0, 7);
      monthly.set(key, round2((monthly.get(key) ?? 0) + p.amount));
    }
    const outstanding = await prisma.studentFeeAccount.count({
      where: { balance: { gt: 0 } },
    });
    ok(res, {
      totalBilled: round2(accounts._sum.totalBilled ?? 0),
      totalCollected: round2(accounts._sum.totalPaid ?? 0),
      totalOutstanding: round2(accounts._sum.balance ?? 0),
      studentsWithBalance: outstanding,
      collectionTrend: [...monthly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, amount]) => ({ month, amount })),
    });
  }),
);

export default router;
