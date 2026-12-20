import { Router } from "express";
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
  round2,
} from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { allowRoles, authenticate, isAdmin } from "../middleware/auth.js";
import {
  allocatePaymentToInvoices,
  isCreditAdjustment,
  issueInvoice,
  recalculateAccount,
  reversePaymentAllocations,
  withTransaction,
} from "../lib/ledger.js";

/**
 * Advanced financial management.
 *
 * All arithmetic happens here, server-side, inside transactions. The client
 * only ever displays the figures the server computed.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("finance.view");
const MANAGE = requirePermission("finance.manage");
const PAYMENTS = requirePermission("payments.view");

// ---------------------------------------------------------------- invoices
router.get(
  "/invoices",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const status = queryString(req, "status");
    const termId = queryString(req, "termId");
    const classId = queryString(req, "classId");
    const where = {
      ...(status ? { status: status as never } : {}),
      ...(termId ? { termId } : {}),
      ...(classId ? { classId } : {}),
      ...(search
        ? {
            OR: [
              {
                invoiceNumber: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                student: {
                  firstName: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                student: {
                  lastName: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                student: {
                  admissionNumber: {
                    contains: search,
                    mode: "insensitive" as const,
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [data, total, totals] = await Promise.all([
      prisma.feeInvoice.findMany({
        where,
        skip,
        take,
        orderBy: { issuedAt: "desc" },
        include: {
          student: {
            select: {
              firstName: true,
              lastName: true,
              admissionNumber: true,
              class: { select: { name: true } },
            },
          },
          term: { select: { name: true } },
          items: true,
        },
      }),
      prisma.feeInvoice.count({ where }),
      prisma.feeInvoice.aggregate({
        where,
        _sum: { amount: true, amountPaid: true, balance: true },
      }),
    ]);
    res.json({
      ...paginated(data, total, page, pageSize),
      meta: {
        ...paginated(data, total, page, pageSize).meta,
        totals: {
          billed: round2(totals._sum.amount ?? 0),
          paid: round2(totals._sum.amountPaid ?? 0),
          outstanding: round2(totals._sum.balance ?? 0),
        },
      },
    });
  }),
);

router.post(
  "/invoices",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        amount: z.number().positive(),
        description: z.string().min(3),
        feeStructureId: z.string().optional(),
        academicYearId: z.string().optional(),
        termId: z.string().optional(),
        classId: z.string().optional(),
        dueDate: z.coerce.date().optional(),
        items: z
          .array(
            z.object({ name: z.string(), amount: z.number().nonnegative() }),
          )
          .optional(),
        allowDuplicate: z.boolean().optional(),
      }),
      req.body,
    );
    const invoice = await withTransaction((tx) =>
      issueInvoice(tx, { ...body, issuedById: req.user!.id }),
    );
    await audit(req, {
      action: "INVOICE_ISSUED",
      entityType: "FeeInvoice",
      entityId: invoice.id,
      metadata: { amount: invoice.amount, studentId: body.studentId },
    });
    ok(res, invoice, 201);
  }),
);

router.post(
  "/invoices/:id/cancel",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().min(5) }), req.body);
    const invoice = await prisma.feeInvoice.findUnique({
      where: { id: param(req, "id") },
    });
    if (!invoice) throw notFound("Invoice not found");
    if (invoice.amountPaid > 0) {
      throw conflict(
        "This invoice has payments allocated to it. Reverse the payments first.",
      );
    }
    const updated = await withTransaction(async (tx) => {
      const r = await tx.feeInvoice.update({
        where: { id: invoice.id },
        data: {
          status: "CANCELLED",
          description: `${invoice.description ?? ""} — cancelled: ${body.reason}`,
        },
      });
      await recalculateAccount(tx, invoice.studentId);
      return r;
    });
    await audit(req, {
      action: "INVOICE_CANCELLED",
      entityType: "FeeInvoice",
      entityId: invoice.id,
      metadata: { reason: body.reason },
    });
    ok(res, updated);
  }),
);

/** Bulk billing: issues invoices for every active student matching a structure. */
router.post(
  "/fee-structures/:id/bill",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        dueDate: z.coerce.date().optional(),
        classId: z.string().optional(),
      }),
      req.body,
    );
    const structure = await prisma.feeStructure.findUnique({
      where: { id: param(req, "id") },
      include: { items: true },
    });
    if (!structure) throw notFound("Fee structure not found");

    const classId = body.classId ?? structure.classId ?? undefined;
    const students = await prisma.student.findMany({
      where: { status: "ACTIVE", ...(classId ? { classId } : {}) },
      select: { id: true },
    });

    let issued = 0;
    let skipped = 0;
    for (const s of students) {
      try {
        await withTransaction((tx) =>
          issueInvoice(tx, {
            studentId: s.id,
            amount: structure.amount,
            description: structure.name,
            feeStructureId: structure.id,
            academicYearId: structure.academicYearId,
            termId: structure.termId ?? undefined,
            classId: classId,
            dueDate: body.dueDate,
            issuedById: req.user!.id,
            items: structure.items.length
              ? structure.items.map((i) => ({ name: i.name, amount: i.amount }))
              : undefined,
          }),
        );
        issued += 1;
      } catch {
        skipped += 1;
      }
    }
    await audit(req, {
      action: "FEES_BILLED",
      entityType: "FeeStructure",
      entityId: structure.id,
      metadata: { issued, skipped },
    });
    ok(res, { issued, skipped, students: students.length });
  }),
);

// ---------------------------------------------------------------- payments
router.get(
  "/payments",
  PAYMENTS,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const method = queryString(req, "method");
    const status = queryString(req, "status");
    const from = queryString(req, "from");
    const to = queryString(req, "to");
    const where = {
      ...(method ? { method: method as never } : {}),
      ...(status ? { status: status as never } : {}),
      ...(from || to
        ? {
            paidAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: "insensitive" as const } },
              {
                student: {
                  firstName: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                student: {
                  lastName: { contains: search, mode: "insensitive" as const },
                },
              },
              {
                student: {
                  admissionNumber: {
                    contains: search,
                    mode: "insensitive" as const,
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip,
        take,
        orderBy: { paidAt: "desc" },
        include: {
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          receipt: true,
          recordedBy: { select: { name: true } },
          allocations: {
            include: { invoice: { select: { invoiceNumber: true } } },
          },
        },
      }),
      prisma.payment.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/payments",
  MANAGE,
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

    const result = await withTransaction(async (tx) => {
      const existing = await tx.payment.findUnique({
        where: { reference: body.reference },
      });
      if (existing)
        throw conflict("A payment with this reference already exists");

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
      const year = new Date().getFullYear();
      const count = await tx.receipt.count({
        where: { receiptNumber: { startsWith: `RCP-${year}-` } },
      });
      const receipt = await tx.receipt.create({
        data: {
          paymentId: payment.id,
          receiptNumber: `RCP-${year}-${String(count + 1).padStart(5, "0")}`,
        },
      });
      const allocations = await allocatePaymentToInvoices(
        tx,
        payment.id,
        body.studentId,
        payment.amount,
      );
      const account2 = await recalculateAccount(tx, body.studentId);
      return { payment, receipt, allocations, account: account2 };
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
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().min(5) }), req.body);
    const payment = await prisma.payment.findUnique({
      where: { id: param(req, "id") },
    });
    if (!payment) throw notFound("Payment not found");
    if (payment.status === "REVERSED")
      throw conflict("This payment has already been reversed");

    await withTransaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "REVERSED", notes: `Reversed: ${body.reason}` },
      });
      await reversePaymentAllocations(tx, payment.id);
      await recalculateAccount(tx, payment.studentId);
    });
    await audit(req, {
      action: "PAYMENT_REVERSED",
      entityType: "Payment",
      entityId: payment.id,
      metadata: { reason: body.reason, amount: payment.amount },
    });
    ok(res, { success: true });
  }),
);

// ---------------------------------------------------------------- adjustments / scholarships
router.post(
  "/adjustments",
  MANAGE,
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
    const adjustment = await withTransaction(async (tx) => {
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
      await recalculateAccount(tx, body.studentId);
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

router.get(
  "/scholarships",
  VIEW,
  asyncHandler(async (_req, res) => {
    const data = await prisma.scholarship.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { awards: true } } },
    });
    ok(res, data);
  }),
);

router.post(
  "/scholarships",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(3),
        sponsor: z.string().optional(),
        type: z
          .enum(["SCHOLARSHIP", "BURSARY", "DISCOUNT", "WAIVER"])
          .default("SCHOLARSHIP"),
        amount: z.number().positive(),
        isPercentage: z.boolean().default(false),
        academicYearId: z.string().optional(),
        description: z.string().optional(),
      }),
      req.body,
    );
    if (body.isPercentage && body.amount > 100)
      throw badRequest("A percentage cannot exceed 100");
    const created = await prisma.scholarship.create({
      data: {
        ...body,
        type: body.type === "BURSARY" ? "SCHOLARSHIP" : body.type,
      },
    });
    await audit(req, {
      action: "SCHOLARSHIP_CREATED",
      entityType: "Scholarship",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/scholarships/:id/award",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ studentId: z.string(), notes: z.string().optional() }),
      req.body,
    );
    const scholarship = await prisma.scholarship.findUnique({
      where: { id: param(req, "id") },
    });
    if (!scholarship) throw notFound("Scholarship not found");

    const existing = await prisma.studentScholarship.findUnique({
      where: {
        scholarshipId_studentId: {
          scholarshipId: scholarship.id,
          studentId: body.studentId,
        },
      },
    });
    if (existing)
      throw conflict(
        "This scholarship has already been awarded to the student",
      );

    const account = await prisma.studentFeeAccount.findUnique({
      where: { studentId: body.studentId },
    });
    const base = account?.totalBilled ?? 0;
    const value = scholarship.isPercentage
      ? round2((base * scholarship.amount) / 100)
      : scholarship.amount;

    const award = await withTransaction(async (tx) => {
      const acc = await tx.studentFeeAccount.upsert({
        where: { studentId: body.studentId },
        update: {},
        create: { studentId: body.studentId },
      });
      const adjustment = await tx.paymentAdjustment.create({
        data: {
          studentId: body.studentId,
          feeAccountId: acc.id,
          type: "SCHOLARSHIP",
          amount: value,
          reason: `${scholarship.name}${scholarship.sponsor ? ` (${scholarship.sponsor})` : ""}`,
          approvedById: req.user!.id,
        },
      });
      const created = await tx.studentScholarship.create({
        data: {
          scholarshipId: scholarship.id,
          studentId: body.studentId,
          amount: value,
          awardedById: req.user!.id,
          notes: body.notes,
          adjustmentId: adjustment.id,
        },
      });
      await recalculateAccount(tx, body.studentId);
      return created;
    });
    await audit(req, {
      action: "SCHOLARSHIP_AWARDED",
      entityType: "StudentScholarship",
      entityId: award.id,
      metadata: { amount: value },
    });
    ok(res, award, 201);
  }),
);

// ---------------------------------------------------------------- payment plans
router.get(
  "/payment-plans",
  VIEW,
  asyncHandler(async (req, res) => {
    const studentId = queryString(req, "studentId");
    const data = await prisma.paymentPlan.findMany({
      where: studentId ? { studentId } : {},
      orderBy: { createdAt: "desc" },
      include: {
        student: {
          select: { firstName: true, lastName: true, admissionNumber: true },
        },
        schedule: { orderBy: { sequence: "asc" } },
      },
    });
    ok(res, data);
  }),
);

router.post(
  "/payment-plans",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        totalAmount: z.number().positive(),
        installments: z.number().int().min(2).max(12),
        startDate: z.coerce.date(),
        intervalDays: z.number().int().min(7).max(120).default(30),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const per = round2(body.totalAmount / body.installments);
    const schedule = Array.from({ length: body.installments }, (_, i) => ({
      sequence: i + 1,
      dueDate: new Date(
        body.startDate.getTime() + i * body.intervalDays * 86400000,
      ),
      amount:
        i === body.installments - 1
          ? round2(body.totalAmount - per * (body.installments - 1))
          : per,
    }));

    const plan = await prisma.paymentPlan.create({
      data: {
        studentId: body.studentId,
        totalAmount: body.totalAmount,
        installments: body.installments,
        notes: body.notes,
        createdById: req.user!.id,
        schedule: { create: schedule },
      },
      include: { schedule: true },
    });
    await audit(req, {
      action: "PAYMENT_PLAN_CREATED",
      entityType: "PaymentPlan",
      entityId: plan.id,
    });
    ok(res, plan, 201);
  }),
);

// ---------------------------------------------------------------- expenditure & budgets
router.get(
  "/expenditure",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const category = queryString(req, "category");
    const [data, total, sum] = await Promise.all([
      prisma.expenditure.findMany({
        where: category ? { category: category as never } : {},
        skip,
        take,
        orderBy: { spentAt: "desc" },
        include: { recordedBy: { select: { name: true } } },
      }),
      prisma.expenditure.count({
        where: category ? { category: category as never } : {},
      }),
      prisma.expenditure.aggregate({
        where: category ? { category: category as never } : {},
        _sum: { amount: true },
      }),
    ]);
    res.json({
      ...paginated(data, total, page, pageSize),
      meta: {
        ...paginated(data, total, page, pageSize).meta,
        totalAmount: round2(sum._sum.amount ?? 0),
      },
    });
  }),
);

router.post(
  "/expenditure",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        category: z.enum([
          "SALARIES",
          "UTILITIES",
          "MAINTENANCE",
          "SUPPLIES",
          "TRANSPORT",
          "CAPITAL",
          "EVENTS",
          "OTHER",
        ]),
        description: z.string().min(3),
        amount: z.number().positive(),
        payee: z.string().optional(),
        reference: z.string().optional(),
        spentAt: z.coerce.date().optional(),
        academicYearId: z.string().optional(),
        termId: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.expenditure.create({
      data: { ...body, recordedById: req.user!.id },
    });
    await audit(req, {
      action: "EXPENDITURE_RECORDED",
      entityType: "Expenditure",
      entityId: created.id,
      metadata: { amount: body.amount, category: body.category },
    });
    ok(res, created, 201);
  }),
);

router.get(
  "/budgets",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.budget.findMany({
        orderBy: { createdAt: "desc" },
        include: { lines: true, academicYear: { select: { name: true } } },
      }),
    );
  }),
);

router.post(
  "/budgets",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(3),
        academicYearId: z.string().optional(),
        termId: z.string().optional(),
        notes: z.string().optional(),
        lines: z
          .array(
            z.object({
              category: z.enum([
                "SALARIES",
                "UTILITIES",
                "MAINTENANCE",
                "SUPPLIES",
                "TRANSPORT",
                "CAPITAL",
                "EVENTS",
                "OTHER",
              ]),
              description: z.string().min(2),
              amount: z.number().nonnegative(),
            }),
          )
          .min(1),
      }),
      req.body,
    );
    const total = round2(body.lines.reduce((a, l) => a + l.amount, 0));
    const budget = await prisma.budget.create({
      data: {
        name: body.name,
        academicYearId: body.academicYearId,
        termId: body.termId,
        notes: body.notes,
        totalAmount: total,
        createdById: req.user!.id,
        lines: { create: body.lines },
      },
      include: { lines: true },
    });
    await audit(req, {
      action: "BUDGET_CREATED",
      entityType: "Budget",
      entityId: budget.id,
    });
    ok(res, budget, 201);
  }),
);

router.patch(
  "/budgets/:id/status",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ status: z.enum(["DRAFT", "APPROVED", "CLOSED"]) }),
      req.body,
    );
    const budget = await prisma.budget.update({
      where: { id: param(req, "id") },
      data: { status: body.status },
    });
    ok(res, budget);
  }),
);

// ---------------------------------------------------------------- statements & analytics
router.get(
  "/students/:studentId/statement",
  PAYMENTS,
  asyncHandler(async (req, res) => {
    const studentId = param(req, "studentId");
    const [student, account, invoices, payments, adjustments] =
      await Promise.all([
        prisma.student.findUnique({
          where: { id: studentId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { name: true } },
            guardians: { where: { isPrimary: true }, take: 1 },
          },
        }),
        prisma.studentFeeAccount.findUnique({ where: { studentId } }),
        prisma.feeInvoice.findMany({
          where: { studentId },
          orderBy: { issuedAt: "asc" },
        }),
        prisma.payment.findMany({
          where: { studentId, status: "CONFIRMED" },
          orderBy: { paidAt: "asc" },
          include: { receipt: true },
        }),
        prisma.paymentAdjustment.findMany({
          where: { studentId },
          orderBy: { createdAt: "asc" },
        }),
      ]);
    if (!student) throw notFound("Student not found");

    // Chronological ledger with a running balance. Invoice entries use the
    // live paid amount so allocations from payments are reflected.
    const entries = [
      ...invoices.map((i) => ({
        date: i.issuedAt,
        type: "INVOICE",
        description: `${i.invoiceNumber} — ${i.description ?? "Fees"}`,
        debit: i.amount,
        credit: i.amountPaid,
        invoiceBalance: round2(i.amount - i.amountPaid),
      })),
      ...payments.map((p) => ({
        date: p.paidAt,
        type: "PAYMENT",
        description: `${p.reference} (${p.method})`,
        debit: 0,
        credit: p.amount,
      })),
      ...adjustments.map((a) => ({
        date: a.createdAt,
        type: "ADJUSTMENT",
        description: `${a.type}: ${a.reason}`,
        debit: isCreditAdjustment(a.type) ? 0 : a.amount,
        credit: isCreditAdjustment(a.type) ? a.amount : 0,
      })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = 0;
    const ledger = entries.map((e) => {
      running = round2(running + e.debit - e.credit);
      return { ...e, balance: running };
    });

    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    ok(res, {
      student,
      account,
      ledger,
      school: settings,
      generatedAt: new Date(),
    });
  }),
);

router.get(
  "/analytics",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [accounts, payments, expenditures, invoices] = await Promise.all([
      prisma.studentFeeAccount.aggregate({
        _sum: { totalBilled: true, totalPaid: true, balance: true },
      }),
      prisma.payment.findMany({
        where: { status: "CONFIRMED" },
        select: { amount: true, paidAt: true, method: true },
      }),
      prisma.expenditure.findMany({
        select: { amount: true, spentAt: true, category: true },
      }),
      prisma.feeInvoice.groupBy({
        by: ["status"],
        _count: { _all: true },
        _sum: { balance: true },
      }),
    ]);

    const monthly = new Map<string, { collected: number; spent: number }>();
    for (const p of payments) {
      const key = p.paidAt.toISOString().slice(0, 7);
      const e = monthly.get(key) ?? { collected: 0, spent: 0 };
      e.collected = round2(e.collected + p.amount);
      monthly.set(key, e);
    }
    for (const x of expenditures) {
      const key = x.spentAt.toISOString().slice(0, 7);
      const e = monthly.get(key) ?? { collected: 0, spent: 0 };
      e.spent = round2(e.spent + x.amount);
      monthly.set(key, e);
    }

    const byMethod = new Map<string, number>();
    for (const p of payments) {
      byMethod.set(p.method, round2((byMethod.get(p.method) ?? 0) + p.amount));
    }
    const spentByCategory = new Map<string, number>();
    for (const x of expenditures) {
      spentByCategory.set(
        x.category,
        round2((spentByCategory.get(x.category) ?? 0) + x.amount),
      );
    }

    const totalCollected = round2(payments.reduce((a, p) => a + p.amount, 0));
    const totalSpent = round2(expenditures.reduce((a, x) => a + x.amount, 0));

    // Simple 3-month moving forecast based on the collection history.
    const series = [...monthly.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const recent = series.slice(-3).map(([, v]) => v.collected);
    const forecast = recent.length
      ? round2(recent.reduce((a, b) => a + b, 0) / recent.length)
      : 0;

    ok(res, {
      totalBilled: round2(accounts._sum.totalBilled ?? 0),
      totalCollected,
      totalOutstanding: round2(accounts._sum.balance ?? 0),
      totalExpenditure: totalSpent,
      netPosition: round2(totalCollected - totalSpent),
      collectionTrend: series.map(([month, v]) => ({ month, ...v })),
      byMethod: [...byMethod.entries()].map(([method, amount]) => ({
        method,
        amount,
      })),
      byExpenditureCategory: [...spentByCategory.entries()].map(
        ([category, amount]) => ({
          category,
          amount,
        }),
      ),
      invoicesByStatus: invoices.map((i) => ({
        status: i.status,
        count: i._count._all,
        outstanding: round2(i._sum.balance ?? 0),
      })),
      forecastNextMonth: forecast,
    });
  }),
);

router.get(
  "/arrears",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const classId = queryString(req, "classId");
    const where = {
      balance: { gt: 0 },
      ...(classId ? { student: { classId } } : {}),
    };
    const [data, total, sum] = await Promise.all([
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
              guardians: {
                where: { isPrimary: true },
                take: 1,
                select: { name: true, phone: true },
              },
            },
          },
        },
      }),
      prisma.studentFeeAccount.count({ where }),
      prisma.studentFeeAccount.aggregate({ where, _sum: { balance: true } }),
    ]);
    res.json({
      ...paginated(data, total, page, pageSize),
      meta: {
        ...paginated(data, total, page, pageSize).meta,
        totalArrears: round2(sum._sum.balance ?? 0),
      },
    });
  }),
);

/** Fee reminder dispatch to guardians of students in arrears. */
router.post(
  "/arrears/remind",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ studentIds: z.array(z.string()).min(1).max(500) }),
      req.body,
    );
    const { dispatchMessage } = await import("../lib/communication.js");
    let sent = 0;
    for (const studentId of body.studentIds) {
      const account = await prisma.studentFeeAccount.findUnique({
        where: { studentId },
        include: {
          student: {
            select: {
              firstName: true,
              lastName: true,
              guardians: { orderBy: { isPrimary: "desc" }, take: 1 },
            },
          },
        },
      });
      const guardian = account?.student.guardians[0];
      if (!account || !guardian || account.balance <= 0) continue;
      const result = await dispatchMessage({
        channel: "SMS",
        recipient: guardian.phone.replace(/\D/g, "").replace(/^0/, "254"),
        body: `Meridian Academy: fee balance for ${account.student.firstName} is KES ${account.balance.toLocaleString("en-KE")}. Please clear it at your earliest convenience.`,
        relatedType: "StudentFeeAccount",
        relatedId: account.id,
      });
      if (result.delivered) sent += 1;
    }
    ok(res, { attempted: body.studentIds.length, delivered: sent });
  }),
);

/** Fee structures (kept on this router so the finance UI has one endpoint set). */
router.get(
  "/fee-structures",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.feeStructure.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          academicYear: { select: { name: true } },
          term: { select: { name: true } },
          items: true,
          _count: { select: { invoices: true } },
        },
      }),
    );
  }),
);

router.post(
  "/fee-structures",
  MANAGE,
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

/** Student balances (existing endpoint preserved under the new router). */
router.get(
  "/student-fees",
  VIEW,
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
  VIEW,
  asyncHandler(async (req, res) => {
    const account = await prisma.studentFeeAccount.findUnique({
      where: { studentId: param(req, "studentId") },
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
        invoices: { orderBy: { issuedAt: "desc" } },
      },
    });
    if (!account) throw notFound("Fee account not found");
    ok(res, account);
  }),
);

router.get(
  "/my-statement",
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId)
      throw badRequest("Only students have a fee statement");
    const account = await prisma.studentFeeAccount.findUnique({
      where: { studentId: req.user!.studentId },
      include: {
        payments: {
          where: { status: "CONFIRMED" },
          orderBy: { paidAt: "desc" },
          include: { receipt: true },
        },
        adjustments: { orderBy: { createdAt: "desc" } },
        invoices: { orderBy: { issuedAt: "desc" } },
      },
    });
    ok(res, account);
  }),
);

/** Legacy summary retained for the existing finance dashboard widgets. */
router.get(
  "/summary",
  asyncHandler(async (req, res) => {
    if (!isAdmin(req) && !["PRINCIPAL"].includes(req.user!.role)) {
      // The student view has its own endpoint.
      if (req.user!.studentId) return ok(res, {});
    }
    const [accounts, payments, expenditures] = await Promise.all([
      prisma.studentFeeAccount.aggregate({
        _sum: { totalBilled: true, totalPaid: true, balance: true },
      }),
      prisma.payment.findMany({
        where: { status: "CONFIRMED" },
        select: { amount: true, paidAt: true },
      }),
      prisma.expenditure.aggregate({ _sum: { amount: true } }),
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
      totalExpenditure: round2(expenditures._sum.amount ?? 0),
      studentsWithBalance: outstanding,
      collectionTrend: [...monthly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, amount]) => ({ month, amount })),
    });
  }),
);

export default router;
