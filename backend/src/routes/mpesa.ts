import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { env, mpesaConfigured } from "../config/env.js";
import {
  asyncHandler,
  getPagination,
  ok,
  paginated,
  param,
  parse,
  round2,
} from "../lib/http.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notify.js";
import { dispatchMessage } from "../lib/communication.js";
import { kenyanPhone } from "../lib/validation.js";
import { authenticate, allowRoles } from "../middleware/auth.js";
import {
  callbackSecretMatches,
  initiateStkPush,
  queryStkStatus,
} from "../lib/mpesa.js";
import {
  allocatePaymentToInvoices,
  recalculateAccount,
  withTransaction,
} from "../lib/ledger.js";

/**
 * M-Pesa (Daraja) payment integration.
 *
 * Flow:
 *  1. Parent (or finance staff) initiates an STK push for a student.
 *  2. We persist an INITIATED transaction with a unique account reference.
 *  3. Safaricom calls the public callback; we verify the shared secret when it
 *     is configured, then post the payment exactly once (idempotent on the
 *     M-Pesa receipt number and checkout request id).
 *  4. Balances, invoices and receipts are updated inside one transaction.
 *
 * No credential or token ever leaves the server.
 */

const router = Router();

/** Public callback — mounted before authentication. */
export const mpesaCallbackRouter = Router();

function studentReference(admissionNumber: string) {
  // Daraja account references are short; keep the admission number intact.
  return admissionNumber.slice(0, 12);
}

interface CallbackPayload {
  Body?: {
    stkCallback?: {
      MerchantRequestID?: string;
      CheckoutRequestID?: string;
      ResultCode?: number;
      ResultDesc?: string;
      CallbackMetadata?: { Item?: { Name: string; Value?: string | number }[] };
    };
  };
}

function metaValue(
  items: { Name: string; Value?: string | number }[] | undefined,
  name: string,
) {
  return items?.find((i) => i.Name === name)?.Value;
}

/**
 * Posts a successful M-Pesa payment exactly once.
 * Returns `{ duplicate: true }` when the receipt has already been recorded.
 */
async function postSuccessfulPayment(input: {
  mpesaReceipt: string;
  checkoutRequestId?: string;
  amount: number;
  phone: string;
  transactionDate?: Date;
  raw: unknown;
}) {
  return withTransaction(async (tx) => {
    const existingPayment = await tx.payment.findUnique({
      where: { reference: input.mpesaReceipt },
    });
    if (existingPayment) {
      return {
        duplicate: true as const,
        payment: existingPayment,
        studentId: existingPayment.studentId,
      };
    }

    // Resolve the student from the checkout request we created.
    const txn = input.checkoutRequestId
      ? await tx.mpesaTransaction.findUnique({
          where: { checkoutRequestId: input.checkoutRequestId },
        })
      : null;
    if (!txn?.studentId) {
      throw badRequest(
        "No matching M-Pesa transaction was found for this callback",
      );
    }
    if (txn.status === "SUCCESS") {
      return {
        duplicate: true as const,
        payment: null,
        studentId: txn.studentId,
      };
    }

    const student = await tx.student.findUnique({
      where: { id: txn.studentId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        userId: true,
        admissionNumber: true,
      },
    });
    if (!student) throw notFound("Student not found");

    const account = await tx.studentFeeAccount.upsert({
      where: { studentId: student.id },
      update: {},
      create: { studentId: student.id },
    });

    const payment = await tx.payment.create({
      data: {
        studentId: student.id,
        feeAccountId: account.id,
        amount: round2(input.amount),
        method: "MOBILE_MONEY",
        reference: input.mpesaReceipt,
        status: "CONFIRMED",
        paidAt: input.transactionDate ?? new Date(),
        notes: `M-Pesa ${input.phone}`,
      },
    });

    await tx.receipt.create({
      data: {
        paymentId: payment.id,
        receiptNumber: `RCP-${new Date().getFullYear()}-${String(
          (await tx.receipt.count()) + 1,
        ).padStart(5, "0")}`,
      },
    });

    await allocatePaymentToInvoices(tx, payment.id, student.id, payment.amount);
    await recalculateAccount(tx, student.id);

    await tx.mpesaTransaction.update({
      where: { id: txn.id },
      data: {
        status: "SUCCESS",
        resultCode: "0",
        resultDesc: "Success",
        mpesaReceiptNumber: input.mpesaReceipt,
        transactionDate: input.transactionDate ?? new Date(),
        paymentId: payment.id,
        rawCallback: input.raw as object,
        failureReason: null,
      },
    });

    await notify(
      {
        userId: student.userId,
        title: "Fee payment received",
        body: `We received KES ${payment.amount.toLocaleString("en-KE")} for ${student.firstName}. Receipt ${input.mpesaReceipt}.`,
        type: "FINANCE",
        link: "/app/finance/receipts",
      },
      tx,
    );

    return {
      duplicate: false as const,
      payment,
      studentId: student.id,
      phone: input.phone,
    };
  });
}

mpesaCallbackRouter.post(
  "/callback",
  asyncHandler(async (req, res) => {
    // Safaricom does not sign callbacks; a shared secret in the URL plus an
    // optional header check provides callback validation.
    const secret =
      (req.query.secret as string | undefined) ??
      req.header("x-mpesa-secret") ??
      undefined;
    if (!callbackSecretMatches(secret)) {
      return res
        .status(401)
        .json({ ResultCode: 1, ResultDesc: "Unauthorized" });
    }

    const payload = req.body as CallbackPayload;
    const cb = payload.Body?.stkCallback;
    if (!cb?.CheckoutRequestID) {
      return res.status(200).json({ ResultCode: 0, ResultDesc: "Ignored" });
    }

    const items = cb.CallbackMetadata?.Item;
    const receipt = metaValue(items, "MpesaReceiptNumber");
    const amount = metaValue(items, "Amount");
    const phone = metaValue(items, "PhoneNumber");
    const txDate = metaValue(items, "TransactionDate");

    // Always acknowledge quickly — Daraja retries on non-200 responses.
    res.status(200).json({ ResultCode: 0, ResultDesc: "Accepted" });

    try {
      if (cb.ResultCode === 0 && receipt) {
        await postSuccessfulPayment({
          mpesaReceipt: String(receipt),
          checkoutRequestId: cb.CheckoutRequestID,
          amount: Number(amount ?? 0),
          phone: String(phone ?? ""),
          raw: payload,
        });
      } else {
        await prisma.mpesaTransaction.updateMany({
          where: { checkoutRequestId: cb.CheckoutRequestID },
          data: {
            status: cb.ResultCode === 1032 ? "CANCELLED" : "FAILED",
            resultCode: String(cb.ResultCode ?? ""),
            resultDesc: cb.ResultDesc,
            failureReason: cb.ResultDesc,
            rawCallback: payload as object,
          },
        });
      }
    } catch (err) {
      console.error("[mpesa] callback processing failed", err);
    }
  }),
);

// ---------------------------------------------------------------- authenticated
router.use(authenticate);

router.get(
  "/config",
  asyncHandler(async (_req, res) => {
    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    ok(res, {
      enabled: (settings?.mpesaEnabled ?? false) && mpesaConfigured,
      configured: mpesaConfigured,
      environment: env.MPESA_ENV,
      shortcode:
        settings?.mpesaShortcode ?? (env.MPESA_SHORTCODE ? "••••" : null),
      minAmount: settings?.mpesaMinAmount ?? 1,
      maxAmount: settings?.mpesaMaxAmount ?? 250000,
    });
  }),
);

/**
 * Initiates an STK push. Parents may only pay for their own children; finance
 * staff may initiate on any student's behalf.
 */
router.post(
  "/stkpush",
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        studentId: z.string(),
        amount: z.number().positive(),
        phoneNumber: kenyanPhone,
      }),
      req.body,
    );

    if (!mpesaConfigured) {
      throw badRequest(
        "M-Pesa is not configured on the server. Add the Daraja sandbox credentials to the backend environment.",
      );
    }

    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "singleton" },
    });
    if (settings && !settings.mpesaEnabled) {
      throw badRequest(
        "M-Pesa payments are disabled by the school administrator",
      );
    }
    const min = settings?.mpesaMinAmount ?? 1;
    const max = settings?.mpesaMaxAmount ?? 250000;
    if (body.amount < min || body.amount > max) {
      throw badRequest(`Amount must be between ${min} and ${max}`);
    }

    const student = await prisma.student.findUnique({
      where: { id: body.studentId },
      select: {
        id: true,
        admissionNumber: true,
        firstName: true,
        lastName: true,
      },
    });
    if (!student) throw notFound("Student not found");

    // Parents can only pay for linked children.
    const isParent = req.user!.role === "PARENT";
    if (isParent) {
      const parent = await prisma.parent.findUnique({
        where: { userId: req.user!.id },
      });
      const link = parent
        ? await prisma.parentStudent.findUnique({
            where: {
              parentId_studentId: {
                parentId: parent.id,
                studentId: student.id,
              },
            },
          })
        : null;
      if (!link) throw forbidden("You can only pay fees for your own children");
    } else if (!["ADMINISTRATOR", "PRINCIPAL"].includes(req.user!.role)) {
      throw forbidden("You are not allowed to initiate M-Pesa payments");
    }

    // Duplicate protection: an identical pending request within 2 minutes.
    const pending = await prisma.mpesaTransaction.findFirst({
      where: {
        studentId: student.id,
        phoneNumber: body.phoneNumber,
        amount: body.amount,
        status: { in: ["INITIATED", "PENDING"] },
        createdAt: { gte: new Date(Date.now() - 2 * 60 * 1000) },
      },
    });
    if (pending) {
      throw conflict(
        "A payment request for this amount is already pending. Complete it on your phone or wait two minutes.",
      );
    }

    const reference = studentReference(student.admissionNumber);
    const callbackUrl =
      settings?.mpesaCallbackUrl ||
      env.MPESA_CALLBACK_URL ||
      `http://localhost:${env.PORT}/api/mpesa/callback`;
    const urlWithSecret = env.MPESA_CALLBACK_SECRET
      ? `${callbackUrl}${callbackUrl.includes("?") ? "&" : "?"}secret=${encodeURIComponent(env.MPESA_CALLBACK_SECRET)}`
      : callbackUrl;

    const txn = await prisma.mpesaTransaction.create({
      data: {
        studentId: student.id,
        initiatedById: req.user!.id,
        phoneNumber: body.phoneNumber,
        amount: round2(body.amount),
        accountReference: reference,
        description: `Fees for ${student.firstName} ${student.lastName}`,
        status: "INITIATED",
      },
    });

    try {
      const result = await initiateStkPush({
        phoneNumber: body.phoneNumber,
        amount: body.amount,
        accountReference: reference,
        description: `Meridian fees ${student.admissionNumber}`,
        callbackUrl: urlWithSecret,
      });
      const updated = await prisma.mpesaTransaction.update({
        where: { id: txn.id },
        data: {
          merchantRequestId: result.MerchantRequestID,
          checkoutRequestId: result.CheckoutRequestID,
          status: "PENDING",
        },
      });
      await audit(req, {
        action: "MPESA_STK_INITIATED",
        entityType: "MpesaTransaction",
        entityId: txn.id,
        metadata: { amount: body.amount, studentId: student.id },
      });
      ok(
        res,
        {
          id: updated.id,
          status: updated.status,
          checkoutRequestId: updated.checkoutRequestId,
          customerMessage: result.CustomerMessage,
          amount: updated.amount,
        },
        201,
      );
    } catch (err) {
      await prisma.mpesaTransaction.update({
        where: { id: txn.id },
        data: {
          status: "FAILED",
          failureReason: err instanceof Error ? err.message : "STK push failed",
        },
      });
      throw err;
    }
  }),
);

/** Poll one transaction (the UI uses this while the parent approves on phone). */
router.get(
  "/transactions/:id",
  asyncHandler(async (req, res) => {
    const txn = await prisma.mpesaTransaction.findUnique({
      where: { id: param(req, "id") },
      include: { payment: { include: { receipt: true } } },
    });
    if (!txn) throw notFound("Transaction not found");
    if (txn.initiatedById !== req.user!.id && req.user!.role === "PARENT") {
      throw forbidden();
    }
    ok(res, txn);
  }),
);

router.get(
  "/transactions",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = req.query.status as string | undefined;
    const where = status ? { status: status as never } : {};
    const [data, total] = await Promise.all([
      prisma.mpesaTransaction.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          student: {
            select: { firstName: true, lastName: true, admissionNumber: true },
          },
          payment: { select: { id: true, reference: true } },
        },
      }),
      prisma.mpesaTransaction.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

/**
 * Reconciliation — queries Daraja for a pending transaction and posts the
 * outcome. Safe to call repeatedly; posting is idempotent.
 */
router.post(
  "/transactions/:id/reconcile",
  allowRoles("ADMINISTRATOR", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const txn = await prisma.mpesaTransaction.findUnique({
      where: { id: param(req, "id") },
    });
    if (!txn) throw notFound("Transaction not found");
    if (!txn.checkoutRequestId)
      throw badRequest("This transaction has no checkout request id");
    if (txn.status === "SUCCESS")
      return ok(res, { status: "SUCCESS", alreadyPosted: true });

    const result = await queryStkStatus(txn.checkoutRequestId);
    if (result.ResultCode === "0" && result.MpesaReceiptNumber) {
      const posted = await postSuccessfulPayment({
        mpesaReceipt: result.MpesaReceiptNumber,
        checkoutRequestId: txn.checkoutRequestId,
        amount: txn.amount,
        phone: txn.phoneNumber,
        raw: result,
      });
      return ok(res, { status: "SUCCESS", duplicate: posted.duplicate });
    }

    await prisma.mpesaTransaction.update({
      where: { id: txn.id },
      data: {
        status: result.ResultCode === "1032" ? "CANCELLED" : "PENDING",
        resultCode: result.ResultCode,
        resultDesc: result.ResultDesc,
      },
    });
    ok(res, { status: "PENDING", daraja: result });
  }),
);

/** Manual post for a payment confirmed out-of-band (e.g. from the M-Pesa statement). */
router.post(
  "/transactions/:id/post",
  allowRoles("ADMINISTRATOR"),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ mpesaReceiptNumber: z.string().min(6) }),
      req.body,
    );
    const txn = await prisma.mpesaTransaction.findUnique({
      where: { id: param(req, "id") },
    });
    if (!txn) throw notFound("Transaction not found");
    const posted = await postSuccessfulPayment({
      mpesaReceipt: body.mpesaReceiptNumber.toUpperCase(),
      checkoutRequestId: txn.checkoutRequestId ?? undefined,
      amount: txn.amount,
      phone: txn.phoneNumber,
      raw: { manual: true, postedBy: req.user!.id },
    });
    await audit(req, {
      action: "MPESA_MANUALLY_POSTED",
      entityType: "MpesaTransaction",
      entityId: txn.id,
      metadata: { receipt: body.mpesaReceiptNumber },
    });
    ok(res, posted);
  }),
);

/** Marks a failed transaction for the record (e.g. wrong PIN, no funds). */
router.post(
  "/transactions/:id/fail",
  allowRoles("ADMINISTRATOR", "PRINCIPAL", "PARENT"),
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().min(3) }), req.body);
    const txn = await prisma.mpesaTransaction.findUnique({
      where: { id: param(req, "id") },
    });
    if (!txn) throw notFound("Transaction not found");
    if (txn.status === "SUCCESS")
      throw conflict("This transaction has already succeeded");
    const updated = await prisma.mpesaTransaction.update({
      where: { id: txn.id },
      data: { status: "FAILED", failureReason: body.reason },
    });
    ok(res, updated);
  }),
);

/** Data for the sandbox testing page — proves credentials without exposing them. */
router.get(
  "/health",
  allowRoles("ADMINISTRATOR"),
  asyncHandler(async (_req, res) => {
    ok(res, {
      configured: mpesaConfigured,
      environment: env.MPESA_ENV,
      baseUrl:
        env.MPESA_BASE_URL ??
        (env.MPESA_ENV === "production"
          ? "https://api.safaricom.co.ke"
          : "https://sandbox.safaricom.co.ke"),
      callbackConfigured: Boolean(env.MPESA_CALLBACK_URL),
      callbackSecretSet: Boolean(env.MPESA_CALLBACK_SECRET),
    });
  }),
);

export default router;
