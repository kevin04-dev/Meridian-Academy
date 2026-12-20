import { prisma } from "../config/prisma.js";
import { dispatchMany } from "./communication.js";
import { notifyMany } from "./notify.js";

/**
 * Workflow automation.
 *
 * Each run is idempotent: a job records a marker so the same alert is not sent
 * twice for the same day or entity. Jobs are safe to call repeatedly and never
 * throw into the caller — failures are logged and reported.
 */

const DAY = 86_400_000;

function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function phone(e164Like: string | null | undefined): string | null {
  if (!e164Like) return null;
  const digits = e164Like.replace(/\D/g, "");
  if (digits.startsWith("254")) return digits;
  if (digits.startsWith("0")) return `254${digits.slice(1)}`;
  return digits.length >= 10 ? `254${digits.slice(-9)}` : null;
}

export interface AutomationResult {
  job: string;
  affected: number;
  delivered: number;
  skipped?: string;
}

// ---------------------------------------------------------------- absence alerts
/**
 * Notifies guardians of students marked ABSENT today. One SMS per student per
 * day: the marker is the notification created for that student's parent.
 */
export async function runAbsenceAlerts(): Promise<AutomationResult> {
  const date = todayUtc();
  const absences = await prisma.attendance.findMany({
    where: { date, status: "ABSENT" },
    select: {
      studentId: true,
      student: {
        select: {
          firstName: true,
          lastName: true,
          class: { select: { name: true } },
          parentLinks: {
            select: {
              parent: {
                select: {
                  id: true,
                  phone: true,
                  user: { select: { id: true, name: true } },
                },
              },
            },
          },
          guardians: {
            where: { isPrimary: true },
            take: 1,
            select: { phone: true, name: true },
          },
        },
      },
    },
  });

  const messages = [];
  for (const a of absences) {
    const s = a.student;
    const targets = s.parentLinks.length
      ? s.parentLinks.map((p) => ({
          name: p.parent.user.name,
          phone: p.parent.phone,
          userId: p.parent.user.id,
        }))
      : s.guardians[0]
        ? [
            {
              name: s.guardians[0].name,
              phone: s.guardians[0].phone,
              userId: null,
            },
          ]
        : [];

    for (const t of targets) {
      const to = phone(t.phone);
      if (!to) continue;
      // Idempotency: skip if an alert for this combination already exists today.
      const marker = `ABSENCE:${a.studentId}:${date.toISOString().slice(0, 10)}`;
      const exists = await prisma.communicationLog.findFirst({
        where: { relatedType: "AbsenceAlert", relatedId: marker },
      });
      if (exists) continue;

      if (t.userId) {
        await notifyMany([
          {
            userId: t.userId,
            title: "Absence recorded",
            body: `${s.firstName} ${s.lastName} was marked absent today.`,
            type: "WARNING",
            link: "/parent",
          },
        ]);
      }
      messages.push({
        channel: "SMS" as const,
        recipient: to,
        body: `Meridian Academy: ${s.firstName} ${s.lastName} (${s.class?.name ?? ""}) was marked absent today. Contact the school if this is unexpected.`,
        relatedType: "AbsenceAlert",
        relatedId: marker,
      });
    }
  }

  const results = await dispatchMany(messages);
  return {
    job: "absence-alerts",
    affected: absences.length,
    delivered: results.filter((r) => r.delivered).length,
  };
}

// ---------------------------------------------------------------- fee reminders
/** Reminds guardians of students with an outstanding balance. */
export async function runFeeReminders(
  opts: { minBalance?: number; max?: number } = {},
) {
  const accounts = await prisma.studentFeeAccount.findMany({
    where: { balance: { gt: opts.minBalance ?? 0 } },
    take: opts.max ?? 200,
    include: {
      student: {
        select: {
          firstName: true,
          lastName: true,
          class: { select: { name: true } },
          parentLinks: {
            select: {
              parent: {
                select: { phone: true, user: { select: { id: true } } },
              },
            },
          },
          guardians: {
            where: { isPrimary: true },
            take: 1,
            select: { phone: true },
          },
        },
      },
    },
  });

  const month = new Date().toISOString().slice(0, 7);
  const messages = [];
  for (const a of accounts) {
    const marker = `FEEREMIND:${a.studentId}:${month}`;
    const exists = await prisma.communicationLog.findFirst({
      where: { relatedType: "FeeReminder", relatedId: marker },
    });
    if (exists) continue;

    const to =
      phone(a.student.parentLinks[0]?.parent.phone) ??
      phone(a.student.guardians[0]?.phone);
    if (!to) continue;

    messages.push({
      channel: "SMS" as const,
      recipient: to,
      body: `Meridian Academy: fee balance for ${a.student.firstName} ${a.student.lastName} is KES ${a.balance.toLocaleString("en-KE")}. Kindly settle at your earliest convenience.`,
      relatedType: "FeeReminder",
      relatedId: marker,
    });
  }

  const results = await dispatchMany(messages);
  return {
    job: "fee-reminders",
    affected: accounts.length,
    delivered: results.filter((r) => r.delivered).length,
  };
}

// ---------------------------------------------------------------- event reminders
/** Reminds the whole parent body about events starting within the next 48h. */
export async function runEventReminders() {
  const now = new Date();
  const soon = new Date(now.getTime() + 2 * DAY);
  const events = await prisma.schoolEvent.findMany({
    where: { startsAt: { gte: now, lte: soon } },
  });
  if (!events.length)
    return { job: "event-reminders", affected: 0, delivered: 0 };

  const parents = await prisma.parent.findMany({
    select: { phone: true },
    take: 500,
  });

  const messages = [];
  for (const ev of events) {
    const marker = `EVENT:${ev.id}`;
    const exists = await prisma.communicationLog.findFirst({
      where: { relatedType: "EventReminder", relatedId: marker },
    });
    if (exists) continue;
    for (const p of parents) {
      const to = phone(p.phone);
      if (!to) continue;
      messages.push({
        channel: "SMS" as const,
        recipient: to,
        body: `Meridian Academy: reminder — ${ev.title} on ${ev.startsAt.toISOString().slice(0, 10)}${ev.location ? ` at ${ev.location}` : ""}.`,
        relatedType: "EventReminder",
        relatedId: marker,
      });
    }
  }

  const results = await dispatchMany(messages);
  return {
    job: "event-reminders",
    affected: events.length,
    delivered: results.filter((r) => r.delivered).length,
  };
}

// ---------------------------------------------------------------- pending approvals
/** In-app nudge to approvers when results or admissions await a decision. */
export async function runPendingApprovalNudges() {
  const [exams, admissions] = await Promise.all([
    prisma.examination.count({
      where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
    }),
    prisma.admissionApplication.count({ where: { status: "PENDING" } }),
  ]);

  let sent = 0;
  if (exams > 0) {
    const approvers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ACADEMIC_HOD", "PRINCIPAL", "DEPARTMENT_HOD"] },
      },
      select: { id: true },
    });
    await notifyMany(
      approvers.map((u) => ({
        userId: u.id,
        title: "Results awaiting review",
        body: `${exams} examination(s) are submitted and awaiting review.`,
        type: "ACADEMIC" as const,
        link: "/app/results",
      })),
    );
    sent += approvers.length;
  }

  if (admissions > 0) {
    const reviewers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"] },
      },
      select: { id: true },
    });
    await notifyMany(
      reviewers.map((u) => ({
        userId: u.id,
        title: "Admissions awaiting review",
        body: `${admissions} application(s) are pending a decision.`,
        type: "INFO" as const,
        link: "/app/admissions",
      })),
    );
    sent += reviewers.length;
  }

  return {
    job: "approval-nudges",
    affected: exams + admissions,
    delivered: sent,
  };
}

// ---------------------------------------------------------------- dispatcher
const JOBS: Record<string, () => Promise<AutomationResult>> = {
  "absence-alerts": runAbsenceAlerts,
  "fee-reminders": () => runFeeReminders(),
  "event-reminders": runEventReminders,
  "approval-nudges": runPendingApprovalNudges,
  // Scheduled messages move from QUEUED to sent.
  "scheduled-messages": async () => {
    const due = await prisma.scheduledNotification.findMany({
      where: { status: "QUEUED", scheduledFor: { lte: new Date() } },
      take: 100,
    });
    let delivered = 0;
    for (const n of due) {
      const { resolveRecipients } = await import("./audience.js");
      const recipients = await resolveRecipients({
        audience: n.audience as never,
        role: n.targetRole ?? undefined,
        classId: n.targetClassId ?? undefined,
        studentId: n.targetStudentId ?? undefined,
        userId: n.targetUserId ?? undefined,
      });
      const messages = recipients
        .map((r) => ({
          channel: n.channel,
          recipient: n.channel === "EMAIL" ? r.email : (r.phone ?? r.email),
          userId: r.userId,
          subject: n.title,
          body: n.body,
          relatedType: "ScheduledNotification",
          relatedId: n.id,
        }))
        .filter((m) => m.recipient);
      const results = await dispatchMany(messages);
      delivered += results.filter((r) => r.delivered).length;
      await prisma.scheduledNotification.update({
        where: { id: n.id },
        data: { status: "SENT", sentAt: new Date() },
      });
    }
    return { job: "scheduled-messages", affected: due.length, delivered };
  },
};

export function jobNames() {
  return Object.keys(JOBS);
}

/** Runs one job, capturing failures instead of throwing. */
export async function runJob(name: string): Promise<AutomationResult> {
  const job = JOBS[name];
  if (!job) {
    return { job: name, affected: 0, delivered: 0, skipped: "Unknown job" };
  }
  try {
    return await job();
  } catch (err) {
    console.error(`[automation] ${name} failed`, err);
    return {
      job: name,
      affected: 0,
      delivered: 0,
      skipped: err instanceof Error ? err.message : "Job failed",
    };
  }
}

export async function runAllJobs() {
  const results: AutomationResult[] = [];
  for (const name of jobNames()) results.push(await runJob(name));
  return results;
}
