import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, TrendingUp, Wallet } from "lucide-react";
import { apiGet, apiList, downloadCsv, qs } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import {
  AreaTrend,
  BarSeries,
  ChartCard,
  DonutChart,
} from "../../components/data/Charts";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  PageHeader,
  Pagination,
  SearchInput,
  StatusBadge,
  Tabs,
} from "../../components/ui";
import {
  formatCurrency,
  formatDate,
  formatNumber,
  titleCase,
} from "../../lib/utils";

type Tab = "balances" | "payments" | "arrears";

export default function Finance() {
  const [tab, setTab] = useState<Tab>("balances");

  const { data: summary } = useQuery({
    queryKey: ["finance", "summary"],
    queryFn: () => apiGet<any>("/finance/summary"),
  });

  const { data: analytics } = useQuery({
    queryKey: ["finance", "analytics"],
    queryFn: () => apiGet<any>("/finance/analytics"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Finance"
        title="Finance overview"
        description="Fee structures, payments, balances and collection trends."
        actions={
          <Button
            variant="secondary"
            icon={<Download size={15} />}
            onClick={() =>
              void downloadCsv("/reports/fees?format=csv", "fees.csv")
            }
          >
            Export
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Total billed"
          value={formatCurrency(summary?.totalBilled)}
          icon={Wallet}
        />
        <StatCard
          label="Collected"
          value={formatCurrency(summary?.totalCollected)}
          icon={Wallet}
          tone="success"
        />
        <StatCard
          label="Outstanding"
          value={formatCurrency(summary?.totalOutstanding)}
          icon={Wallet}
          tone="danger"
        />
        <StatCard
          label="Expenditure"
          value={formatCurrency(summary?.totalExpenditure)}
          icon={TrendingUp}
          tone="warning"
        />
      </StatGrid>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {summary?.collectionTrend?.length > 0 && (
          <ChartCard
            title="Collection trend"
            description="Payments received per month"
          >
            <AreaTrend
              data={summary.collectionTrend}
              xKey="month"
              series={[{ key: "amount", name: "Collected" }]}
            />
          </ChartCard>
        )}
        {analytics?.collectionTrend?.length > 0 && (
          <ChartCard
            title="Income vs expenditure"
            description="Monthly comparison"
            empty={analytics.collectionTrend.length < 2}
          >
            <BarSeries
              data={analytics.collectionTrend}
              xKey="month"
              series={[
                { key: "collected", name: "Collected" },
                { key: "spent", name: "Spent" },
              ]}
            />
          </ChartCard>
        )}
      </div>

      {analytics?.byMethod?.length > 0 && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <ChartCard
            title="Collections by method"
            description="All confirmed payments"
            autoHeight
          >
            <DonutChart
              size={180}
              data={analytics.byMethod.map((m: any) => ({
                name: titleCase(m.method),
                value: m.amount,
              }))}
            />
          </ChartCard>
          <ChartCard
            title="Expenditure by category"
            description="Recorded spending"
            autoHeight
          >
            <DonutChart
              size={180}
              data={analytics.byExpenditureCategory.map((m: any) => ({
                name: titleCase(m.category),
                value: m.amount,
              }))}
            />
          </ChartCard>
        </div>
      )}

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "balances", label: "Student balances" },
              { value: "payments", label: "Payments" },
              { value: "arrears", label: "Arrears" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "balances" && <BalancesTab />}
        {tab === "payments" && <PaymentsTab />}
        {tab === "arrears" && <ArrearsTab />}
      </Card>
    </div>
  );
}

function BalancesTab() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["finance", "balances", page, search],
    queryFn: () =>
      apiList<any>(
        `/finance/student-fees${qs({ page, pageSize: 20, search })}`,
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "student",
      header: "Student",
      render: (a) => (
        <div>
          <p className="font-semibold text-ink">
            {a.student.firstName} {a.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {a.student.admissionNumber} · {a.student.class?.name ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "totalBilled",
      header: "Billed",
      align: "right",
      render: (a) => formatCurrency(a.totalBilled),
    },
    {
      key: "totalPaid",
      header: "Paid",
      align: "right",
      render: (a) => (
        <span className="text-success">{formatCurrency(a.totalPaid)}</span>
      ),
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      render: (a) => (
        <span
          className={
            a.balance > 0
              ? "font-semibold text-danger"
              : "font-semibold text-success"
          }
        >
          {formatCurrency(a.balance)}
        </span>
      ),
    },
  ];

  return (
    <>
      <div className="border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search student…"
          className="w-full sm:w-64"
        />
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No fee accounts"
        footer={
          data && (
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          )
        }
      />
    </>
  );
}

function PaymentsTab() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["finance", "payments", page, search, method],
    queryFn: () =>
      apiList<any>(
        `/finance/payments${qs({ page, pageSize: 20, search, method })}`,
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "reference",
      header: "Reference",
      render: (p) => <span className="font-mono text-xs">{p.reference}</span>,
    },
    {
      key: "student",
      header: "Student",
      render: (p) => `${p.student.firstName} ${p.student.lastName}`,
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (p) => (
        <span className="font-semibold">{formatCurrency(p.amount)}</span>
      ),
    },
    {
      key: "method",
      header: "Method",
      render: (p) => <Badge tone="neutral">{p.method.replace("_", " ")}</Badge>,
    },
    {
      key: "paidAt",
      header: "Date",
      render: (p) => <span className="text-xs">{formatDate(p.paidAt)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <StatusBadge status={p.status} />,
    },
    {
      key: "receipt",
      header: "Receipt",
      render: (p) =>
        p.receipt ? (
          <span className="font-mono text-2xs">{p.receipt.receiptNumber}</span>
        ) : (
          "—"
        ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search reference or student…"
          className="w-full sm:w-64"
        />
        <select
          value={method}
          onChange={(e) => {
            setMethod(e.target.value);
            setPage(1);
          }}
          className="field-input w-full sm:w-44"
        >
          <option value="">All methods</option>
          {[
            "CASH",
            "BANK_TRANSFER",
            "MOBILE_MONEY",
            "CHEQUE",
            "CARD",
            "OTHER",
          ].map((m) => (
            <option key={m} value={m}>
              {titleCase(m)}
            </option>
          ))}
        </select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(p) => p.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No payments recorded"
        footer={
          data && (
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          )
        }
      />
    </>
  );
}

function ArrearsTab() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ["finance", "arrears", page],
    queryFn: () =>
      apiList<any>(`/finance/arrears${qs({ page, pageSize: 20 })}`),
  });

  return (
    <>
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <p className="text-xs text-ink-muted">
          Total arrears:{" "}
          <span className="font-semibold text-danger">
            {formatCurrency(data?.meta?.totalArrears ?? 0)}
          </span>
        </p>
        <p className="text-2xs text-ink-faint">
          {formatNumber(data?.meta?.total ?? 0)} students
        </p>
      </div>
      <DataTable
        columns={[
          {
            key: "student",
            header: "Student",
            render: (a) => (
              <div>
                <p className="font-semibold">
                  {a.student.firstName} {a.student.lastName}
                </p>
                <p className="text-2xs text-ink-muted">
                  {a.student.admissionNumber} · {a.student.class?.name ?? "—"}
                </p>
              </div>
            ),
          },
          {
            key: "guardian",
            header: "Guardian",
            render: (a) => (
              <div>
                <p className="text-[13px]">
                  {a.student.guardians?.[0]?.name ?? "—"}
                </p>
                <p className="text-2xs text-ink-muted">
                  {a.student.guardians?.[0]?.phone ?? ""}
                </p>
              </div>
            ),
          },
          {
            key: "balance",
            header: "Balance",
            align: "right",
            render: (a) => (
              <span className="font-semibold text-danger">
                {formatCurrency(a.balance)}
              </span>
            ),
          },
        ]}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        emptyTitle="No arrears"
        emptyMessage="Every student account is settled."
        footer={
          data && (
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          )
        }
      />
    </>
  );
}
