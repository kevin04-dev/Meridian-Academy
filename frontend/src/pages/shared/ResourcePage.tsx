import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { apiList, qs } from "../../services/api";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Button,
  Card,
  PageHeader,
  Pagination,
  SearchInput,
} from "../../components/ui";

interface ResourcePageProps<T> {
  breadcrumb: string;
  title: string;
  description: string;
  endpoint: string;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  filters?: ReactNode;
  actions?: ReactNode;
  createLabel?: string;
  onCreate?: () => void;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  emptyMessage?: string;
  pageSize?: number;
  /** Set false for endpoints that return a plain array rather than a paginated envelope. */
  paginated?: boolean;
  extraQuery?: Record<string, string | number | undefined>;
}

/**
 * Generic list page used by the simpler management modules. It handles search,
 * pagination, loading, error and empty states consistently.
 */
export function ResourcePage<T>({
  breadcrumb,
  title,
  description,
  endpoint,
  columns,
  rowKey,
  searchPlaceholder = "Search…",
  filters,
  actions,
  createLabel,
  onCreate,
  onRowClick,
  emptyTitle,
  emptyMessage,
  pageSize = 20,
  paginated = true,
  extraQuery,
}: ResourcePageProps<T>) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [endpoint, page, search, extraQuery],
    queryFn: async () => {
      if (!paginated) {
        const rows = await apiList<T>(`${endpoint}${qs({ ...extraQuery })}`);
        return {
          data: rows as unknown as T[],
          meta: {
            total: (rows as unknown as T[]).length,
            page: 1,
            pageSize: 999,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
        };
      }
      return apiList<T>(
        `${endpoint}${qs({ page, pageSize, search, ...extraQuery })}`,
      );
    },
  });

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={title}
        description={description}
        actions={
          <>
            {actions}
            {onCreate && createLabel && (
              <Button icon={<Plus size={16} />} onClick={onCreate}>
                {createLabel}
              </Button>
            )}
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className="w-full sm:w-64"
          />
          {filters}
          <span className="ml-auto text-2xs text-ink-muted">
            {data
              ? `${data.meta.total} record${data.meta.total === 1 ? "" : "s"}`
              : ""}
          </span>
        </div>

        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={rowKey}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          onRowClick={onRowClick}
          emptyTitle={emptyTitle ?? "No records found"}
          emptyMessage={
            emptyMessage ??
            (search ? "Try a different search term." : undefined)
          }
          footer={
            paginated && data && data.meta.totalPages > 1 ? (
              <Pagination
                page={data.meta.page}
                totalPages={data.meta.totalPages}
                total={data.meta.total}
                pageSize={data.meta.pageSize}
                onPage={setPage}
              />
            ) : undefined
          }
        />
      </Card>
    </div>
  );
}
