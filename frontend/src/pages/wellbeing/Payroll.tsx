import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CheckCircle2, FileText, Plus, Users } from "lucide-react";
import {
  apiGet,
  apiList,
  apiPost,
  apiDelete,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, titleCase } from "../../lib/utils";

export default function Payroll() {
  const [tab, setTab] = useState<"runs" | "structures" | "rules">("runs");
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [runOpen, setRunOpen] = useState(false);
  const [structureOpen, setStructureOpen] = useState(false);
  const [viewRun, setViewRun] = useState<string | null>(null);
  const [payRun, setPayRun] = useState<string | null>(null);
  const [approveRun, setApproveRun] = useState<string | null>(null);

  const { data: summary } = useQuery({
    queryKey: ["payroll", "summary"],
    queryFn: () => apiGet<any>("/payroll/summary"),
  });

  const approve = useMutation({
    mutationFn: (id: string) => apiPost(`/payroll/runs/${id}/approve`),
    onSuccess: () => {
      push("Payroll approved");
      setApproveRun(null);
      void queryClient.invalidateQueries({ queryKey: ["payroll"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not approve",
        "error",
      ),
  });

  const pay = useMutation({
    mutationFn: (id: string) => apiPost(`/payroll/runs/${id}/pay`),
    onSuccess: () => {
      push("Payroll marked paid and recorded as expenditure");
      setPayRun(null);
      void queryClient.invalidateQueries({ queryKey: ["payroll"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not mark paid",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Finance"
        title="Payroll"
        description="Salary structures, monthly runs and payslips using configurable statutory rules."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setRunOpen(true)}>
            New payroll run
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Staff with salary"
          value={summary?.staffWithStructures ?? 0}
          icon={Users}
        />
        <StatCard
          label="Payroll runs"
          value={summary?.payrollRuns ?? 0}
          icon={FileText}
          tone="brand"
        />
        <StatCard
          label="Latest net pay"
          value={formatCurrency(summary?.latestRun?.net ?? 0)}
          icon={Banknote}
          tone="gold"
          hint={
            summary?.latestRun
              ? `${summary.latestRun.period} · ${titleCase(summary.latestRun.status)}`
              : undefined
          }
        />
        <StatCard
          label="Latest gross"
          value={formatCurrency(summary?.latestRun?.gross ?? 0)}
          icon={Banknote}
          tone="info"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "runs", label: "Payroll runs" },
              { value: "structures", label: "Salary structures" },
              { value: "rules", label: "Statutory rules" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === "runs" && (
          <RunsTab
            onView={setViewRun}
            onApprove={setApproveRun}
            onPay={setPayRun}
          />
        )}
        {tab === "structures" && (
          <StructuresTab onCreate={() => setStructureOpen(true)} />
        )}
        {tab === "rules" && <RulesTab />}
      </Card>

      <RunDialog
        open={runOpen}
        onClose={() => setRunOpen(false)}
        onDone={() => {
          push("Payroll run created");
          void queryClient.invalidateQueries({ queryKey: ["payroll"] });
        }}
      />
      <StructureDialog
        open={structureOpen}
        onClose={() => setStructureOpen(false)}
        onDone={() => {
          push("Salary structure saved");
          void queryClient.invalidateQueries({ queryKey: ["payroll"] });
        }}
      />
      <RunDetail id={viewRun} onClose={() => setViewRun(null)} />

      <ConfirmDialog
        open={!!approveRun}
        onClose={() => setApproveRun(null)}
        onConfirm={() => approveRun && approve.mutate(approveRun)}
        loading={approve.isPending}
        title="Approve payroll"
        message="Approving locks the run for payment. Figures are computed from each staff member's salary structure and the configured statutory rules."
        confirmLabel="Approve"
        tone="primary"
      />
      <ConfirmDialog
        open={!!payRun}
        onClose={() => setPayRun(null)}
        onConfirm={() => payRun && pay.mutate(payRun)}
        loading={pay.isPending}
        title="Mark payroll as paid"
        message="This records the net payroll total as salary expenditure in the finance ledger."
        confirmLabel="Mark paid"
        tone="primary"
      />
    </div>
  );
}

function RunsTab({
  onView,
  onApprove,
  onPay,
}: {
  onView: (id: string) => void;
  onApprove: (id: string) => void;
  onPay: (id: string) => void;
}) {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["payroll", "runs", page],
    queryFn: () => apiList<any>(`/payroll/runs${qs({ page, pageSize: 20 })}`),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiDelete(`/payroll/runs/${id}`),
    onSuccess: () => {
      push("Draft run deleted");
      setDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["payroll"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not delete",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "period",
      header: "Period",
      render: (r) => (
        <span className="font-mono font-semibold">{r.period}</span>
      ),
    },
    {
      key: "staff",
      header: "Staff",
      align: "right",
      render: (r) => r._count.payslips,
    },
    {
      key: "grossTotal",
      header: "Gross",
      align: "right",
      render: (r) => formatCurrency(r.grossTotal),
    },
    {
      key: "deductionsTotal",
      header: "Deductions",
      align: "right",
      render: (r) => (
        <span className="text-danger">{formatCurrency(r.deductionsTotal)}</span>
      ),
    },
    {
      key: "netTotal",
      header: "Net",
      align: "right",
      render: (r) => (
        <span className="font-semibold">{formatCurrency(r.netTotal)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" onClick={() => onView(r.id)}>
            View
          </Button>
          {r.status === "DRAFT" && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onApprove(r.id)}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setDeleteId(r.id)}
              >
                Delete
              </Button>
            </>
          )}
          {r.status === "APPROVED" && (
            <Button size="sm" onClick={() => onPay(r.id)}>
              <CheckCircle2 size={13} /> Pay
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
        loading={isLoading}
        emptyTitle="No payroll runs"
        emptyMessage="Create a run to calculate salaries for a month."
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
      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteId && remove.mutate(deleteId)}
        loading={remove.isPending}
        title="Delete draft payroll"
        message="The draft and its payslips will be removed. This cannot be undone."
        confirmLabel="Delete"
      />
    </>
  );
}

function StructuresTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["payroll", "structures"],
    queryFn: () => apiGet<any[]>("/payroll/structures"),
  });

  return (
    <>
      <div className="flex justify-end border-b border-line p-3">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={onCreate}
        >
          Add salary structure
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.length ? (
        <EmptyState
          title="No salary structures"
          message="Add a salary structure for each staff member before running payroll."
          action={<Button onClick={onCreate}>Add structure</Button>}
        />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div>
                <p className="text-[13px] font-semibold">
                  {s.staff.firstName} {s.staff.lastName}
                </p>
                <p className="text-2xs text-ink-muted">
                  {s.staff.staffNumber} · {s.staff.jobTitle ?? "—"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[13px] font-semibold">
                  {formatCurrency(s.monthlyGross)}
                </p>
                <p className="text-2xs text-ink-muted">monthly gross</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RulesTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["payroll", "rules"],
    queryFn: () => apiGet<any>("/payroll/rules"),
  });

  if (isLoading || !data) return <LoadingSkeleton rows={5} />;

  return (
    <div className="space-y-4 p-4">
      <div className="rounded-lg border border-info/30 bg-info/5 p-3 text-xs leading-relaxed text-ink-muted">
        Rates below come from school settings, not from code. Update them in
        Settings when statutory rates change, then create the next payroll run.
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <RuleTile
          label="NSSF rate"
          value={`${(data.nssfRate * 100).toFixed(2)}%`}
        />
        <RuleTile
          label="NSSF ceiling"
          value={formatCurrency(data.nssfCeiling)}
        />
        <RuleTile
          label="SHIF rate"
          value={`${(data.shifRate * 100).toFixed(2)}%`}
        />
        <RuleTile
          label="Housing levy"
          value={`${(data.housingLevyRate * 100).toFixed(2)}%`}
        />
      </div>
      <div>
        <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
          PAYE bands (annual)
        </p>
        <table className="data-table">
          <thead>
            <tr>
              <th>Band</th>
              <th className="text-right">Rate</th>
            </tr>
          </thead>
          <tbody>
            {data.payeBands.map((b: any, i: number) => (
              <tr key={i}>
                <td>
                  {b.upTo >= 9_000_000
                    ? "Above"
                    : `Up to ${formatCurrency(b.upTo)}`}
                </td>
                <td className="text-right">{(b.rate * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-2xs text-ink-muted">
          Annual personal relief: {formatCurrency(data.personalRelief)}
        </p>
      </div>
    </div>
  );
}

function RuleTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}

function RunDetail({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["payroll", "run", id],
    queryFn: () => apiGet<any>(`/payroll/runs/${id}`),
    enabled: !!id,
  });

  return (
    <Modal
      open={!!id}
      onClose={onClose}
      title={data ? `Payroll ${data.period}` : "Payroll"}
      size="xl"
    >
      {isLoading || !data ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={data.status} />
            <Badge tone="neutral">{data.payslips.length} payslips</Badge>
            <Badge tone="gold">Net {formatCurrency(data.netTotal)}</Badge>
            {data.approvedBy && (
              <Badge tone="success">Approved by {data.approvedBy.name}</Badge>
            )}
          </div>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Staff</th>
                  <th className="text-right">Gross</th>
                  <th className="text-right">PAYE</th>
                  <th className="text-right">NSSF</th>
                  <th className="text-right">SHIF</th>
                  <th className="text-right">Levy</th>
                  <th className="text-right">Net</th>
                </tr>
              </thead>
              <tbody>
                {data.payslips.map((p: any) => (
                  <tr key={p.id}>
                    <td>
                      <p className="font-medium">
                        {p.staff.firstName} {p.staff.lastName}
                      </p>
                      <p className="text-2xs text-ink-muted">
                        {p.staff.staffNumber}
                      </p>
                    </td>
                    <td className="text-right">{formatCurrency(p.grossPay)}</td>
                    <td className="text-right">{formatCurrency(p.paye)}</td>
                    <td className="text-right">{formatCurrency(p.nssf)}</td>
                    <td className="text-right">{formatCurrency(p.shif)}</td>
                    <td className="text-right">
                      {formatCurrency(p.housingLevy)}
                    </td>
                    <td className="text-right font-semibold">
                      {formatCurrency(p.netPay)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-canvas/70 font-semibold">
                  <td>Total</td>
                  <td className="text-right">
                    {formatCurrency(data.grossTotal)}
                  </td>
                  <td colSpan={4} className="text-right text-danger">
                    {formatCurrency(data.deductionsTotal)} deductions
                  </td>
                  <td className="text-right">
                    {formatCurrency(data.netTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-2xs text-ink-muted">
            Computed from each staff member's salary structure and the statutory
            rates in settings.
          </p>
        </div>
      )}
    </Modal>
  );
}

function RunDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () => apiPost("/payroll/runs", { period }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not create the run",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create payroll run"
      description="Calculates each staff member's statutory deductions and net pay."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!/^\d{4}-\d{2}$/.test(period))
                return setError("Choose a month");
              save.mutate();
            }}
          >
            Create run
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Pay period" required hint="Format: YYYY-MM">
          <Input
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          />
        </Field>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function StructureDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    staffId: "",
    basicSalary: "",
    houseAllowance: "0",
    transportAllowance: "0",
    otherAllowances: "0",
    kraPin: "",
    bankName: "",
    bankAccount: "",
  });
  const [error, setError] = useState("");

  const { data: staff } = useQuery({
    queryKey: ["staff", "picker"],
    queryFn: () => apiList<any>(`/staff${qs({ pageSize: 200 })}`),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/payroll/structures", {
        staffId: form.staffId,
        basicSalary: Number(form.basicSalary),
        houseAllowance: Number(form.houseAllowance) || 0,
        transportAllowance: Number(form.transportAllowance) || 0,
        otherAllowances: Number(form.otherAllowances) || 0,
        kraPin: form.kraPin || undefined,
        bankName: form.bankName || undefined,
        bankAccount: form.bankAccount || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  const gross =
    (Number(form.basicSalary) || 0) +
    (Number(form.houseAllowance) || 0) +
    (Number(form.transportAllowance) || 0) +
    (Number(form.otherAllowances) || 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Salary structure"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!form.staffId) return setError("Select a staff member");
              if (!Number(form.basicSalary))
                return setError("Enter the basic salary");
              save.mutate();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Staff member" required>
          <Select
            value={form.staffId}
            onChange={(e) => setForm({ ...form, staffId: e.target.value })}
          >
            <option value="">Select…</option>
            {staff?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} — {s.staffNumber}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Basic salary (monthly)" required>
          <Input
            type="number"
            min={0}
            value={form.basicSalary}
            onChange={(e) => setForm({ ...form, basicSalary: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="House allowance">
            <Input
              type="number"
              min={0}
              value={form.houseAllowance}
              onChange={(e) =>
                setForm({ ...form, houseAllowance: e.target.value })
              }
            />
          </Field>
          <Field label="Transport allowance">
            <Input
              type="number"
              min={0}
              value={form.transportAllowance}
              onChange={(e) =>
                setForm({ ...form, transportAllowance: e.target.value })
              }
            />
          </Field>
          <Field label="Other allowances">
            <Input
              type="number"
              min={0}
              value={form.otherAllowances}
              onChange={(e) =>
                setForm({ ...form, otherAllowances: e.target.value })
              }
            />
          </Field>
        </div>
        <div className="flex justify-between rounded-lg bg-canvas/70 px-3 py-2 text-[13px]">
          <span className="text-ink-muted">Monthly gross</span>
          <span className="font-bold">{formatCurrency(gross)}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="KRA PIN">
            <Input
              value={form.kraPin}
              onChange={(e) => setForm({ ...form, kraPin: e.target.value })}
            />
          </Field>
          <Field label="Bank name">
            <Input
              value={form.bankName}
              onChange={(e) => setForm({ ...form, bankName: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Bank account">
          <Input
            value={form.bankAccount}
            onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
          />
        </Field>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
