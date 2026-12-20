import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus, TrendingUp } from "lucide-react";
import { cn } from "../../lib/utils";

export interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  /** Optional supporting line, e.g. "of 1,284 students". */
  hint?: string;
  trend?: { value: number; label?: string };
  tone?:
    | "brand"
    | "gold"
    | "info"
    | "success"
    | "warning"
    | "danger"
    | "neutral";
  onClick?: () => void;
  /** Renders the larger hero tile used at the top of a dashboard. */
  hero?: boolean;
  /** Optional sparkline values rendered behind the hero value. */
  spark?: number[];
}

const toneStyles = {
  brand: "bg-brand-soft text-brand",
  gold: "bg-gold-soft text-gold-deep",
  info: "bg-info/10 text-info",
  success: "bg-success/10 text-success",
  warning: "bg-warning/12 text-[#9A6B0F]",
  danger: "bg-danger/10 text-danger",
  neutral: "bg-canvas text-ink-faint",
};

/**
 * Counts a numeric value up on mount. Non-numeric strings (percentages with
 * units, "Not marked", currency with prefixes) are animated by isolating the
 * digits inside them so labels like "94.6%" still feel alive.
 */
function useCountUp(value: string | number, duration = 700) {
  const [display, setDisplay] = useState(String(value));

  useEffect(() => {
    const raw = String(value);
    const match = raw.match(/-?[\d,]+(\.\d+)?/);
    if (!match) {
      setDisplay(raw);
      return;
    }

    const numeric = Number(match[0].replace(/,/g, ""));
    if (!Number.isFinite(numeric) || numeric === 0) {
      setDisplay(raw);
      return;
    }

    const decimals = (match[0].split(".")[1] ?? "").length;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      // easeOutCubic keeps the count snappy at the start, gentle at the end
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = numeric * eased;
      const formatted = current.toLocaleString("en-KE", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      setDisplay(raw.replace(match[0], formatted));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return display;
}

function Sparkline({
  points,
  className,
}: {
  points: number[];
  className?: string;
}) {
  if (points.length < 2) return null;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = max - min || 1;
  const w = 120;
  const h = 36;
  const step = w / (points.length - 1);
  const path = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"} ${i * step} ${h - ((p - min) / range) * h}`,
    )
    .join(" ");
  const area = `${path} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={className}
      preserveAspectRatio="none"
      aria-hidden
    >
      <path d={area} fill="url(#sparkFill)" opacity={0.25} />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
      />
      <defs>
        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  trend,
  tone = "brand",
  onClick,
  hero = false,
  spark,
}: StatCardProps) {
  const displayValue = useCountUp(value);

  const TrendIcon = !trend
    ? null
    : trend.value > 0
      ? ArrowUpRight
      : trend.value < 0
        ? ArrowDownRight
        : Minus;

  // ---- Hero tile ----------------------------------------------------------
  if (hero) {
    return (
      <div className="tile-hero flex h-full flex-col justify-between">
        <div className="relative z-10 flex items-start justify-between">
          <span className="text-2xs font-semibold uppercase tracking-wider text-white/70">
            {label}
          </span>
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/15 text-gold ring-1 ring-white/10">
            <Icon size={17} />
          </span>
        </div>

        <div className="relative z-10 mt-4">
          <p className="nums text-4xl font-bold leading-none tracking-tight">
            {displayValue}
          </p>
          <div className="mt-2 flex items-center gap-2">
            {trend && TrendIcon && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-white/15 px-1.5 py-0.5 text-2xs font-semibold">
                <TrendIcon size={12} />
                {Math.abs(trend.value)}%
              </span>
            )}
            {hint && (
              <span className="truncate text-2xs text-white/65">{hint}</span>
            )}
          </div>
        </div>

        {spark && spark.length > 1 && (
          <Sparkline
            points={spark}
            className="relative z-10 mt-3 h-9 w-full text-gold"
          />
        )}
      </div>
    );
  }

  // ---- Standard tile ------------------------------------------------------
  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-wide text-ink-muted">
          {label}
        </span>
        <span
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-transform duration-200 group-hover:scale-110",
            toneStyles[tone],
          )}
        >
          <Icon size={16} />
        </span>
      </div>
      <div className="nums mt-2.5 text-2xl font-bold leading-none tracking-tight text-ink">
        {displayValue}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        {trend && TrendIcon && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-2xs font-semibold",
              trend.value > 0
                ? "text-success"
                : trend.value < 0
                  ? "text-danger"
                  : "text-ink-faint",
            )}
          >
            <TrendIcon size={12} />
            {Math.abs(trend.value)}%
          </span>
        )}
        {hint && (
          <span className="truncate text-2xs text-ink-muted">{hint}</span>
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        onClick={onClick}
        className="card-interactive group w-full p-4 text-left"
      >
        {content}
      </button>
    );
  }

  return <div className="card group p-4">{content}</div>;
}

export function StatGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "stagger grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Compact trend strip used inside cards when a full chart is overkill. */
export function TrendPill({ value, label }: { value: number; label: string }) {
  const positive = value >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold",
        positive ? "bg-success/10 text-success" : "bg-danger/10 text-danger",
      )}
    >
      <TrendingUp size={11} className={positive ? "" : "rotate-180"} />
      {Math.abs(value)}% {label}
    </span>
  );
}
