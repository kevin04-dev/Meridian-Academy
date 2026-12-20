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

/**
 * Procurement workflow: request → approval → quotations → order → goods received.
 * Receiving goods increases inventory and records the expenditure, so stock and
 * the financial ledger stay consistent.
 */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("procurement.view");
const MANAGE = requirePermission("procurement.manage");
const APPROVE = requirePermission("procurement.approve");

const lineSchema = z.object({
  itemId: z.string().optional(),
  description: z.string().min(2),
  quantity: z.number().int().positive(),
  estimatedUnitCost: z.number().nonnegative().default(0),
});

async function nextRef(kind: "PR" | "PO") {
  const year = new Date().getFullYear();
  const prefix = `${kind}-${year}-`;
  const count =
    kind === "PR"
      ? await prisma.purchaseRequest.count({
          where: { reference: { startsWith: prefix } },
        })
      : await prisma.purchaseOrder.count({
          where: { orderNumber: { startsWith: prefix } },
        });
  return `${prefix}${String(count + 1).padStart(4, "0")}`;
}

// ---------------------------------------------------------------- requests
router.get(
  "/requests",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const where = status ? { status: status as never } : {};
    const [data, total] = await Promise.all([
      prisma.purchaseRequest.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          requestedBy: { select: { name: true } },
          approvedBy: { select: { name: true } },
          lines: { include: { item: { select: { name: true } } } },
          _count: { select: { quotations: true, purchaseOrders: true } },
        },
      }),
      prisma.purchaseRequest.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/requests",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        title: z.string().min(3),
        justification: z.string().optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
        neededBy: z.coerce.date().optional(),
        lines: z.array(lineSchema).min(1),
        submit: z.boolean().default(true),
      }),
      req.body,
    );
    const { lines, submit, ...data } = body;
    const created = await prisma.purchaseRequest.create({
      data: {
        ...data,
        reference: await nextRef("PR"),
        requestedById: req.user!.id,
        status: submit ? "SUBMITTED" : "DRAFT",
        lines: { create: lines },
      },
      include: { lines: true },
    });
    await audit(req, {
      action: "PURCHASE_REQUEST_CREATED",
      entityType: "PurchaseRequest",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/requests/:id/decision",
  APPROVE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        decision: z.enum(["APPROVED", "REJECTED"]),
        reason: z.string().optional(),
      }),
      req.body,
    );
    const request = await prisma.purchaseRequest.findUnique({
      where: { id: param(req, "id") },
    });
    if (!request) throw notFound("Purchase request not found");
    if (request.status !== "SUBMITTED") {
      throw conflict("Only a submitted request can be approved or rejected");
    }

    const updated = await prisma.purchaseRequest.update({
      where: { id: request.id },
      data: {
        status: body.decision,
        approvedById: req.user!.id,
        approvedAt: new Date(),
        rejectionReason: body.decision === "REJECTED" ? body.reason : null,
      },
    });
    await audit(req, {
      action: `PURCHASE_REQUEST_${body.decision}`,
      entityType: "PurchaseRequest",
      entityId: updated.id,
      metadata: { reason: body.reason },
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- quotations
router.post(
  "/requests/:id/quotations",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        supplierId: z.string(),
        amount: z.number().positive(),
        validUntil: z.coerce.date().optional(),
        notes: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.supplierQuotation.create({
      data: { ...body, requestId: param(req, "id") },
      include: { supplier: { select: { name: true } } },
    });
    ok(res, created, 201);
  }),
);

router.post(
  "/quotations/:id/award",
  APPROVE,
  asyncHandler(async (req, res) => {
    const quotation = await prisma.supplierQuotation.findUnique({
      where: { id: param(req, "id") },
      include: { request: { include: { lines: true } } },
    });
    if (!quotation) throw notFound("Quotation not found");
    if (quotation.request.status !== "APPROVED") {
      throw badRequest(
        "The purchase request must be approved before awarding a quotation",
      );
    }

    const total = quotation.amount;
    const order = await prisma.$transaction(async (tx) => {
      await tx.supplierQuotation.updateMany({
        where: { requestId: quotation.requestId },
        data: { isSelected: false },
      });
      await tx.supplierQuotation.update({
        where: { id: quotation.id },
        data: { isSelected: true },
      });

      // Allocate each line's share of the awarded total proportionally.
      const estimated = quotation.request.lines.reduce(
        (a, l) => a + l.estimatedUnitCost * l.quantity,
        0,
      );
      const factor = estimated > 0 ? total / estimated : 1;

      return tx.purchaseOrder.create({
        data: {
          orderNumber: await nextRef("PO"),
          requestId: quotation.requestId,
          supplierId: quotation.supplierId,
          status: "ISSUED",
          totalAmount: round2(total),
          issuedById: req.user!.id,
          issuedAt: new Date(),
          lines: {
            create: quotation.request.lines.map((l) => {
              const lineTotal = l.estimatedUnitCost * l.quantity * factor;
              return {
                itemId: l.itemId,
                description: l.description,
                quantity: l.quantity,
                unitCost: l.quantity ? round2(lineTotal / l.quantity) : 0,
              };
            }),
          },
        },
        include: { lines: true },
      });
    });

    await audit(req, {
      action: "PURCHASE_ORDER_ISSUED",
      entityType: "PurchaseOrder",
      entityId: order.id,
      metadata: { total },
    });
    ok(res, order, 201);
  }),
);

// ---------------------------------------------------------------- orders
router.get(
  "/orders",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const where = status ? { status: status as never } : {};
    const [data, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          supplier: { select: { name: true, phone: true } },
          request: { select: { title: true, reference: true } },
          lines: true,
          receipts: { select: { id: true, receivedAt: true } },
        },
      }),
      prisma.purchaseOrder.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.get(
  "/orders/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: param(req, "id") },
      include: {
        supplier: true,
        request: { include: { lines: true } },
        lines: true,
        receipts: {
          include: { lines: true, receivedBy: { select: { name: true } } },
        },
      },
    });
    if (!order) throw notFound("Purchase order not found");
    ok(res, order);
  }),
);

// ---------------------------------------------------------------- goods received
router.post(
  "/orders/:id/receive",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        notes: z.string().optional(),
        lines: z
          .array(
            z.object({
              orderLineId: z.string(),
              quantity: z.number().int().positive(),
              condition: z.string().default("GOOD"),
            }),
          )
          .min(1),
        category: z
          .enum([
            "SALARIES",
            "UTILITIES",
            "MAINTENANCE",
            "SUPPLIES",
            "TRANSPORT",
            "CAPITAL",
            "EVENTS",
            "OTHER",
          ])
          .default("SUPPLIES"),
      }),
      req.body,
    );

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: param(req, "id") },
      include: { lines: true, supplier: true },
    });
    if (!order) throw notFound("Purchase order not found");
    if (order.status === "CANCELLED")
      throw conflict("This order has been cancelled");
    if (order.status === "RECEIVED")
      throw conflict("This order has already been fully received");

    const receivedValue = body.lines.reduce((sum, l) => {
      const line = order.lines.find((x) => x.id === l.orderLineId);
      if (!line) throw notFound(`Order line ${l.orderLineId} not found`);
      if (l.quantity > line.quantity - line.receivedQuantity) {
        throw badRequest(
          `Cannot receive more than ordered for "${line.description}"`,
        );
      }
      return sum + line.unitCost * l.quantity;
    }, 0);

    const receipt = await prisma.$transaction(async (tx) => {
      for (const l of body.lines) {
        const line = order.lines.find((x) => x.id === l.orderLineId)!;
        await tx.purchaseOrderLine.update({
          where: { id: line.id },
          data: { receivedQuantity: line.receivedQuantity + l.quantity },
        });

        // Increase stock when the line is linked to an inventory item.
        if (line.itemId) {
          await tx.inventoryItem.update({
            where: { id: line.itemId },
            data: {
              quantity: { increment: l.quantity },
              unitCost: line.unitCost,
              movements: {
                create: {
                  type: "RECEIPT",
                  quantity: l.quantity,
                  unitCost: line.unitCost,
                  reference: order.orderNumber,
                  reason: "Goods received",
                  movedById: req.user!.id,
                },
              },
            },
          });
        }
      }

      const created = await tx.goodsReceipt.create({
        data: {
          orderId: order.id,
          receivedById: req.user!.id,
          notes: body.notes,
          lines: { create: body.lines },
        },
        include: { lines: true },
      });

      // Update order status from the actual received quantities.
      const refreshed = await tx.purchaseOrderLine.findMany({
        where: { orderId: order.id },
      });
      const fullyReceived = refreshed.every(
        (l) => l.receivedQuantity >= l.quantity,
      );
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: fullyReceived ? "RECEIVED" : "PARTIALLY_RECEIVED" },
      });

      // Record the spend against the finance ledger.
      if (receivedValue > 0) {
        await tx.expenditure.create({
          data: {
            category: body.category,
            description: `Purchase ${order.orderNumber} — ${order.supplier.name}`,
            amount: round2(receivedValue),
            payee: order.supplier.name,
            reference: order.orderNumber,
            recordedById: req.user!.id,
          },
        });
      }

      return created;
    });

    await audit(req, {
      action: "GOODS_RECEIVED",
      entityType: "GoodsReceipt",
      entityId: receipt.id,
      metadata: { value: round2(receivedValue) },
    });
    ok(res, { receipt, value: round2(receivedValue) }, 201);
  }),
);

// ---------------------------------------------------------------- summary
router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [pending, approved, ordered, committed, spent] = await Promise.all([
      prisma.purchaseRequest.count({ where: { status: "SUBMITTED" } }),
      prisma.purchaseRequest.count({ where: { status: "APPROVED" } }),
      prisma.purchaseOrder.count({
        where: { status: { in: ["ISSUED", "PARTIALLY_RECEIVED"] } },
      }),
      prisma.purchaseOrder.aggregate({
        where: { status: { in: ["ISSUED", "PARTIALLY_RECEIVED"] } },
        _sum: { totalAmount: true },
      }),
      prisma.expenditure.aggregate({
        where: { reference: { startsWith: "PO-" } },
        _sum: { amount: true },
      }),
    ]);
    ok(res, {
      requestsPendingApproval: pending,
      requestsApproved: approved,
      openOrders: ordered,
      committedValue: round2(committed._sum.totalAmount ?? 0),
      spentOnOrders: round2(spent._sum.amount ?? 0),
    });
  }),
);

export default router;
