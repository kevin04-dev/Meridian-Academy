import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { cn } from "../../lib/utils";
import {
  EmptyState,
  ErrorState,
  TableSkeleton,
  type IllustrationKey,
} from "../ui";

export interface Column<T> {
  key: string;
  header: string;
  /** Renders the cell. Defaults to the raw value at `key`. */
  render?: (row: T) => ReactNode;
  className?: string;
  headerClassName?: string;
  align?: "left" | "right" | "center";
  /**
   * Enables click-to-sort on this column. Provide a value extractor when the
   * sortable value is not the raw field (e.g. a nested name or a date string).
   */
  sortValue?: (row: T) => string | number | null | undefined;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyMessage?: string;
  emptyAction?: ReactNode;
  /** Purpose-drawn illustration shown when there are no rows. */
  emptyIllustration?: IllustrationKey;
  onRowClick?: (row: T) => void;
  footer?: ReactNode;
  className?: string;
}

type SortDir = "asc" | "desc";

/** Compares two cell values, keeping blanks last regardless of direction. */
function compare(a: unknown, b: unknown): number {
  const aEmpty = a === null || a === undefined || a === "";
  const bEmpty = b === null || b === undefined || b === "";
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  emptyTitle = "No records found",
  emptyMessage,
  emptyAction,
  emptyIllustration = "results",
  onRowClick,
  footer,
  className,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const sortable = columns.some((c) => c.sortValue);

  // Sorting is client-side and only applied to the current page of rows, so it
  // never fights the server-side pagination the pages already implement.
  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;

    const get = col.sortValue;
    const next = [...rows].sort((a, b) => compare(get(a), get(b)));
    return sortDir === "asc" ? next : next.reverse();
  }, [rows, sortKey, sortDir, columns]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  // The skeleton mirrors count so the swap causes no shift.
  if (loading)
    return <TableSkeleton rows={6} columns={Math.min(columns.length, 6)} />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!rows.length)
    return (
      <EmptyState
        title={emptyTitle}
        message={emptyMessage}
        illustration={emptyIllustration}
        action={emptyAction}
      />
    );

  return (
    <div className={cn("overflow-hidden", className)}>
      {/* Momentum scrolling with a sticky header for long, wide tables. */}
      <div className="scroll-x">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((c) => {
                const isSorted = sortKey === c.key;
                const canSort = !!c.sortValue;
                return (
                  <th
                    key={c.key}
                    aria-sort={
                      isSorted
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : canSort
                          ? "none"
                          : undefined
                    }
                    className={cn(
                      c.align === "right" && "text-right",
                      c.align === "center" && "text-center",
                      c.headerClassName,
                    )}
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className={cn(
                          "group inline-flex items-center gap-1 rounded transition hover:text-ink",
                          c.align === "right" && "flex-row-reverse",
                          isSorted && "text-ink",
                        )}
                      >
                        {c.header}
                        {isSorted ? (
                          sortDir === "asc" ? (
                            <ArrowUp size={12} className="text-brand" />
                          ) : (
                            <ArrowDown size={12} className="text-brand" />
                          )
                        ) : (
                          <ChevronsUpDown
                            size={12}
                            className="text-ink-faint/60 transition group-hover:text-ink-faint"
                          />
                        )}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onRowClick(row);
                        }
                      }
                    : undefined
                }
                tabIndex={onRowClick ? 0 : undefined}
                role={onRowClick ? "button" : undefined}
                className={cn(
                  onRowClick &&
                    "group cursor-pointer focus-visible:bg-brand-tint focus-visible:outline-none",
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      c.align === "right" && "text-right",
                      c.align === "center" && "text-center",
                      c.className,
                    )}
                  >
                    {c.render
                      ? c.render(row)
                      : String((row as Record<string, unknown>)[c.key] ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer}
      {sortable && (
        <p className="sr-only" aria-live="polite">
          {sortKey
            ? `Sorted by ${columns.find((c) => c.key === sortKey)?.header} ${sortDir === "asc" ? "ascending" : "descending"}`
            : ""}
        </p>
      )}
    </div>
  );
}
