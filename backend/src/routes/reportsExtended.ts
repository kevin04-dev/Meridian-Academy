import { Router } from "express";
import { prisma } from "../config/prisma.js";
import {
  asyncHandler,
  dateOnly,
  ok,
  param,
  queryString,
  round2,
  todayUtc,
} from "../lib/http.js";
import { notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { requirePermission } from "../lib/permissions.js";
import { authenticate } from "../middleware/auth.js";
import { setExportHeaders, toCsv, toXlsx } from "../lib/export.js";

/**
 * Extended reporting for the modules added in this upgrade. Mounted before the
 * generic /:type router so these paths resolve correctly.
 *
 * Every report supports ?format=csv|xlsx|json and is written to the audit log.
 */

const router = Router();
router.use(authenticate);
const VIEW = requirePermission("reports.view");

interface Report {
  title: string;
  rows: Record<string, unknown>[];
}

async function admissionsReport(from: Date, to: Date): Promise<Report> {
  const apps = await prisma.admissionApplication.findMany({
    where: { createdAt: { gte: from, lte: to } },
    orderBy: { createdAt: "desc" },
    include: { class: { select: { name: true } } },
  });
  return {
    title: "Admissions",
    rows: apps.map((a) => ({
      trackingNumber: a.trackingNumber,
      applicant: `${a.firstName} ${a.lastName}`,
      gender: a.gender ?? "",
      classApplied: a.class?.name ?? "",
      guardian: a.guardianName,
      guardianPhone: a.guardianPhone,
      status: a.status,
      submitted: a.createdAt.toISOString().slice(0, 10),
      decided: a.decisionAt?.toISOString().slice(0, 10) ?? "",
      admissionNumber: a.admissionNumber ?? "",
    })),
  };
}

async function mpesaReport(from: Date, to: Date): Promise<Report> {
  const txns = await prisma.mpesaTransaction.findMany({
    where: { createdAt: { gte: from, lte: to } },
    orderBy: { createdAt: "desc" },
    include: {
      student: {
        select: { firstName: true, lastName: true, admissionNumber: true },
      },
    },
  });
  return {
    title: "M-Pesa transactions",
    rows: txns.map((t) => ({
      initiated: t.createdAt.toISOString(),
      student: t.student ? `${t.student.firstName} ${t.student.lastName}` : "",
      admissionNumber: t.student?.admissionNumber ?? "",
      phone: t.phoneNumber,
      amount: t.amount,
      receipt: t.mpesaReceiptNumber ?? "",
      status: t.status,
      resultCode: t.resultCode ?? "",
      failureReason: t.failureReason ?? "",
    })),
  };
}

async function invoicesReport(): Promise<Report> {
  const invoices = await prisma.feeInvoice.findMany({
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
    },
  });
  return {
    title: "Fee invoices",
    rows: invoices.map((i) => ({
      invoiceNumber: i.invoiceNumber,
      admissionNumber: i.student.admissionNumber,
      student: `${i.student.firstName} ${i.student.lastName}`,
      class: i.student.class?.name ?? "",
      description: i.description ?? "",
      amount: i.amount,
      paid: i.amountPaid,
      balance: i.balance,
      status: i.status,
      issued: i.issuedAt.toISOString().slice(0, 10),
      due: i.dueDate?.toISOString().slice(0, 10) ?? "",
    })),
  };
}

async function arrearsReport(): Promise<Report> {
  const accounts = await prisma.studentFeeAccount.findMany({
    where: { balance: { gt: 0 } },
    orderBy: { balance: "desc" },
    include: {
      student: {
        select: {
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
  });
  return {
    title: "Fee arrears",
    rows: accounts.map((a) => ({
      admissionNumber: a.student.admissionNumber,
      student: `${a.student.firstName} ${a.student.lastName}`,
      class: a.student.class?.name ?? "",
      billed: a.totalBilled,
      paid: a.totalPaid,
      balance: a.balance,
      guardian: a.student.guardians[0]?.name ?? "",
      guardianPhone: a.student.guardians[0]?.phone ?? "",
    })),
  };
}

async function expenditureReport(from: Date, to: Date): Promise<Report> {
  const items = await prisma.expenditure.findMany({
    where: { spentAt: { gte: from, lte: to } },
    orderBy: { spentAt: "desc" },
    include: { recordedBy: { select: { name: true } } },
  });
  return {
    title: "Expenditure",
    rows: items.map((e) => ({
      date: e.spentAt.toISOString().slice(0, 10),
      category: e.category,
      description: e.description,
      amount: e.amount,
      payee: e.payee ?? "",
      reference: e.reference ?? "",
      recordedBy: e.recordedBy?.name ?? "",
    })),
  };
}

async function healthReport(from: Date, to: Date): Promise<Report> {
  const incidents = await prisma.healthIncident.findMany({
    where: { occurredAt: { gte: from, lte: to } },
    orderBy: { occurredAt: "desc" },
    include: {
      student: {
        select: {
          firstName: true,
          lastName: true,
          admissionNumber: true,
          class: { select: { name: true } },
        },
      },
    },
  });
  // Summary only: no clinical detail leaves the module through a report.
  return {
    title: "Health incidents",
    rows: incidents.map((h) => ({
      date: h.occurredAt.toISOString().slice(0, 10),
      admissionNumber: h.student.admissionNumber,
      student: `${h.student.firstName} ${h.student.lastName}`,
      class: h.student.class?.name ?? "",
      type: h.type,
      status: h.status,
      referral: h.referredTo ?? "",
    })),
  };
}

async function transportReport(): Promise<Report> {
  const allocations = await prisma.transportAllocation.findMany({
    where: { isActive: true },
    include: {
      student: {
        select: {
          firstName: true,
          lastName: true,
          admissionNumber: true,
          class: { select: { name: true } },
        },
      },
      route: {
        include: {
          vehicle: { select: { registration: true, capacity: true } },
        },
      },
    },
  });
  return {
    title: "Transport allocations",
    rows: allocations.map((a) => ({
      route: a.route.name,
      vehicle: a.route.vehicle?.registration ?? "",
      admissionNumber: a.student.admissionNumber,
      student: `${a.student.firstName} ${a.student.lastName}`,
      class: a.student.class?.name ?? "",
      fee: a.route.feeAmount,
    })),
  };
}

async function boardingReport(): Promise<Report> {
  const residents = await prisma.boardingAllocation.findMany({
    where: { isActive: true },
    include: {
      student: {
        select: {
          firstName: true,
          lastName: true,
          admissionNumber: true,
          class: { select: { name: true } },
        },
      },
      bed: { include: { room: { include: { dormitory: true } } } },
    },
  });
  return {
    title: "Boarding residents",
    rows: residents.map((r) => ({
      dormitory: r.bed.room.dormitory.name,
      room: r.bed.room.name,
      bed: r.bed.label,
      admissionNumber: r.student.admissionNumber,
      student: `${r.student.firstName} ${r.student.lastName}`,
      class: r.student.class?.name ?? "",
      since: r.allocatedAt.toISOString().slice(0, 10),
    })),
  };
}

async function inventoryReport(): Promise<Report> {
  const items = await prisma.inventoryItem.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    include: {
      category: { select: { name: true } },
      supplier: { select: { name: true } },
    },
  });
  return {
    title: "Inventory valuation",
    rows: items.map((i) => ({
      code: i.code,
      name: i.name,
      category: i.category?.name ?? "",
      unit: i.unit,
      quantity: i.quantity,
      reorderLevel: i.reorderLevel,
      unitCost: i.unitCost,
      value: round2(i.quantity * i.unitCost),
      supplier: i.supplier?.name ?? "",
      needsReorder: i.quantity <= i.reorderLevel ? "YES" : "NO",
    })),
  };
}

async function procurementReport(): Promise<Report> {
  const orders = await prisma.purchaseOrder.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      supplier: { select: { name: true } },
      request: { select: { title: true, reference: true } },
      lines: true,
    },
  });
  return {
    title: "Procurement",
    rows: orders.map((o) => ({
      orderNumber: o.orderNumber,
      request: o.request?.reference ?? "",
      supplier: o.supplier.name,
      total: o.totalAmount,
      status: o.status,
      issued: o.issuedAt?.toISOString().slice(0, 10) ?? "",
      ordered: o.lines.reduce((a, l) => a + l.quantity, 0),
      received: o.lines.reduce((a, l) => a + l.receivedQuantity, 0),
    })),
  };
}

async function payrollReport(period: string): Promise<Report> {
  const run = await prisma.payrollRun.findUnique({
    where: { period },
    include: {
      payslips: {
        include: {
          staff: {
            select: { firstName: true, lastName: true, staffNumber: true },
          },
        },
      },
    },
  });
  if (!run) throw notFound(`No payroll run for ${period}`);
  return {
    title: `Payroll ${period}`,
    rows: run.payslips.map((p) => ({
      staffNumber: p.staff.staffNumber,
      staff: `${p.staff.firstName} ${p.staff.lastName}`,
      basic: p.basicSalary,
      allowances: p.allowances,
      gross: p.grossPay,
      paye: p.paye,
      nssf: p.nssf,
      shif: p.shif,
      housingLevy: p.housingLevy,
      deductions: p.totalDeductions,
      net: p.netPay,
    })),
  };
}

async function visitorsReport(from: Date, to: Date): Promise<Report> {
  const visitors = await prisma.visitor.findMany({
    where: { createdAt: { gte: from, lte: to } },
    orderBy: { createdAt: "desc" },
  });
  return {
    title: "Visitors",
    rows: visitors.map((v) => ({
      date: v.createdAt.toISOString().slice(0, 10),
      name: v.name,
      phone: v.phone,
      purpose: v.purpose,
      visiting: v.personVisited,
      status: v.status,
      checkedIn: v.checkInAt?.toISOString() ?? "",
      checkedOut: v.checkOutAt?.toISOString() ?? "",
    })),
  };
}

async function complaintsReport(): Promise<Report> {
  const complaints = await prisma.complaint.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      assignedTo: { select: { name: true } },
      student: { select: { admissionNumber: true } },
    },
  });
  return {
    title: "Complaints",
    rows: complaints.map((c) => ({
      reference: c.reference,
      subject: c.subject,
      category: c.category,
      priority: c.priority,
      status: c.status,
      anonymous: c.isAnonymous ? "YES" : "NO",
      // Reporter identity is never exported for anonymous complaints.
      raisedBy: c.isAnonymous ? "" : (c.contactName ?? ""),
      owner: c.assignedTo?.name ?? "",
      student: c.student?.admissionNumber ?? "",
      opened: c.createdAt.toISOString().slice(0, 10),
      resolved: c.resolvedAt?.toISOString().slice(0, 10) ?? "",
    })),
  };
}

async function alumniReport(): Promise<Report> {
  const alumni = await prisma.alumniProfile.findMany({
    orderBy: [{ graduationYear: "desc" }, { lastName: "asc" }],
  });
  return {
    title: "Alumni",
    rows: alumni.map((a) => ({
      firstName: a.firstName,
      lastName: a.lastName,
      graduationYear: a.graduationYear,
      classOf: a.classOf ?? "",
      email: a.email ?? "",
      phone: a.phone ?? "",
      occupation: a.occupation ?? "",
      employer: a.employer ?? "",
    })),
  };
}

/** Catalogue for the reports page — which reports exist and are permitted. */
router.get(
  "/extended/catalogue",
  VIEW,
  asyncHandler(async (req, res) => {
    const { getPermissions } = await import("../lib/permissions.js");
    const perms = await getPermissions(req);
    const finance =
      req.user!.roles.includes("ADMINISTRATOR") ||
      req.user!.roles.includes("SUPER_ADMINISTRATOR") ||
      perms.has("finance.view");

    const all = [
      { key: "enrollment", group: "Academic", label: "Student enrollment" },
      { key: "attendance", group: "Academic", label: "Attendance" },
      {
        key: "academic-performance",
        group: "Academic",
        label: "Academic performance",
      },
      {
        key: "syllabus-coverage",
        group: "Academic",
        label: "Syllabus coverage",
      },
      { key: "fees", group: "Finance", label: "Fees and balances" },
      { key: "invoices", group: "Finance", label: "Fee invoices" },
      { key: "arrears", group: "Finance", label: "Fee arrears" },
      { key: "expenditure", group: "Finance", label: "Expenditure" },
      { key: "mpesa", group: "Finance", label: "M-Pesa transactions" },
      { key: "payroll", group: "Finance", label: "Payroll register" },
      { key: "discipline", group: "Welfare", label: "Discipline cases" },
      { key: "health", group: "Welfare", label: "Health incidents" },
      { key: "complaints", group: "Welfare", label: "Complaints" },
      { key: "staff-workload", group: "Staff", label: "Staff workload" },
      { key: "transport", group: "Operations", label: "Transport allocations" },
      { key: "boarding", group: "Operations", label: "Boarding residents" },
      { key: "inventory", group: "Operations", label: "Inventory valuation" },
      { key: "procurement", group: "Operations", label: "Procurement" },
      { key: "visitors", group: "Operations", label: "Visitors" },
      { key: "alumni", group: "Community", label: "Alumni" },
      { key: "admissions", group: "Community", label: "Admissions" },
      { key: "recruitment", group: "Community", label: "Recruitment" },
      {
        key: "library-inventory",
        group: "Library",
        label: "Library inventory",
      },
      {
        key: "library-borrowing",
        group: "Library",
        label: "Library borrowing",
      },
      { key: "audit-logs", group: "System", label: "Audit logs" },
    ];

    const financeKeys = new Set([
      "fees",
      "invoices",
      "arrears",
      "expenditure",
      "mpesa",
      "payroll",
    ]);
    ok(
      res,
      all.filter((r) => (financeKeys.has(r.key) ? finance : true)),
    );
  }),
);

router.get(
  "/extended/:type",
  VIEW,
  asyncHandler(async (req, res) => {
    const type = param(req, "type");
    const from = req.query.from
      ? dateOnly(queryString(req, "from")!)
      : new Date(Date.now() - 90 * 86400000);
    const to = req.query.to ? dateOnly(queryString(req, "to")!) : todayUtc();
    const format = (queryString(req, "format") ?? "json") as
      | "json"
      | "csv"
      | "xlsx";

    let report: Report;
    switch (type) {
      case "admissions":
        report = await admissionsReport(from, to);
        break;
      case "mpesa":
        if (
          !req.user!.roles.includes("ADMINISTRATOR") &&
          !req.user!.roles.includes("SUPER_ADMINISTRATOR")
        ) {
          const { getPermissions } = await import("../lib/permissions.js");
          const perms = await getPermissions(req);
          if (!perms.has("finance.view"))
            throw notFound("Report not available");
        }
        report = await mpesaReport(from, to);
        break;
      case "invoices":
        report = await invoicesReport();
        break;
      case "arrears":
        report = await arrearsReport();
        break;
      case "expenditure":
        report = await expenditureReport(from, to);
        break;
      case "health":
        report = await healthReport(from, to);
        break;
      case "transport":
        report = await transportReport();
        break;
      case "boarding":
        report = await boardingReport();
        break;
      case "inventory":
        report = await inventoryReport();
        break;
      case "procurement":
        report = await procurementReport();
        break;
      case "payroll": {
        const period = queryString(req, "period");
        if (!period)
          throw notFound("Provide ?period=YYYY-MM for the payroll report");
        report = await payrollReport(period);
        break;
      }
      case "visitors":
        report = await visitorsReport(from, to);
        break;
      case "complaints":
        report = await complaintsReport();
        break;
      case "alumni":
        report = await alumniReport();
        break;
      default:
        throw notFound("Unknown report type");
    }

    await audit(req, {
      action: "REPORT_GENERATED",
      entityType: "Report",
      entityId: `extended:${type}`,
      metadata: { rows: report.rows.length, format },
    });

    if (format === "csv") {
      setExportHeaders(res, type, "csv");
      return res.send(toCsv(report.rows));
    }
    if (format === "xlsx") {
      setExportHeaders(res, type, "xlsx");
      return res.send(toXlsx(report.rows, type));
    }

    ok(res, {
      title: report.title,
      type,
      generatedAt: new Date(),
      count: report.rows.length,
      rows: report.rows,
    });
  }),
);


export default router;
