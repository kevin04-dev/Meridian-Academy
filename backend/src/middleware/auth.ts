import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { forbidden, unauthorized } from "../lib/errors.js";

export type Role =
  | "SUPER_ADMINISTRATOR"
  | "ADMINISTRATOR"
  | "SCHOOL_ADMINISTRATOR"
  | "PRINCIPAL"
  | "DEPUTY_PRINCIPAL"
  | "ACADEMIC_HOD"
  | "DEPARTMENT_HOD"
  | "SENIOR_TEACHER"
  | "CLASS_TEACHER"
  | "TEACHER"
  | "GAMES_TEACHER"
  | "LIBRARIAN"
  | "ADMISSION_OFFICER"
  | "BURSAR"
  | "TRANSPORT_MANAGER"
  | "HR_MANAGER"
  | "STOREKEEPER"
  | "NON_TEACHING_STAFF"
  | "STUDENT"
  | "PARENT";

export const ALL_ROLES: Role[] = [
  "SUPER_ADMINISTRATOR",
  "ADMINISTRATOR",
  "SCHOOL_ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
  "GAMES_TEACHER",
  "LIBRARIAN",
  "ADMISSION_OFFICER",
  "BURSAR",
  "TRANSPORT_MANAGER",
  "HR_MANAGER",
  "STOREKEEPER",
  "NON_TEACHING_STAFF",
  "STUDENT",
  "PARENT",
];

/**
 * The system administrator. Only this role may manage accounts and permissions.
 *
 * Kept out of the general "administrator" bypass on purpose: an institution
 * administrator runs the school, but must not be able to grant themselves a
 * role, edit another account's permissions, or create new administrators. That
 * separation is what makes the audit trail meaningful.
 */
export const SYSTEM_ROLE: Role = "SUPER_ADMINISTRATOR";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** All roles the user may act as (primary + granted extra roles). */
  roles: Role[];
  /** Department ids the user is scoped to (Department HOD). */
  departmentIds: string[];
  /** Class ids the user is scoped to (Class Teacher). */
  classIds: string[];
  studentId?: string;
  staffId?: string;
  parentId?: string;
  /** Set when an administrator is previewing another role's dashboard. */
  previewRole?: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  previewRole?: Role;
  type: "access";
}

export function signAccessToken(
  userId: string,
  role: Role,
  previewRole?: Role,
): string {
  const payload: AccessTokenPayload = {
    sub: userId,
    role,
    previewRole,
    type: "access",
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
  });
}

/** Loads the full authorization context for a user from trusted server data. */
export async function loadAuthUser(
  userId: string,
  previewRole?: Role,
): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      student: { select: { id: true, classId: true } },
      parentProfile: { select: { id: true } },
      staff: {
        select: {
          id: true,
          departments: { select: { departmentId: true } },
          classTeacherOf: { select: { id: true } },
        },
      },
      extraRoles: { select: { role: true, scopeId: true } },
    },
  });
  if (!user || !user.isActive) return null;

  const roles = new Set<Role>([user.role as Role]);
  const departmentIds = new Set<string>();
  const classIds = new Set<string>();

  for (const extra of user.extraRoles) {
    roles.add(extra.role as Role);
    if (extra.scopeId) {
      if (extra.role === "DEPARTMENT_HOD") departmentIds.add(extra.scopeId);
      if (extra.role === "CLASS_TEACHER") classIds.add(extra.scopeId);
    }
  }
  for (const d of user.staff?.departments ?? [])
    departmentIds.add(d.departmentId);
  for (const c of user.staff?.classTeacherOf ?? []) classIds.add(c.id);
  if (user.student?.classId) classIds.add(user.student.classId);

  // The system administrator may preview any role too; the effective role is the
  // preview.
  const canPreview =
    user.role === "ADMINISTRATOR" || user.role === "SUPER_ADMINISTRATOR";
  const effectiveRole: Role =
    canPreview && previewRole && ALL_ROLES.includes(previewRole)
      ? previewRole
      : (user.role as Role);

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: effectiveRole,
    roles: [...roles],
    departmentIds: [...departmentIds],
    classIds: [...classIds],
    studentId: user.student?.id,
    staffId: user.staff?.id,
    parentId: user.parentProfile?.id,
    previewRole:
      canPreview && previewRole ? previewRole : undefined,
  };
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthorized();
    let payload: AccessTokenPayload;
    try {
      payload = jwt.verify(
        header.slice(7),
        env.JWT_SECRET,
      ) as AccessTokenPayload;
    } catch {
      throw unauthorized("Invalid or expired access token");
    }
    if (payload.type !== "access" || !payload.sub)
      throw unauthorized("Invalid access token");

    const user = await loadAuthUser(payload.sub, payload.previewRole);
    if (!user) throw unauthorized("Account is inactive or no longer exists");
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Restricts a route to the listed roles. Administrators always pass. */
export function allowRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (req.user.roles.includes("ADMINISTRATOR")) return next();
    if (req.user.roles.includes("SUPER_ADMINISTRATOR")) return next();
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

/**
 * Restricts a route to the system administrator only. The paying administrator
 * deliberately does NOT pass: account and permission management is the one area
 * where the separation between the two administrator roles matters.
 */
export function allowSystemAdmin() {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!req.user.roles.includes("SUPER_ADMINISTRATOR")) {
      return next(
        forbidden(
          "Only the system administrator can manage accounts and permissions",
        ),
      );
    }
    next();
  };
}

/** Requires the user to hold at least one of the roles (no admin bypass). */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

export function isAdmin(req: Request): boolean {
  return !!(
    req.user?.roles.includes("ADMINISTRATOR") ||
    req.user?.roles.includes("SCHOOL_ADMINISTRATOR") ||
    req.user?.roles.includes("SUPER_ADMINISTRATOR")
  );
}

/** True only for the system administrator — used for account and permission management. */
export function isSystemAdmin(req: Request): boolean {
  return !!req.user?.roles.includes("SUPER_ADMINISTRATOR");
}

/** Throws unless the user is scoped to the department (admins bypass). */
export function assertDepartmentAccess(req: Request, departmentId: string) {
  if (isAdmin(req)) return;
  if (!req.user?.departmentIds.includes(departmentId)) {
    throw forbidden("You can only access your assigned department");
  }
}

/** Throws unless the user is scoped to the class (admins bypass). */
export function assertClassAccess(req: Request, classId: string) {
  if (isAdmin(req)) return;
  if (!req.user?.classIds.includes(classId)) {
    throw forbidden("You can only access your assigned classes");
  }
}
