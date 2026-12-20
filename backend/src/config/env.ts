import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().default(5000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must contain at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("15m"),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(7),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_MB: z.coerce.number().default(25),
  BACKUP_DIR: z.string().default("./backups"),

  // ---------------------------------------------------------------- M-Pesa
  // Secrets are read server-side only and are never sent to the browser.
  // Leave blank to keep M-Pesa disabled (the API then returns a clear error).
  MPESA_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
  MPESA_CONSUMER_KEY: z.string().optional(),
  MPESA_CONSUMER_SECRET: z.string().optional(),
  MPESA_SHORTCODE: z.string().optional(),
  MPESA_PASSKEY: z.string().optional(),
  MPESA_CALLBACK_URL: z.string().optional(),
  MPESA_CALLBACK_SECRET: z.string().optional(),
  /** Optional override for tests / mock server. Defaults to Safaricom. */
  MPESA_BASE_URL: z.string().optional(),

  // ---------------------------------------------------------------- Email
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),

  // ---------------------------------------------------------------- SMS
  SMS_PROVIDER: z.enum(["NONE", "AFRICASTALKING", "CUSTOM"]).default("NONE"),
  SMS_API_KEY: z.string().optional(),
  SMS_USERNAME: z.string().optional(),
  SMS_SENDER_ID: z.string().optional(),
  SMS_API_URL: z.string().optional(),

  // ---------------------------------------------------------------- AI (advisory analytics)
  /** Optional LLM endpoint used to draft explanatory summaries. */
  AI_API_URL: z.string().optional(),
  AI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("gpt-4o-mini"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid environment configuration:",
    parsed.error.flatten().fieldErrors,
  );
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";

/** True when every credential required for STK Push is present. */
export const mpesaConfigured = Boolean(
  env.MPESA_CONSUMER_KEY &&
  env.MPESA_CONSUMER_SECRET &&
  env.MPESA_SHORTCODE &&
  env.MPESA_PASSKEY,
);
