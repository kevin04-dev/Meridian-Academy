import type { ChannelType } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { notifyMany } from "./notify.js";

/**
 * Communication providers.
 *
 * Each channel resolves to a provider from configuration. A provider that is
 * not configured records the message as FAILED with a clear reason, rather than
 * pretending it was sent — so the delivery log always reflects reality.
 */

export interface OutgoingMessage {
  channel: ChannelType;
  /** Phone (SMS) or email address (EMAIL). Ignored for IN_APP. */
  recipient: string;
  subject?: string;
  body: string;
  /** For IN_APP delivery. */
  userId?: string;
  relatedType?: string;
  relatedId?: string;
}

export interface DeliveryResult {
  delivered: boolean;
  provider?: string;
  providerRef?: string;
  error?: string;
}

let smtpTransport: {
  sendMail: (m: unknown) => Promise<{ messageId?: string }>;
} | null = null;
let smtpLoaded = false;

/** Lazily loads nodemailer only when SMTP is configured. */
async function getSmtp() {
  if (smtpLoaded) return smtpTransport;
  smtpLoaded = true;
  if (!env.SMTP_HOST || !env.SMTP_PORT) return null;
  try {
    const mod = await import("nodemailer");
    smtpTransport = mod.default.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth:
        env.SMTP_USER && env.SMTP_PASSWORD
          ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
          : undefined,
    }) as unknown as typeof smtpTransport;
  } catch (err) {
    console.error("[communication] nodemailer unavailable", err);
    smtpTransport = null;
  }
  return smtpTransport;
}

async function sendEmail(msg: OutgoingMessage): Promise<DeliveryResult> {
  const transport = await getSmtp();
  if (!transport) {
    return {
      delivered: false,
      provider: "SMTP",
      error: "Email is not configured. Set SMTP_HOST, SMTP_PORT and SMTP_FROM.",
    };
  }
  try {
    const info = await transport.sendMail({
      from: env.SMTP_FROM ?? env.SMTP_USER ?? "no-reply@meridian.academy",
      to: msg.recipient,
      subject: msg.subject ?? "Meridian Academy",
      text: msg.body,
      html: `<div style="font-family:system-ui,sans-serif;line-height:1.6">${msg.body
        .split("\n")
        .map((l) => `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`)
        .join("")}</div>`,
    });
    return { delivered: true, provider: "SMTP", providerRef: info?.messageId };
  } catch (err) {
    return {
      delivered: false,
      provider: "SMTP",
      error: err instanceof Error ? err.message : "Email delivery failed",
    };
  }
}

async function sendSms(msg: OutgoingMessage): Promise<DeliveryResult> {
  if (env.SMS_PROVIDER === "NONE") {
    return {
      delivered: false,
      provider: "NONE",
      error: "SMS is not configured. Set SMS_PROVIDER and credentials.",
    };
  }
  try {
    if (env.SMS_PROVIDER === "AFRICASTALKING") {
      if (!env.SMS_USERNAME || !env.SMS_API_KEY) {
        return {
          delivered: false,
          provider: "AFRICASTALKING",
          error: "Africa's Talking credentials are missing.",
        };
      }
      const body = new URLSearchParams({
        username: env.SMS_USERNAME,
        to: `+${msg.recipient}`,
        message: msg.body,
      });
      if (env.SMS_SENDER_ID) body.set("from", env.SMS_SENDER_ID);
      const res = await fetch(
        "https://api.africastalking.com/version1/messaging",
        {
          method: "POST",
          headers: {
            apiKey: env.SMS_API_KEY,
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body,
        },
      );
      const payload = (await res.json().catch(() => ({}))) as {
        SMSMessageData?: {
          Recipients?: { messageId?: string; status?: string }[];
        };
      };
      const recipient = payload.SMSMessageData?.Recipients?.[0];
      const ok = res.ok && recipient?.status === "Success";
      return {
        delivered: ok,
        provider: "AFRICASTALKING",
        providerRef: recipient?.messageId,
        error: ok ? undefined : `SMS provider returned ${res.status}`,
      };
    }

    // Generic HTTP provider.
    if (!env.SMS_API_URL || !env.SMS_API_KEY) {
      return {
        delivered: false,
        provider: env.SMS_PROVIDER,
        error:
          "SMS_API_URL and SMS_API_KEY are required for a custom provider.",
      };
    }
    const res = await fetch(env.SMS_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.SMS_API_KEY}`,
      },
      body: JSON.stringify({
        to: msg.recipient,
        message: msg.body,
        sender: env.SMS_SENDER_ID,
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as { id?: string };
    return {
      delivered: res.ok,
      provider: env.SMS_PROVIDER,
      providerRef: payload.id,
      error: res.ok ? undefined : `SMS provider returned ${res.status}`,
    };
  } catch (err) {
    return {
      delivered: false,
      provider: env.SMS_PROVIDER,
      error: err instanceof Error ? err.message : "SMS delivery failed",
    };
  }
}

async function sendInApp(msg: OutgoingMessage): Promise<DeliveryResult> {
  if (!msg.userId) {
    return { delivered: false, provider: "IN_APP", error: "No recipient user" };
  }
  await notifyMany([
    {
      userId: msg.userId,
      title: msg.subject ?? "Notification",
      body: msg.body,
    },
  ]);
  return { delivered: true, provider: "IN_APP" };
}

/** Sends one message and records it in the communication log. */
export async function dispatchMessage(
  msg: OutgoingMessage,
): Promise<DeliveryResult> {
  let result: DeliveryResult;
  switch (msg.channel) {
    case "EMAIL":
      result = await sendEmail(msg);
      break;
    case "SMS":
      result = await sendSms(msg);
      break;
    default:
      result = await sendInApp(msg);
  }

  try {
    await prisma.communicationLog.create({
      data: {
        channel: msg.channel,
        recipient:
          msg.channel === "IN_APP" ? (msg.userId ?? "in-app") : msg.recipient,
        subject: msg.subject,
        body: msg.body.slice(0, 4000),
        status: result.delivered ? "SENT" : "FAILED",
        provider: result.provider,
        providerRef: result.providerRef,
        error: result.error,
        relatedType: msg.relatedType,
        relatedId: msg.relatedId,
        sentAt: result.delivered ? new Date() : null,
      },
    });
  } catch (err) {
    console.error("[communication] could not write delivery log", err);
  }
  return result;
}

/** Sends a batch sequentially, returning per-message outcomes. */
export async function dispatchMany(messages: OutgoingMessage[]) {
  const results: (DeliveryResult & { recipient: string })[] = [];
  for (const m of messages) {
    const r = await dispatchMessage(m);
    results.push({ ...r, recipient: m.recipient });
  }
  return results;
}

/** Substitutes {{variable}} placeholders in a template body. */
export function renderTemplate(
  template: string,
  vars: Record<string, string | number | null | undefined>,
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
    const value = vars[key];
    return value === null || value === undefined ? "" : String(value);
  });
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
