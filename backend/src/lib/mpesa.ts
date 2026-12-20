import { env, mpesaConfigured } from "../config/env.js";
import { badRequest } from "./errors.js";

/**
 * Safaricom Daraja (M-Pesa) client.
 *
 * Credentials live only in the server environment. This module never returns a
 * consumer secret, passkey or access token to a caller — routes expose only the
 * transaction record. The base URL can be overridden with MPESA_BASE_URL so the
 * flow can be exercised against a local mock in tests.
 */

export function mpesaBaseUrl(): string {
  if (env.MPESA_BASE_URL) return env.MPESA_BASE_URL.replace(/\/$/, "");
  return env.MPESA_ENV === "production"
    ? "https://api.safaricom.co.ke"
    : "https://sandbox.safaricom.co.ke";
}

/** Timestamp in the YYYYMMDDHHmmss form Daraja requires (Africa/Nairobi). */
export function darajaTimestamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}${get("month")}${get("day")}${get("hour")}${get("minute")}${get("second")}`;
}

export function stkPassword(
  shortcode: string,
  passkey: string,
  timestamp: string,
) {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString("base64");
}

let cachedToken: { value: string; expiresAt: number } | null = null;

export async function getAccessToken(): Promise<string> {
  if (!mpesaConfigured) {
    throw badRequest(
      "M-Pesa is not configured. Set MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE and MPESA_PASSKEY in the backend environment.",
    );
  }
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
    return cachedToken.value;
  }

  const auth = Buffer.from(
    `${env.MPESA_CONSUMER_KEY}:${env.MPESA_CONSUMER_SECRET}`,
  ).toString("base64");

  const res = await fetch(
    `${mpesaBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`,
    { headers: { Authorization: `Basic ${auth}` } },
  );
  if (!res.ok) {
    throw badRequest(`M-Pesa authentication failed (HTTP ${res.status})`);
  }
  const body = (await res.json()) as {
    access_token?: string;
    expires_in?: string;
  };
  if (!body.access_token)
    throw badRequest("M-Pesa did not return an access token");

  cachedToken = {
    value: body.access_token,
    // Daraja tokens last ~1 hour; the response gives seconds.
    expiresAt: Date.now() + Number(body.expires_in ?? 3599) * 1000,
  };
  return cachedToken.value;
}

export interface StkPushResult {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage: string;
}

export async function initiateStkPush(input: {
  phoneNumber: string;
  amount: number;
  accountReference: string;
  description: string;
  callbackUrl: string;
}): Promise<StkPushResult> {
  const token = await getAccessToken();
  const timestamp = darajaTimestamp();
  const shortcode = env.MPESA_SHORTCODE!;
  const password = stkPassword(shortcode, env.MPESA_PASSKEY!, timestamp);

  const res = await fetch(`${mpesaBaseUrl()}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      // Daraja requires an integer amount; KES has no subunits in practice.
      Amount: Math.round(input.amount),
      PartyA: input.phoneNumber,
      PartyB: shortcode,
      PhoneNumber: input.phoneNumber,
      CallBackURL: input.callbackUrl,
      AccountReference: input.accountReference.slice(0, 12),
      TransactionDesc: input.description.slice(0, 100),
    }),
  });

  const body = (await res.json().catch(() => ({}))) as StkPushResult & {
    errorMessage?: string;
  };
  if (!res.ok || !body.CheckoutRequestID) {
    throw badRequest(
      body.errorMessage ??
        body.ResponseDescription ??
        "M-Pesa rejected the payment request",
    );
  }
  return body;
}

export interface StkQueryResult {
  ResponseCode: string;
  ResultCode?: string;
  ResultDesc?: string;
  CheckoutRequestID?: string;
  MpesaReceiptNumber?: string;
}

/** Queries the status of an STK push — used for reconciliation. */
export async function queryStkStatus(
  checkoutRequestId: string,
): Promise<StkQueryResult> {
  const token = await getAccessToken();
  const timestamp = darajaTimestamp();
  const shortcode = env.MPESA_SHORTCODE!;

  const res = await fetch(`${mpesaBaseUrl()}/mpesa/stkpushquery/v1/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: stkPassword(shortcode, env.MPESA_PASSKEY!, timestamp),
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
  });
  return (await res.json().catch(() => ({}))) as StkQueryResult;
}

/** Cron-friendly validation of the callback URL secret (when configured). */
export function callbackSecretMatches(provided: string | undefined): boolean {
  if (!env.MPESA_CALLBACK_SECRET) return true;
  return provided === env.MPESA_CALLBACK_SECRET;
}
