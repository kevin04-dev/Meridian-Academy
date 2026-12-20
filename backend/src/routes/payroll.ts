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
import { authenticate } from "../middleware/auth.js";
import {
  calculatePayslip,
  loadPayrollRules,
  DEFAULT_PAYROLL_RULES,
} from "../lib/payroll.js";

/** Staff payroll: salary structures, monthly runs, approvals and payslips. */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("payroll.view");
const MANAGE = requirePermission("payroll.manage");
const APPROVE = requirePermission("payroll.approve");

// ---------------------------------------------------------------- salary structures
router.get(
  "/structures",
  VIEW,
  asyncHandler(async (_req, res) => {
    const structures = await prisma.staffSalaryStructure.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
      include: {
        staff: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            staffNumber: true,
            jobTitle: true,
          },
        },
      },
    });
    ok(
      res,
      structures.map((s) => ({
        ...s,
        monthlyGross: round2(
          s.basicSalary +
            s.houseAllowance +
            s.transportAllowance +
            s.otherAllowances,
        ),
      })),
    );
  }),
);

router.post(
  "/structures",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        staffId: z.string(),
        basicSalary: z.number().positive(),
        houseAllowance: z.number().nonnegative().default(0),
        transportAllowance: z.number().nonnegative().default(0),
        otherAllowances: z.number().nonnegative().default(0),
        nssfNumber: z.string().optional(),
        shifNumber: z.string().optional(),
        kraPin: z.string().optional(),
        bankName: z.string().optional(),
        bankAccount: z.string().optional(),
      }),
      req.body,
    );

    const created = await prisma.staffSalaryStructure.upsert({
      where: { staffId: body.staffId },
      update: { ...body, isActive: true },
      create: body,
    });
    await audit(req, {
      action: "SALARY_STRUCTURE_SET",
      entityType: "StaffSalaryStructure",
      entityId: created.id,
      metadata: { staffId: body.staffId },
    });
    ok(res, created, 201);
  }),
);

router.get(
  "/rules",
  VIEW,
  asyncHandler(async (_req, res) => {
    const rules = await loadPayrollRules();
    ok(res, { ...rules, defaults: DEFAULT_PAYROLL_RULES });
  }),
);

// ---------------------------------------------------------------- runs
router.get(
  "/runs",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const [data, total] = await Promise.all([
      prisma.payrollRun.findMany({
        skip,
        take,
        orderBy: { period: "desc" },
        include: {
          createdBy: { select: { name: true } },
          approvedBy: { select: { name: true } },
          _count: { select: { payslips: true } },
        },
      }),
      prisma.payrollRun.count(),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

/**
 * Creates a draft payroll run for a month. Only staff with an active salary
 * structure are included, so nobody is paid from stale or missing data.
 */
router.post(
  "/runs",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        period: z.string().regex(/^\d{4}-\d{2}$/, "Use the format YYYY-MM"),
      }),
      req.body,
    );

    const existing = await prisma.payrollRun.findUnique({
      where: { period: body.period },
    });
    if (existing)
      throw conflict(`A payroll run for ${body.period} already exists`);

    const structures = await prisma.staffSalaryStructure.findMany({
      where: { isActive: true, staff: { employmentStatus: "ACTIVE" } },
      include: {
        staff: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!structures.length) {
      throw badRequest("No staff have a salary structure yet. Add one first.");
    }

    const rules = await loadPayrollRules();
    const year = await prisma.academicYear.findFirst({
      where: { isCurrent: true },
    });

    const payslipData = structures.map((s) => {
      const allowances = round2(
        s.houseAllowance + s.transportAllowance + s.otherAllowances,
      );
      const calc = calculatePayslip(
        { basicSalary: s.basicSalary, allowances },
        rules,
      );
      return {
        staffId: s.staffId,
        basicSalary: s.basicSalary,
        allowances,
        grossPay: calc.grossPay,
        paye: calc.paye,
        nssf: calc.nssf,
        shif: calc.shif,
        housingLevy: calc.housingLevy,
        otherDeductions: calc.otherDeductions,
        totalDeductions: calc.totalDeductions,
        netPay: calc.netPay,
        breakdown: calc.breakdown as object,
      };
    });

    const totals = payslipData.reduce(
      (a, p) => ({
        gross: a.gross + p.grossPay,
        deductions: a.deductions + p.totalDeductions,
        net: a.net + p.netPay,
      }),
      { gross: 0, deductions: 0, net: 0 },
    );

    const run = await prisma.$transaction(async (tx) => {
      const created = await tx.payrollRun.create({
        data: {
          period: body.period,
          academicYearId: year?.id,
          status: "DRAFT",
          grossTotal: round2(totals.gross),
          deductionsTotal: round2(totals.deductions),
          netTotal: round2(totals.net),
          createdById: req.user!.id,
          payslips: { create: payslipData },
        },
        include: { payslips: true },
      });
      return created;
    });

    await audit(req, {
      action: "PAYROLL_RUN_CREATED",
      entityType: "PayrollRun",
      entityId: run.id,
      metadata: { period: body.period, staff: payslipData.length },
    });
    ok(res, run, 201);
  }),
);

router.get(
  "/runs/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const run = await prisma.payrollRun.findUnique({
      where: { id: param(req, "id") },
      include: {
        payslips: {
          include: {
            staff: {
              select: {
                firstName: true,
                lastName: true,
                staffNumber: true,
                jobTitle: true,
              },
            },
          },
          orderBy: { staff: { lastName: "asc" } },
        },
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
      },
    });
    if (!run) throw notFound("Payroll run not found");

    await audit(req, {
      action: "PAYROLL_RUN_VIEWED",
      entityType: "PayrollRun",
      entityId: run.id,
    });
    ok(res, run);
  }),
);

router.post(
  "/runs/:id/approve",
  APPROVE,
  asyncHandler(async (req, res) => {
    const run = await prisma.payrollRun.findUnique({
      where: { id: param(req, "id") },
    });
    if (!run) throw notFound("Payroll run not found");
    if (run.status !== "DRAFT" && run.status !== "PENDING_APPROVAL") {
      throw conflict(
        `This run is ${run.status.toLowerCase()} and cannot be approved`,
      );
    }

    const approved = await prisma.payrollRun.update({
      where: { id: run.id },
      data: {
        status: "APPROVED",
        approvedById: req.user!.id,
        approvedAt: new Date(),
      },
    });
    await audit(req, {
      action: "PAYROLL_RUN_APPROVED",
      entityType: "PayrollRun",
      entityId: run.id,
      metadata: { period: run.period, net: run.netTotal },
    });
    ok(res, approved);
  }),
);

/** Marks an approved run as paid and records the outflow as expenditure. */
router.post(
  "/runs/:id/pay",
  APPROVE,
  asyncHandler(async (req, res) => {
    const run = await prisma.payrollRun.findUnique({
      where: { id: param(req, "id") },
    });
    if (!run) throw notFound("Payroll run not found");
    if (run.status !== "APPROVED") {
      throw badRequest("Only an approved payroll run can be marked as paid");
    }

    const paid = await prisma.$transaction(async (tx) => {
      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: "PAID", paidAt: new Date() },
      });
      await tx.expenditure.create({
        data: {
          category: "SALARIES",
          description: `Payroll ${run.period}`,
          amount: run.netTotal,
          reference: `PAYROLL-${run.period}`,
          recordedById: req.user!.id,
        },
      });
      return updated;
    });

    await audit(req, {
      action: "PAYROLL_RUN_PAID",
      entityType: "PayrollRun",
      entityId: run.id,
      metadata: { net: run.netTotal },
    });
    ok(res, paid);
  }),
);

router.delete(
  "/runs/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const run = await prisma.payrollRun.findUnique({
      where: { id: param(req, "id") },
    });
    if (!run) throw notFound("Payroll run not found");
    if (run.status !== "DRAFT")
      throw conflict("Only a draft run can be deleted");
    await prisma.payrollRun.delete({ where: { id: run.id } });
    await audit(req, {
      action: "PAYROLL_RUN_DELETED",
      entityType: "PayrollRun",
      entityId: run.id,
    });
    ok(res, { success: true });
  }),
);

/** Payslip PDF data for staff viewing their own or payroll officers. */
router.get(
  "/payslips/:id",
  asyncHandler(async (req, res) => {
    const payslip = await prisma.payslip.findUnique({
      where: { id: param(req, "id") },
      include: {
        staff: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            staffNumber: true,
            jobTitle: true,
          },
        },
        payrollRun: { select: { period: true, status: true } },
      },
    });
    if (!payslip) throw notFound("Payslip not found");

    const isOwner = req.user!.staffId === payslip.staffId;
    if (
      !isOwner &&
      !req.user!.roles.includes("ADMINISTRATOR") &&
      !req.user!.roles.includes("SUPER_ADMINISTRATOR")
    ) {
      const { getPermissions } = await import("../lib/permissions.js");
      const perms = await getPermissions(req);
      if (!perms.has("payroll.view")) {
        throw badRequest("You do not have permission to view this payslip");
      }
    }

    await audit(req, {
      action: "PAYSLIP_VIEWED",
      entityType: "Payslip",
      entityId: payslip.id,
    });
    ok(res, payslip);
  }),
);

router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [runs, structures, latest] = await Promise.all([
      prisma.payrollRun.count(),
      prisma.staffSalaryStructure.count({ where: { isActive: true } }),
      prisma.payrollRun.findFirst({ orderBy: { period: "desc" } }),
    ]);
    ok(res, {
      payrollRuns: runs,
      staffWithStructures: structures,
      latestRun: latest
        ? {
            id: latest.id,
            period: latest.period,
            status: latest.status,
            gross: latest.grossTotal,
            net: latest.netTotal,
          }
        : null,
    });
  }),
);

export default router;
