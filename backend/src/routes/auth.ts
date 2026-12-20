import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { asyncHandler, ok, parse } from "../lib/http.js";
import { badRequest, unauthorized } from "../lib/errors.js";
import { audit } from "../lib/audit.js";
import {
  authenticate,
  loadAuthUser,
  signAccessToken,
  type Role,
} from "../middleware/auth.js";

const router = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

const loginSchema = z.object({
  identifier: z
    .string()
    .min(1, "Enter your email, username or admission number"),
  password: z.string().min(1, "Enter your password"),
});

const refreshSchema = z.object({ refreshToken: z.string().min(10) });

const forgotSchema = z.object({ email: z.string().email() });

const resetSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

const previewSchema = z.object({ role: z.string().nullable().optional() });

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function issueTokens(
  userId: string,
  role: Role,
  previewRole: Role | undefined,
  req: { ip?: string; headers: Record<string, unknown> },
) {
  const accessToken = signAccessToken(userId, role, previewRole);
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

function publicUser(
  user: NonNullable<Awaited<ReturnType<typeof loadAuthUser>>>,
) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    roles: user.roles,
    departmentIds: user.departmentIds,
    classIds: user.classIds,
    studentId: user.studentId,
    staffId: user.staffId,
    parentId: user.parentId,
    previewRole: user.previewRole,
  };
}

router.post(
  "/login",
  asyncHandler(async (req, res) => {
    const { identifier, password } = parse(loginSchema, req.body);
    const key = identifier.trim().toLowerCase();

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: key },
          { username: key },
          { student: { admissionNumber: identifier.trim().toUpperCase() } },
        ],
      },
    });

    if (!user) throw unauthorized("Invalid credentials");
    if (!user.isActive)
      throw unauthorized(
        "This account has been deactivated. Contact the school administrator.",
      );
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw unauthorized(
        "Account temporarily locked after repeated failed sign-in attempts. Try again later.",
      );
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil:
            attempts >= MAX_FAILED_ATTEMPTS
              ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
              : null,
        },
      });
      throw unauthorized("Invalid credentials");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    const authUser = await loadAuthUser(user.id);
    if (!authUser) throw unauthorized("Account is not available");

    const tokens = await issueTokens(user.id, authUser.role, undefined, req);
    await audit(req, {
      action: "AUTH_LOGIN",
      entityType: "User",
      entityId: user.id,
    });

    res.json({
      data: {
        ...tokens,
        user: publicUser(authUser),
        mustChangePassword: user.mustChangePassword,
      },
    });
  }),
);

router.post(
  "/refresh",
  asyncHandler(async (req, res) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throw unauthorized("Session expired. Please sign in again.");
    }
    const authUser = await loadAuthUser(stored.userId);
    if (!authUser) throw unauthorized("Account is not available");

    // Rotate: revoke the used token and issue a new pair.
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    const tokens = await issueTokens(
      stored.userId,
      authUser.role,
      undefined,
      req,
    );
    res.json({ data: { ...tokens, user: publicUser(authUser) } });
  }),
);

router.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const body = refreshSchema.partial().safeParse(req.body);
    if (body.success && body.data.refreshToken) {
      await prisma.refreshToken.updateMany({
        where: {
          tokenHash: hashToken(body.data.refreshToken),
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }
    res.json({ data: { success: true } });
  }),
);

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        avatarUrl: true,
        mustChangePassword: true,
        lastLoginAt: true,
        student: {
          select: {
            id: true,
            admissionNumber: true,
            class: { select: { id: true, name: true } },
          },
        },
        staff: { select: { id: true, staffNumber: true, jobTitle: true } },
        parentProfile: { select: { id: true, firstName: true, lastName: true, phone: true } },
      },
    });
    ok(res, { user: publicUser(req.user!), profile: user });
  }),
);

/** Administrator-only: preview another role's dashboard. */
router.post(
  "/preview-role",
  authenticate,
  asyncHandler(async (req, res) => {
    if (
      !req.user!.roles.includes("ADMINISTRATOR") &&
      !req.user!.roles.includes("SUPER_ADMINISTRATOR")
    )
      throw unauthorized("Only administrators can preview roles");
    const { role } = parse(previewSchema, req.body);
    const previewRole = (role ?? undefined) as Role | undefined;
    const authUser = await loadAuthUser(req.user!.id, previewRole);
    if (!authUser) throw unauthorized("Account is not available");
    const accessToken = signAccessToken(
      req.user!.id,
      authUser.role,
      previewRole,
    );
    await audit(req, {
      action: "ADMIN_PREVIEW_ROLE",
      entityType: "User",
      entityId: req.user!.id,
      metadata: { previewRole: previewRole ?? null },
    });
    res.json({ data: { accessToken, user: publicUser(authUser) } });
  }),
);

router.post(
  "/forgot-password",
  asyncHandler(async (req, res) => {
    const { email } = parse(forgotSchema, req.body);
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    // Always respond the same way to avoid account enumeration.
    if (user && user.isActive) {
      const token = crypto.randomBytes(32).toString("hex");
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      await audit(req, {
        action: "AUTH_PASSWORD_RESET_REQUESTED",
        entityType: "User",
        entityId: user.id,
      });
      // In development the token is returned so the flow can be completed without email.
      if (env.NODE_ENV !== "production") {
        return res.json({
          data: {
            message: "If the account exists, a reset link has been generated.",
            devResetToken: token,
          },
        });
      }
    }
    res.json({
      data: {
        message: "If the account exists, a reset link has been generated.",
      },
    });
  }),
);

router.post(
  "/reset-password",
  asyncHandler(async (req, res) => {
    const { token, password } = parse(resetSchema, req.body);
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw badRequest("This reset link is invalid or has expired");
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
      prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await audit(req, {
      action: "AUTH_PASSWORD_RESET",
      entityType: "User",
      entityId: record.userId,
    });
    res.json({ data: { success: true } });
  }),
);

router.post(
  "/change-password",
  authenticate,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = parse(
      changePasswordSchema,
      req.body,
    );
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw unauthorized();
    if (!(await bcrypt.compare(currentPassword, user.passwordHash)))
      throw badRequest("Current password is incorrect");
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false },
    });
    await audit(req, {
      action: "AUTH_PASSWORD_CHANGED",
      entityType: "User",
      entityId: user.id,
    });
    res.json({ data: { success: true } });
  }),
);

export default router;
