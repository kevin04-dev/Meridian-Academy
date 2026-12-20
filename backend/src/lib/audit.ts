import type { Request } from "express";
import { prisma } from "../config/prisma.js";

export interface AuditInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Writes an audit record. Never throws — auditing must not break the request,
 * but failures are logged so they are visible in operations.
 */
export async function audit(req: Request, input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: req.user?.id ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: (input.metadata ?? {}) as object,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]?.slice(0, 300),
      },
    });
  } catch (err) {
    console.error("[audit] failed to write audit log", err);
  }
}
