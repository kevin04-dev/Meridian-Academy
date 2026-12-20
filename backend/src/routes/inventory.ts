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

/** Inventory, stock movements and asset tracking. */

const router = Router();
router.use(authenticate);

const VIEW = requirePermission("inventory.view");
const MANAGE = requirePermission("inventory.manage");

// ---------------------------------------------------------------- suppliers
router.get(
  "/suppliers",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.supplier.findMany({
        orderBy: { name: "asc" },
        include: { _count: { select: { items: true, purchaseOrders: true } } },
      }),
    );
  }),
);

router.post(
  "/suppliers",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(2),
        contactName: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().email().optional(),
        address: z.string().optional(),
        kraPin: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.supplier.create({ data: body });
    await audit(req, {
      action: "SUPPLIER_CREATED",
      entityType: "Supplier",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- categories
router.get(
  "/categories",
  VIEW,
  asyncHandler(async (_req, res) => {
    ok(
      res,
      await prisma.inventoryCategory.findMany({
        orderBy: { name: "asc" },
        include: { _count: { select: { items: true } } },
      }),
    );
  }),
);

router.post(
  "/categories",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ name: z.string().min(2), description: z.string().optional() }),
      req.body,
    );
    const created = await prisma.inventoryCategory.create({ data: body });
    ok(res, created, 201);
  }),
);

// ---------------------------------------------------------------- items
router.get(
  "/items",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const search = String(req.query.search ?? "").trim();
    const categoryId = queryString(req, "categoryId");
    const lowStock = req.query.lowStock === "true";

    const where = {
      isActive: true,
      ...(categoryId ? { categoryId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { code: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.inventoryItem.findMany({
        where,
        skip,
        take,
        orderBy: { name: "asc" },
        include: {
          category: { select: { name: true } },
          supplier: { select: { name: true } },
        },
      }),
      prisma.inventoryItem.count({ where }),
    ]);

    const data = rows
      .filter((i) => !lowStock || i.quantity <= i.reorderLevel)
      .map((i) => ({
        ...i,
        value: round2(i.quantity * i.unitCost),
        needsReorder: i.quantity <= i.reorderLevel,
      }));

    res.json(paginated(data, lowStock ? data.length : total, page, pageSize));
  }),
);

router.post(
  "/items",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        code: z.string().min(2),
        name: z.string().min(2),
        categoryId: z.string().optional(),
        unit: z.string().default("piece"),
        quantity: z.number().int().nonnegative().default(0),
        reorderLevel: z.number().int().nonnegative().default(0),
        unitCost: z.number().nonnegative().default(0),
        location: z.string().optional(),
        supplierId: z.string().optional(),
        isAsset: z.boolean().default(false),
        /** Records the opening stock as a movement. */
        openingStock: z.boolean().default(true),
      }),
      req.body,
    );

    const { openingStock, ...data } = body;
    const existing = await prisma.inventoryItem.findUnique({
      where: { code: body.code },
    });
    if (existing) throw conflict("An item with this code already exists");

    const created = await prisma.inventoryItem.create({
      data: {
        ...data,
        movements:
          openingStock && body.quantity > 0
            ? {
                create: {
                  type: "RECEIPT",
                  quantity: body.quantity,
                  unitCost: body.unitCost,
                  reason: "Opening stock",
                  movedById: req.user!.id,
                },
              }
            : undefined,
      },
    });
    await audit(req, {
      action: "INVENTORY_ITEM_CREATED",
      entityType: "InventoryItem",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

/** A single item with its recent movements — used after stock changes. */
router.get(
  "/items/:id",
  VIEW,
  asyncHandler(async (req, res) => {
    const item = await prisma.inventoryItem.findUnique({
      where: { id: param(req, "id") },
      include: {
        category: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true } },
        movements: {
          orderBy: { createdAt: "desc" },
          take: 25,
          include: { movedBy: { select: { name: true } } },
        },
      },
    });
    if (!item) throw notFound("Inventory item not found");
    ok(res, item);
  }),
);

// ---------------------------------------------------------------- stock movement
router.get(
  "/items/:id/movements",
  VIEW,
  asyncHandler(async (req, res) => {
    const item = await prisma.inventoryItem.findUnique({
      where: { id: param(req, "id") },
      include: {
        movements: {
          orderBy: { createdAt: "desc" },
          include: { movedBy: { select: { name: true } } },
        },
      },
    });
    if (!item) throw notFound("Item not found");
    ok(res, item);
  }),
);

/**
 * Issues, returns, adjusts or writes off stock. Quantity is validated against
 * the current balance inside a transaction so stock cannot go negative.
 */
router.post(
  "/items/:id/movements",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        type: z.enum([
          "RECEIPT",
          "ISSUE",
          "RETURN",
          "ADJUSTMENT",
          "DAMAGE",
          "DISPOSAL",
        ]),
        quantity: z.number().int().positive(),
        unitCost: z.number().nonnegative().optional(),
        reason: z.string().optional(),
        issuedTo: z.string().optional(),
        reference: z.string().optional(),
      }),
      req.body,
    );

    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({
        where: { id: param(req, "id") },
      });
      if (!item) throw notFound("Item not found");

      const decreases = ["ISSUE", "DAMAGE", "DISPOSAL"].includes(body.type);
      const delta =
        body.type === "RETURN"
          ? body.quantity
          : decreases
            ? -body.quantity
            : body.quantity;
      const next = item.quantity + delta;
      if (next < 0) {
        throw conflict(
          `Insufficient stock: ${item.quantity} ${item.unit}(s) available`,
        );
      }

      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { quantity: next, unitCost: body.unitCost ?? item.unitCost },
      });

      return tx.stockMovement.create({
        data: {
          itemId: item.id,
          type: body.type,
          quantity: delta,
          unitCost: body.unitCost,
          reason: body.reason,
          issuedTo: body.issuedTo,
          reference: body.reference,
          movedById: req.user!.id,
        },
      });
    });

    await audit(req, {
      action: `STOCK_${body.type}`,
      entityType: "InventoryItem",
      entityId: param(req, "id"),
      metadata: { quantity: body.quantity },
    });
    ok(res, result, 201);
  }),
);

/** Items at or below their reorder level. */
router.get(
  "/reorder-alerts",
  VIEW,
  asyncHandler(async (_req, res) => {
    const items = await prisma.inventoryItem.findMany({
      where: { isActive: true },
      include: { supplier: { select: { name: true, phone: true } } },
    });
    ok(
      res,
      items
        .filter((i) => i.quantity <= i.reorderLevel)
        .map((i) => ({
          id: i.id,
          code: i.code,
          name: i.name,
          quantity: i.quantity,
          reorderLevel: i.reorderLevel,
          supplier: i.supplier,
        })),
    );
  }),
);

// ---------------------------------------------------------------- assets
router.get(
  "/assets",
  VIEW,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = getPagination(req.query);
    const status = queryString(req, "status");
    const where = status ? { status } : {};
    const [data, total] = await Promise.all([
      prisma.asset.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          item: { select: { name: true } },
          maintenance: { orderBy: { scheduledAt: "desc" }, take: 1 },
        },
      }),
      prisma.asset.count({ where }),
    ]);
    res.json(paginated(data, total, page, pageSize));
  }),
);

router.post(
  "/assets",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        assetTag: z.string().min(2),
        name: z.string().min(2),
        itemId: z.string().optional(),
        category: z.string().optional(),
        serialNumber: z.string().optional(),
        purchaseDate: z.coerce.date().optional(),
        purchaseCost: z.number().nonnegative().default(0),
        currentValue: z.number().nonnegative().default(0),
        condition: z.string().default("GOOD"),
        location: z.string().optional(),
        assignedToType: z.string().optional(),
      }),
      req.body,
    );
    const created = await prisma.asset.create({ data: body });
    await audit(req, {
      action: "ASSET_REGISTERED",
      entityType: "Asset",
      entityId: created.id,
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/assets/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z
          .enum(["IN_USE", "IN_STORE", "MAINTENANCE", "DAMAGED", "DISPOSED"])
          .optional(),
        condition: z.string().optional(),
        location: z.string().nullable().optional(),
        currentValue: z.number().nonnegative().optional(),
        assignedToType: z.string().nullable().optional(),
        assignedToId: z.string().nullable().optional(),
      }),
      req.body,
    );
    const updated = await prisma.asset.update({
      where: { id: param(req, "id") },
      data: body,
    });
    await audit(req, {
      action: "ASSET_UPDATED",
      entityType: "Asset",
      entityId: updated.id,
      metadata: body,
    });
    ok(res, updated);
  }),
);

router.post(
  "/assets/:id/maintenance",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        description: z.string().min(3),
        cost: z.number().nonnegative().default(0),
        scheduledAt: z.coerce.date(),
      }),
      req.body,
    );
    const created = await prisma.assetMaintenance.create({
      data: { ...body, assetId: param(req, "id"), recordedById: req.user!.id },
    });
    ok(res, created, 201);
  }),
);

router.patch(
  "/assets/maintenance/:id",
  MANAGE,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum(["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
        cost: z.number().nonnegative().optional(),
      }),
      req.body,
    );
    const updated = await prisma.assetMaintenance.update({
      where: { id: param(req, "id") },
      data: {
        ...body,
        completedAt: body.status === "COMPLETED" ? new Date() : undefined,
      },
    });
    ok(res, updated);
  }),
);

// ---------------------------------------------------------------- summary
router.get(
  "/summary",
  VIEW,
  asyncHandler(async (_req, res) => {
    const [items, assets, movements] = await Promise.all([
      prisma.inventoryItem.findMany({
        where: { isActive: true },
        select: { quantity: true, unitCost: true, reorderLevel: true },
      }),
      prisma.asset.groupBy({
        by: ["status"],
        _count: { _all: true },
        _sum: { currentValue: true },
      }),
      prisma.stockMovement.count({
        where: { createdAt: { gte: new Date(Date.now() - 30 * 86400000) } },
      }),
    ]);

    const totalValue = round2(
      items.reduce((a, i) => a + i.quantity * i.unitCost, 0),
    );
    const lowStock = items.filter((i) => i.quantity <= i.reorderLevel).length;

    ok(res, {
      itemCount: items.length,
      inventoryValue: totalValue,
      lowStockItems: lowStock,
      movementsLast30Days: movements,
      assetsByStatus: assets.map((a) => ({
        status: a.status,
        count: a._count._all,
        value: round2(a._sum.currentValue ?? 0),
      })),
    });
  }),
);

export default router;
