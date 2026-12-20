import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() ?? "")
    .join("");
}

export function formatDate(
  value?: string | Date | null,
  opts?: Intl.DateTimeFormatOptions,
): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(
    "en-GB",
    opts ?? { day: "2-digit", month: "short", year: "numeric" },
  );
}

export function formatDateTime(value?: string | Date | null): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeTime(value?: string | Date | null): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  const diff = Date.now() - d.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(d);
}

export function formatCurrency(
  amount?: number | null,
  currency = "KES",
): string {
  if (amount === null || amount === undefined) return "—";
  return `${currency} ${amount.toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function formatNumber(value?: number | null): string {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("en-KE");
}

export function formatPercent(value?: number | null, digits = 1): string {
  if (value === null || value === undefined) return "—";
  return `${value.toFixed(digits)}%`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Maps a domain status to a badge style. */
export function statusTone(
  status: string,
): "success" | "warning" | "danger" | "info" | "neutral" | "gold" | "brand" {
  const s = status.toUpperCase();
  if (
    [
      "ACTIVE",
      "PRESENT",
      "APPROVED",
      "PUBLISHED",
      "COMPLETED",
      "RETURNED",
      "AVAILABLE",
      "SELECTED",
      "RESOLVED",
      "PLAYED",
      "CONFIRMED",
      "VERIFIED",
    ].includes(s)
  )
    return "success";
  if (
    [
      "PENDING",
      "SUBMITTED",
      "IN_REVIEW",
      "UNDER_REVIEW",
      "IN_PROGRESS",
      "AWAITING_REVIEW",
      "MARKING",
      "SCHEDULED",
      "WAITING",
      "READY",
      "SHORTLISTED",
      "INITIAL_REVIEW",
      "ASSESSMENT",
      "ON_LEAVE",
      "CHANGES_REQUESTED",
      "AWAITING_ACTION",
      "FOLLOW_UP",
    ].includes(s)
  )
    return "warning";
  if (
    [
      "OVERDUE",
      "REJECTED",
      "ABSENT",
      "LOST",
      "DAMAGED",
      "UNSUCCESSFUL",
      "CRITICAL",
      "SERIOUS",
      "SUSPENDED",
      "TERMINATED",
      "REVERSED",
      "WITHDRAWN",
    ].includes(s)
  )
    return "danger";
  if (
    [
      "ON_LOAN",
      "ISSUED",
      "INTERVIEW_SCHEDULED",
      "ASSIGNED",
      "ACCEPTED",
      "OPEN",
      "DRAFT",
    ].includes(s)
  )
    return "info";
  if (["LATE", "EXCUSED", "MODERATE", "MINOR"].includes(s)) return "gold";
  return "neutral";
}

export function dayName(day: number): string {
  return (
    [
      "",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ][day] ?? ""
  );
}

export function dayShort(day: number): string {
  return ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][day] ?? "";
}
