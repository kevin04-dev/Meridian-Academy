import crypto from "node:crypto";
import type { Request } from "express";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { signAccessToken, type Role } from "../middleware/auth.js";

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Issues an access + refresh token pair for a user. Shared by the login route
 * and the parent registration flow so both produce identical sessions.
 */
export async function signAccessTokenForUser(
  userId: string,
  req: Pick<Request, "ip" | "headers">,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user) throw new Error("User not found");

  const accessToken = signAccessToken(userId, user.role as Role);
  const refreshToken = crypto.randomBytes(48).toString("hex");
  const expiresAt = new Date(
    Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  );

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt,
      ipAddress: req.ip,
      userAgent: String(req.headers["user-agent"] ?? "").slice(0, 300),
    },
  });

  return { accessToken, refreshToken, expiresAt };
}
