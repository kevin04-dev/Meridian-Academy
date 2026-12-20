import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { apiGet, qs } from "../../services/api";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  SearchInput,
} from "../../components/ui";
import { titleCase } from "../../lib/utils";

interface Hit {
  id: string;
  title: string;
  subtitle?: string;
  href: string;
}

/**
 * Global search across every module the signed-in user is permitted to see.
 * The server decides which groups are returned, so this page never exposes
 * records the user could not otherwise open.
 */
export default function GlobalSearchPage() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["search", search],
    queryFn: () =>
      apiGet<{ groups: Record<string, Hit[]>; total: number }>(
        `/search${qs({ q: search, limit: 8 })}`,
      ),
    enabled: search.trim().length > 1,
  });

  const groups = Object.entries(data?.groups ?? {}).filter(
    ([, hits]) => hits.length,
  );

  return (
    <div>
      <PageHeader
        breadcrumb="Workspace"
        title="Search"
        description="Find students, parents, staff, classes, payments, invoices, admissions and documents you have access to."
      />

      <Card className="mb-4">
        <div className="p-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search across the school…"
          />
        </div>
      </Card>

      {search.trim().length <= 1 ? (
        <Card>
          <EmptyState
            title="Start typing"
            message="Enter at least two characters. Try a name, admission number, invoice or phone number."
            illustration="results"
          />
        </Card>
      ) : isLoading ? (
        <Card>
          <LoadingSkeleton rows={5} />
        </Card>
      ) : error ? (
        <Card>
          <ErrorState
            message={(error as Error).message}
            onRetry={() => void refetch()}
          />
        </Card>
      ) : !groups.length ? (
        <Card>
          <EmptyState
            title="No matches"
            message={`Nothing found for “${search}”. Check the spelling or try another term.`}
            illustration="results"
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {groups.map(([group, hits]) => (
            <Card key={group}>
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h3 className="text-sm font-semibold">{titleCase(group)}</h3>
                <Badge tone="neutral">{hits.length}</Badge>
              </div>
              <ul className="divide-y divide-line/70">
                {hits.map((h) => (
                  <li key={h.id}>
                    <Link
                      to={h.href}
                      className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-brand-tint/50"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                        <Search size={14} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium">
                          {h.title}
                        </span>
                        {h.subtitle && (
                          <span className="block truncate text-2xs text-ink-muted">
                            {h.subtitle}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
