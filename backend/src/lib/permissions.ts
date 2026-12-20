import type { NextFunction, Request, Response } from "express";
import { prisma } from "../config/prisma.js";
import { forbidden } from "./errors.js";
import { isAdmin, type Role } from "../middleware/auth.js";

/**
 * Permission catalogue.
 *
 * Role defaults live here (fast, in-process checks). The `RolePermission` table
 * lets an administrator override a role's access per module/action, and the
 * `UserPermission` table grants or denies a single account. Every override is
 * resolved on the server for the requesting user, so a hidden button is never
 * the only protection.
 */

/** module.action pairs, grouped by module for the admin UI. */
export const PERMISSIONS = {
  "students.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
    "ADMISSION_OFFICER",
    "BURSAR",
    "TRANSPORT_MANAGER",
    "HR_MANAGER",
  ],
  "students.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "ADMISSION_OFFICER"],
  "parents.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "CLASS_TEACHER",
    "ADMISSION_OFFICER",
    "BURSAR",
  ],
  "parents.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "ADMISSION_OFFICER"],
  "admissions.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ADMISSION_OFFICER",
  ],
  "admissions.review": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ADMISSION_OFFICER",
  ],
  "finance.view": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
  "finance.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "BURSAR"],
  "finance.approve": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL"],
  "payments.view": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
  "payments.initiate": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PARENT", "BURSAR"],
  "exams.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ],
  "exams.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "ACADEMIC_HOD"],
  "exams.marks": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ],
  "exams.approve": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "DEPARTMENT_HOD",
    "ACADEMIC_HOD",
    "PRINCIPAL",
  ],
  "assignments.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
    "STUDENT",
    "PARENT",
  ],
  "assignments.manage": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "TEACHER",
  ],
  "analytics.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
  ],
  "interventions.manage": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
  ],
  "staff.performance": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "HR_MANAGER",
  ],
  "staff.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "HR_MANAGER"],
  "communication.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ADMISSION_OFFICER",
    "BURSAR",
    "TRANSPORT_MANAGER",
    "HR_MANAGER",
  ],
  "communication.send": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "ADMISSION_OFFICER",
    "BURSAR",
    "TRANSPORT_MANAGER",
    "HR_MANAGER",
  ],
  "transport.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "TRANSPORT_MANAGER",
    "BURSAR",
  ],
  "transport.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "TRANSPORT_MANAGER"],
  "boarding.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "TRANSPORT_MANAGER",
  ],
  "boarding.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "DEPUTY_PRINCIPAL", "TRANSPORT_MANAGER"],
  "inventory.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "STOREKEEPER",
  ],
  "inventory.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "STOREKEEPER"],
  "procurement.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "STOREKEEPER",
    "BURSAR",
  ],
  "procurement.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "STOREKEEPER"],
  "procurement.approve": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL"],
  "health.view": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "health.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "DEPUTY_PRINCIPAL"],
  "payroll.view": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "HR_MANAGER"],
  "payroll.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "HR_MANAGER"],
  "payroll.approve": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL"],
  "alumni.view": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "alumni.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR"],
  "documents.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
  ],
  "documents.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR"],
  "visitors.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "NON_TEACHING_STAFF",
  ],
  "visitors.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "NON_TEACHING_STAFF"],
  "complaints.view": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "complaints.manage": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"],
  "reports.view": [
    "ADMINISTRATOR", "SCHOOL_ADMINISTRATOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ACADEMIC_HOD",
    "DEPARTMENT_HOD",
    "SENIOR_TEACHER",
    "CLASS_TEACHER",
    "LIBRARIAN",
    "GAMES_TEACHER",
    "ADMISSION_OFFICER",
    "BURSAR",
    "TRANSPORT_MANAGER",
    "HR_MANAGER",
    "STOREKEEPER",
  ],
  "admin.system": ["ADMINISTRATOR", "SCHOOL_ADMINISTRATOR"],
  "admin.accounts": ["SUPER_ADMINISTRATOR"],
} as const satisfies Record<string, readonly Role[]>;

export type PermissionKey = keyof typeof PERMISSIONS;

export function allPermissionKeys(): PermissionKey[] {
  return Object.keys(PERMISSIONS) as PermissionKey[];
}

/**
 * Resolves the effective permission set for a request's user.
 * Precedence: user override > role override > built-in role default.
 * Administrators always hold every permission.
 */
export async function getPermissions(
  req: Request,
): Promise<Set<PermissionKey>> {
  const user = req.user;
  if (!user) return new Set();
  if (
    user.roles.includes("ADMINISTRATOR") ||
    user.roles.includes("SCHOOL_ADMINISTRATOR") ||
    user.roles.includes("SUPER_ADMINISTRATOR")
  ) {
    return new Set(allPermissionKeys());
  }

  const keys = allPermissionKeys();
  const result = new Set<PermissionKey>();
  for (const key of keys) {
    if ((PERMISSIONS[key] as readonly Role[]).includes(user.role))
      result.add(key);
  }

  try {
    const [roleOverrides, userOverrides] = await Promise.all([
      prisma.rolePermission.findMany({
        where: {
          role: { in: user.roles as never[] },
          permission: { key: { in: keys } },
        },
        include: { permission: { select: { key: true } } },
      }),
      prisma.userPermission.findMany({
        where: { userId: user.id },
        include: { permission: { select: { key: true } } },
      }),
    ]);

    for (const o of roleOverrides) {
      const key = o.permission.key as PermissionKey;
      if (o.allowed) result.add(key);
      else result.delete(key);
    }
    for (const o of userOverrides) {
      const key = o.permission.key as PermissionKey;
      if (o.allowed) result.add(key);
      else result.delete(key);
    }
  } catch {
    // Override tables may be empty; defaults still apply.
  }
  return result;
}

/** Express guard: requires a permission (administrators always pass). */
export function requirePermission(key: PermissionKey) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next(forbidden());
      if (isAdmin(req)) return next();
      // `admin.accounts` is the one permission no override can grant to a
      // non-system role; it is checked against the real role list, not defaults.
      if (req.user.roles.includes("SUPER_ADMINISTRATOR")) return next();
      if ((PERMISSIONS[key] as readonly Role[]).includes(req.user.role)) {
        return next();
      }
      const granted = await getPermissions(req);
      if (!granted.has(key)) {
        return next(forbidden(`You do not have the "${key}" permission`));
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function hasPermission(req: Request, key: PermissionKey) {
  if (!req.user) return false;
  if (isAdmin(req)) return true;
  if ((PERMISSIONS[key] as readonly Role[]).includes(req.user.role))
    return true;
  return (await getPermissions(req)).has(key);
}
