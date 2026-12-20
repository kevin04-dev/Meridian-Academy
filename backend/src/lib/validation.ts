import { z } from "zod";

/**
 * Reusable field schemas. Keeping these in one place means every endpoint
 * validates the same way: Kenyan phone numbers, emails, money and IDs.
 */

/** Kenyan mobile number in 2547XXXXXXXX / 2541XXXXXXXX form. */
export const kenyanPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine(
    (v) => /^(\+?254|0)?[17]\d{8}$/.test(v),
    "Enter a valid Kenyan phone number, e.g. 254712345678",
  )
  .transform((v) => {
    const digits = v.replace(/^\+/, "");
    if (digits.startsWith("254")) return digits;
    if (digits.startsWith("0")) return `254${digits.slice(1)}`;
    return `254${digits}`;
  });

export const email = z.string().trim().toLowerCase().email();

/** Money is stored as a float but always compared with a 2dp value. */
export const money = z
  .number()
  .finite()
  .min(0, "Amount cannot be negative")
  .max(100_000_000, "Amount is unrealistically large");

export const positiveMoney = z
  .number()
  .finite()
  .positive("Amount must be greater than zero");

export const id = z.string().min(1);

export const optionalId = z.string().min(1).optional();

export const isoDate = z.coerce.date();

export const isoDateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  sortBy: z.string().optional(),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

/** Common list-query filters: pagination + free-text search + date window. */
export const listQuery = pagination.extend({
  search: z.string().trim().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

export const bankRef = z
  .string()
  .trim()
  .min(3)
  .max(60)
  .regex(
    /^[A-Za-z0-9._-]+$/,
    "Reference may only contain letters, digits, dot, dash and underscore",
  );

/** A base64 data payload used by the existing file-upload endpoints. */
export const filePayload = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(3).max(120),
  fileBase64: z.string().min(4),
});

export const idList = z.array(z.string().min(1)).max(500);

export const reason = z
  .string()
  .trim()
  .min(5, "Please give a reason of at least 5 characters");
