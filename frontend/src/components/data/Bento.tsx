import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/**
 * Bento grid: a 12-column layout that collapses gracefully.
 * Children declare their span with the `span` prop instead of bespoke classes.
 */
export function Bento({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:gap-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

type Span = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;

const spanClass: Record<Span, string> = {
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  12: "lg:col-span-12",
};

export function BentoItem({
  span = 6,
  children,
  className,
}: {
  span?: Span;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", spanClass[span], className)}>{children}</div>
  );
}

/**
 * A tile with a coloured icon header — used for the compact statistic rows
 * that sit beneath the hero on the dashboard.
 */
export function MetricTile({
  label,
  value,
  icon,
  tone = "brand",
  hint,
  onClick,
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
  tone?: "brand" | "gold" | "info" | "success" | "warning" | "danger";
  hint?: string;
  onClick?: () => void;
}) {
  const tones = {
    brand: "bg-brand-soft text-brand",
    gold: "bg-gold-soft text-gold-deep",
    info: "bg-info/10 text-info",
    success: "bg-success/10 text-success",
    warning: "bg-warning/12 text-[#9A6B0F]",
    danger: "bg-danger/10 text-danger",
  };

  const Wrapper = onClick ? "button" : "div";

  return (
    <Wrapper
      onClick={onClick}
      className={cn(
        "group flex w-full flex-col gap-2 rounded-card border border-line bg-surface p-3.5 text-left shadow-card transition",
        onClick &&
          "hover:-translate-y-0.5 hover:border-brand/25 hover:shadow-lift",
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="text-2xs font-semibold uppercase leading-snug tracking-wide text-ink-muted">
          {label}
        </span>
        <span
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-transform group-hover:scale-110",
            tones[tone],
          )}
        >
          {icon}
        </span>
      </span>
      <span className="min-w-0">
        <span className="nums block truncate text-xl font-bold leading-tight text-ink">
          {value}
        </span>
        {hint && (
          <span className="mt-0.5 block truncate text-2xs text-ink-faint">
            {hint}
          </span>
        )}
      </span>
    </Wrapper>
  );
}
