import type { NotificationType, Prisma } from "@prisma/client";
import { prisma } from "../config/prisma.js";

type Db = Prisma.TransactionClient | typeof prisma;

export interface NotifyInput {
  userId: string;
  title: string;
  body?: string;
  type?: NotificationType;
  link?: string;
}

export async function notify(input: NotifyInput, db: Db = prisma) {
  return db.notification.create({
    data: {
      userId: input.userId,
      title: input.title,
      body: input.body,
      type: input.type ?? "INFO",
      link: input.link,
    },
  });
}

export async function notifyMany(inputs: NotifyInput[], db: Db = prisma) {
  if (!inputs.length) return;
  await db.notification.createMany({
    data: inputs.map((i) => ({
      userId: i.userId,
      title: i.title,
      body: i.body,
      type: i.type ?? "INFO",
      link: i.link,
    })),
  });
}

/** Notifies every active user holding one of the given roles. */
export async function notifyRoles(
  roles: string[],
  input: Omit<NotifyInput, "userId">,
  db: Db = prisma,
) {
  const users = await db.user.findMany({
    where: { isActive: true, role: { in: roles as never } },
    select: { id: true },
  });
  await notifyMany(
    users.map((u) => ({ ...input, userId: u.id })),
    db,
  );
}
