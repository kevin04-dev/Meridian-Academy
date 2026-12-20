import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
} from "lucide-react";
import { apiGet, downloadFile, qs } from "../../services/api";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  PageHeader,
  SearchInput,
  Select,
} from "../../components/ui";
import { formatDate, titleCase } from "../../lib/utils";

interface ReportDef {
  key: string;
  group: string;
  label: string;
}

export default function ReportsHub() {
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));

  const { data: catalogue, isLoading } = useQuery({
    queryKey: ["reports", "catalogue"],
    queryFn: () => apiGet<ReportDef[]>("/reports/extended/catalogue"),
  });

  const report = selected ? catalogue?.find((r) => r.key === selected) : null;
  const isExtended = useMemo(
    () =>
      new Set([
        "admissions",
        "mpesa",
        "invoices",
        "arrears",
        "expenditure",
        "health",
        "transport",
        "boarding",
        "inventory",
        "procurement",
        "payroll",
        "visitors",
        "complaints",
        "alumni",
      ]),
    [],
  );

  const path = selected
    ? isExtended.has(selected)
      ? `/reports/extended/${selected}`
      : `/reports/${selected}`
    : "";
  const query = qs({
    from: from || undefined,
    to: to || undefined,
    period: selected === "payroll" ? period : undefined,
  });

  const { data, isLoading: loadingData } = useQuery({
    queryKey: ["reports", "run", selected, from, to, period],
    queryFn: () => apiGet<any>(`${path}${query}`),
    enabled: !!selected && (selected !== "payroll" || !!period),
  });

  const groups = useMemo(() => {
    const filtered = (catalogue ?? []).filter((r) =>
      `${r.label} ${r.group}`.toLowerCase().includes(search.toLowerCase()),
    );
    return [...new Set(filtered.map((r) => r.group))].map((group) => ({
      group,
      items: filtered.filter((r) => r.group === group),
    }));
  }, [catalogue, search]);

  const extension = isExtended.has(selected ?? "") ? "" : "";
  const downloadPath = (format: string) =>
    isExtended.has(selected ?? "")
      ? `${path}${qs({
          from: from || undefined,
          to: to || undefined,
          period: selected === "payroll" ? period : undefined,
          format,
        })}`
      : `${path}${qs({ from: from || undefined, to: to || undefined, format: "csv" })}`;

  const columns: Column<Record<string, unknown>>[] = data?.rows?.length
    ? Object.keys(data.rows[0]).map((key) => ({
        key,
        header: titleCase(key.replace(/([A-Z])/g, " $1")),
        render: (row) => {
          const value = row[key];
          if (value === null || value === undefined || value === "") return "—";
          if (typeof value === "boolean") return value ? "Yes" : "No";
          if (typeof value === "number") return value.toLocaleString("en-KE");
          return String(value);
        },
      }))
    : [];

  return (
    <div>
      <PageHeader
        breadcrumb="Insights"
        title="Reports"
        description="Generate, preview, print and export school reports. Exports respect your permissions."
      />

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="h-fit">
          <div className="border-b border-line p-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Find a report…"
            />
          </div>
          {isLoading ? (
            <LoadingSkeleton rows={8} />
          ) : (
            <nav className="max-h-[70vh] overflow-y-auto p-2">
              {groups.map((g) => (
                <div key={g.group} className="mb-3">
                  <p className="px-2 pb-1 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                    {g.group}
                  </p>
                  {g.items.map((r) => (
                    <button
                      key={r.key}
                      onClick={() => setSelected(r.key)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition ${
                        selected === r.key
                          ? "bg-brand-soft font-semibold text-brand"
                          : "text-ink-muted hover:bg-brand-tint hover:text-ink"
                      }`}
                    >
                      <FileText size={14} className="shrink-0" />
                      <span className="truncate">{r.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </nav>
          )}
        </Card>

        <Card>
          {!report ? (
            <EmptyState
              title="Choose a report"
              message="Select a report on the left to preview it, then print or export."
              illustration="data"
            />
          ) : (
            <>
              <CardHeader
                title={report.label}
                description={`${report.group} report`}
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Download size={14} />}
                      onClick={() =>
                        void downloadFile(
                          downloadPath("csv"),
                          `${report.key}-${new Date().toISOString().slice(0, 10)}.csv`,
                        )
                      }
                    >
                      CSV
                    </Button>
                    {isExtended.has(report.key) && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<FileSpreadsheet size={14} />}
                        onClick={() =>
                          void downloadFile(
                            downloadPath("xlsx"),
                            `${report.key}-${new Date().toISOString().slice(0, 10)}.xls`,
                          )
                        }
                      >
                        Excel
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Printer size={14} />}
                      onClick={() => window.print()}
                    >
                      Print
                    </Button>
                  </div>
                }
              />

              <div className="grid gap-3 border-b border-line p-3 sm:grid-cols-2">
                {report.key === "payroll" ? (
                  <Field label="Pay period">
                    <Input
                      type="month"
                      value={period}
                      onChange={(e) => setPeriod(e.target.value)}
                    />
                  </Field>
                ) : (
                  <>
                    <Field label="From" hint="Used by date-ranged reports.">
                      <Input
                        type="date"
                        value={from}
                        onChange={(e) => setFrom(e.target.value)}
                      />
                    </Field>
                    <Field label="To">
                      <Input
                        type="date"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                      />
                    </Field>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <p className="text-xs text-ink-muted">
                  {loadingData ? "Generating…" : `${data?.count ?? 0} row(s)`}
                </p>
                {data?.generatedAt && (
                  <Badge tone="neutral">
                    Generated {formatDate(data.generatedAt)}
                  </Badge>
                )}
              </div>

              {loadingData ? (
                <LoadingSkeleton rows={8} />
              ) : (
                <DataTable
                  columns={columns}
                  rows={data?.rows ?? []}
                  rowKey={(row) =>
                    String(
                      row.id ??
                        row.reference ??
                        row.invoiceNumber ??
                        JSON.stringify(row).slice(0, 40),
                    )
                  }
                  emptyTitle="No data for this period"
                  emptyMessage="Adjust the date range or check that records exist."
                />
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
