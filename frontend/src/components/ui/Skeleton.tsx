import { cn } from "../../lib/utils";

/**
 * Skeleton primitives. Compose these into page-specific shapes so the loading
 * state mirrors the real layout and the swap to content causes no layout shift.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function SkeletonText({
  lines = 3,
  className,
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          className={cn("h-3", i === lines - 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}

export function SkeletonCircle({ size = 32 }: { size?: number }) {
  return <Skeleton className="rounded-full" />;
}

/** Table skeleton matching the real column widths of a data table. */
export function TableSkeleton({
  rows = 6,
  columns = 5,
  showHeader = true,
}: {
  rows?: number;
  columns?: number;
  showHeader?: boolean;
}) {
  return (
    <div aria-busy="true" aria-label="Loading table">
      {showHeader && (
        <div className="flex items-center gap-4 border-b border-line bg-canvas/60 px-4 py-2.5">
          {Array.from({ length: columns }).map((_, i) => (
            <Skeleton
              key={i}
              className={cn("h-2.5", i === 0 ? "w-32" : "w-20")}
            />
          ))}
        </div>
      )}
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="flex items-center gap-4 border-b border-line/70 px-4 py-3.5"
        >
          {Array.from({ length: columns }).map((_, c) => (
            <div
              key={c}
              className={cn(
                "flex items-center gap-2.5",
                c === 0 ? "flex-1" : "w-20",
              )}
            >
              {c === 0 && (
                <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
              )}
              <Skeleton className={cn("h-3", c === 0 ? "w-40" : "w-full")} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Stat card skeleton matching StatCard's internal layout. */
export function StatCardSkeleton() {
  return (
    <div className="card p-4" aria-busy="true">
      <div className="flex items-start justify-between">
        <Skeleton className="h-2.5 w-24" />
        <Skeleton className="h-8 w-8 rounded-lg" />
      </div>
      <Skeleton className="mt-3 h-7 w-20" />
      <Skeleton className="mt-2.5 h-2.5 w-28" />
    </div>
  );
}

export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <StatCardSkeleton key={i} />
      ))}
    </div>
  );
}

/** Chart skeleton with axis lines and bar placeholders. */
export function ChartSkeleton({ height = 260 }: { height?: number }) {
  return (
    <div className="card" aria-busy="true">
      <div className="border-b border-line px-4 py-3.5">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="mt-2 h-2.5 w-56" />
      </div>
      <div className="p-4" style={{ height }}>
        <div className="flex h-full items-end gap-3">
          {[45, 70, 55, 85, 60, 75, 50].map((h, i) => (
            <Skeleton key={i} className="flex-1 rounded-t-md" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** List skeleton: avatar plus two text lines per row. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-line/70 px-4 py-3 last:border-0"
        >
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-2.5 w-1/2" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** Detail panel skeleton: title, meta row, body paragraphs. */
export function DetailSkeleton() {
  return (
    <div className="space-y-4 p-4" aria-busy="true">
      <Skeleton className="h-5 w-48" />
      <div className="flex gap-2">
        <Skeleton className="h-5 w-16 rounded-full" />
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
      <SkeletonText lines={4} />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    </div>
  );
}

/** Card grid skeleton for catalogue-style pages. */
export function CardGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      aria-busy="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-line p-3.5">
          <Skeleton className="mb-3 h-24 w-full rounded-lg" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="mt-2 h-2.5 w-1/2" />
          <div className="mt-3 flex gap-1.5">
            <Skeleton className="h-4 w-16 rounded-full" />
            <Skeleton className="h-4 w-12 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
