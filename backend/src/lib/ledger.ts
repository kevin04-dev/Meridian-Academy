import type { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma.js";
import { round2 } from "../lib/http.js";
import { conflict } from "../lib/errors.js";

type Tx = Prisma.TransactionClient;

/** Categories that reduce what a student owes. */
const CREDIT_TYPES = new Set(["DISCOUNT", "WAIVER", "SCHOLARSHIP"]);

export function isCreditAdjustment(type: string): boolean {
  return CREDIT_TYPES.has(type);
}

/**
 * Recomputes cached account totals from source records.
 *
 * `totalBilled`  = issued invoice amounts − credit adjustments + penalty adjustments
 * `totalPaid`    = confirmed payments
 * `balance`      = totalBilled − totalPaid
 *
 * Running this inside the same transaction as the mutation keeps the cached
 * totals exactly consistent with the ledger, even after reversals.
 */
export async function recalculateAccount(tx: Tx, studentId: string) {
  const account = await tx.studentFeeAccount.upsert({
    where: { studentId },
    update: {},
    create: { studentId },
  });

  const [invoices, payments, adjustments] = await Promise.all([
    tx.feeInvoice.aggregate({
      where: {
        studentId,
        status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID"] },
      },
      _sum: { amount: true },
    }),
    tx.payment.aggregate({
      where: { studentId, status: "CONFIRMED" },
      _sum: { amount: true },
    }),
    tx.paymentAdjustment.findMany({
      where: { studentId },
      select: { type: true, amount: true },
    }),
  ]);

  const billed = round2(invoices._sum.amount ?? 0);
  const penalty = round2(
    adjustments
      .filter((a) => !isCreditAdjustment(a.type))
      .reduce((sum, a) => sum + a.amount, 0),
  );
  const credit = round2(
    adjustments
      .filter((a) => isCreditAdjustment(a.type))
      .reduce((sum, a) => sum + a.amount, 0),
  );
  const totalBilled = round2(billed + penalty - credit);
  const totalPaid = round2(payments._sum.amount ?? 0);

  return tx.studentFeeAccount.update({
    where: { id: account.id },
    data: {
      totalBilled,
      totalPaid,
      balance: round2(totalBilled - totalPaid),
    },
  });
}

/**
 * Applies a confirmed payment to open invoices oldest-first (FIFO), and
 * updates each invoice's paid amount and status. Any surplus stays unallocated
 * as a credit on the student account.
 */
export async function allocatePaymentToInvoices(
  tx: Tx,
  paymentId: string,
  studentId: string,
  amount: number,
) {
  let remaining = round2(amount);
  if (remaining <= 0) return [];

  const invoices = await tx.feeInvoice.findMany({
    where: {
      studentId,
      status: { in: ["ISSUED", "PARTIALLY_PAID"] },
    },
    orderBy: [{ dueDate: "asc" }, { issuedAt: "asc" }],
  });

  const allocations: { invoiceId: string; amount: number }[] = [];
  for (const invoice of invoices) {
    if (remaining <= 0) break;
    const outstanding = round2(invoice.amount - invoice.amountPaid);
    if (outstanding <= 0) continue;

    const applied = round2(Math.min(outstanding, remaining));
    remaining = round2(remaining - applied);
    const newPaid = round2(invoice.amountPaid + applied);

    await tx.feeInvoice.update({
      where: { id: invoice.id },
      data: {
        amountPaid: newPaid,
        balance: round2(invoice.amount - newPaid),
        status: newPaid >= invoice.amount ? "PAID" : "PARTIALLY_PAID",
      },
    });
    await tx.paymentAllocation.create({
      data: { paymentId, invoiceId: invoice.id, amount: applied },
    });
    allocations.push({ invoiceId: invoice.id, amount: applied });
  }
  return allocations;
}

/**
 * Reverses the allocations of a payment so the invoices become open again.
 * Must be called inside a transaction before recalculating the account.
 */
export async function reversePaymentAllocations(tx: Tx, paymentId: string) {
  const allocations = await tx.paymentAllocation.findMany({
    where: { paymentId },
    include: { invoice: true },
  });
  for (const a of allocations) {
    const newPaid = round2(Math.max(0, a.invoice.amountPaid - a.amount));
    await tx.feeInvoice.update({
      where: { id: a.invoiceId },
      data: {
        amountPaid: newPaid,
        balance: round2(a.invoice.amount - newPaid),
        status:
          newPaid <= 0
            ? "ISSUED"
            : newPaid >= a.invoice.amount
              ? "PAID"
              : "PARTIALLY_PAID",
      },
    });
  }
  await tx.paymentAllocation.deleteMany({ where: { paymentId } });
}

/** Generates the next sequential document number (INV-, RCP-, PO- …). */
export async function nextSequence(
  tx: Tx,
  kind: "INV" | "RCP" | "PO" | "PR" | "CMP" | "ADM",
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `${kind}-${year}-`;

  const counter = {
    INV: () =>
      tx.feeInvoice.count({ where: { invoiceNumber: { startsWith: prefix } } }),
    RCP: () =>
      tx.receipt.count({ where: { receiptNumber: { startsWith: prefix } } }),
    PO: () =>
      tx.purchaseOrder.count({
        where: { orderNumber: { startsWith: prefix } },
      }),
    PR: () =>
      tx.purchaseRequest.count({
        where: { reference: { startsWith: prefix } },
      }),
    CMP: () =>
      tx.complaint.count({ where: { reference: { startsWith: prefix } } }),
    ADM: () =>
      tx.admissionApplication.count({
        where: { trackingNumber: { startsWith: prefix } },
      }),
  }[kind];

  const n = (await counter()) + 1;
  return `${prefix}${String(n).padStart(5, "0")}`;
}

/**
 * Issues an invoice for a student, inside a transaction, and recalculates the
 * account. Reusing a fee structure is idempotent per (student, structure, term)
 * so double-billing cannot occur.
 */
export async function issueInvoice(
  tx: Tx,
  input: {
    studentId: string;
    amount: number;
    description: string;
    feeStructureId?: string;
    academicYearId?: string;
    termId?: string;
    classId?: string;
    dueDate?: Date;
    issuedById?: string;
    items?: { name: string; amount: number }[];
    allowDuplicate?: boolean;
  },
) {
  if (!input.allowDuplicate && input.feeStructureId) {
    const existing = await tx.feeInvoice.findFirst({
      where: {
        studentId: input.studentId,
        feeStructureId: input.feeStructureId,
        termId: input.termId ?? null,
        status: { not: "CANCELLED" },
      },
    });
    if (existing)
      throw conflict(
        "This fee structure has already been billed to the student",
      );
  }

  const account = await tx.studentFeeAccount.upsert({
    where: { studentId: input.studentId },
    update: {},
    create: { studentId: input.studentId },
  });

  const invoice = await tx.feeInvoice.create({
    data: {
      invoiceNumber: await nextSequence(tx, "INV"),
      studentId: input.studentId,
      feeAccountId: account.id,
      feeStructureId: input.feeStructureId,
      academicYearId: input.academicYearId,
      termId: input.termId,
      classId: input.classId,
      description: input.description,
      amount: round2(input.amount),
      balance: round2(input.amount),
      dueDate: input.dueDate,
      issuedById: input.issuedById,
      items: input.items?.length ? { create: input.items } : undefined,
    },
  });
  await recalculateAccount(tx, input.studentId);
  return invoice;
}

export async function withTransaction<T>(
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(fn, { timeout: 30_000 });
}
