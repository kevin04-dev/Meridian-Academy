import { prisma } from "../config/prisma.js";

/**
 * Recipient resolution for targeted communication.
 *
 * Every audience expands to a concrete list of users (in-app) and their
 * contact details (SMS/email), resolved from the database at send time.
 */

export interface Recipient {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
}

export type AudienceType =
  | "ALL"
  | "ROLE"
  | "CLASS"
  | "STUDENTS"
  | "PARENTS"
  | "STUDENT"
  | "USER";

export interface AudienceFilter {
  audience: AudienceType;
  role?: string;
  classId?: string;
  studentId?: string;
  userId?: string;
}

function phoneOf(user: {
  phone: string | null;
  student?: { guardians: { phone: string }[] } | null;
  parentProfile?: { phone: string } | null;
}): string | null {
  if (user.phone) return user.phone;
  if (user.parentProfile?.phone) return user.parentProfile.phone;
  return user.student?.guardians?.[0]?.phone ?? null;
}

export async function resolveRecipients(
  filter: AudienceFilter,
): Promise<Recipient[]> {
  const base = { isActive: true } as const;
  const select = {
    id: true,
    name: true,
    email: true,
    phone: true,
    parentProfile: { select: { phone: true } },
    student: {
      select: {
        classId: true,
        guardians: {
          orderBy: { isPrimary: "desc" as const },
          take: 1,
          select: { phone: true },
        },
      },
    },
  };

  let users: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    parentProfile: { phone: string } | null;
    student: { classId: string | null; guardians: { phone: string }[] } | null;
  }[] = [];

  switch (filter.audience) {
    case "ALL":
      users = await prisma.user.findMany({ where: base, select });
      break;
    case "ROLE":
      users = filter.role
        ? await prisma.user.findMany({
            where: { ...base, role: filter.role as never },
            select,
          })
        : [];
      break;
    case "STUDENTS":
      users = await prisma.user.findMany({
        where: { ...base, role: "STUDENT" },
        select,
      });
      break;
    case "PARENTS":
      users = await prisma.user.findMany({
        where: { ...base, role: "PARENT" },
        select,
      });
      break;
    case "CLASS":
      users = filter.classId
        ? await prisma.user.findMany({
            where: {
              ...base,
              role: "STUDENT",
              student: { classId: filter.classId },
            },
            select,
          })
        : [];
      break;
    case "STUDENT": {
      // The student and every linked parent.
      if (!filter.studentId) return [];
      const student = await prisma.student.findUnique({
        where: { id: filter.studentId },
        select: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          parentLinks: {
            select: {
              parent: {
                select: {
                  phone: true,
                  user: { select: { id: true, name: true, email: true, phone: true } },
                },
              },
            },
          },
        },
      });
      if (!student) return [];
      return [
        {
          userId: student.user.id,
          name: student.user.name,
          email: student.user.email,
          phone: student.user.phone,
        },
        ...student.parentLinks.map((p) => ({
          userId: p.parent.user.id,
          name: p.parent.user.name,
          email: p.parent.user.email,
          phone: p.parent.phone ?? p.parent.user.phone,
        })),
      ];
    }
    case "USER":
      users = filter.userId
        ? await prisma.user.findMany({
            where: { id: filter.userId, ...base },
            select,
          })
        : [];
      break;
  }

  return users.map((u) => ({
    userId: u.id,
    name: u.name,
    email: u.email,
    phone: phoneOf(u),
  }));
}
