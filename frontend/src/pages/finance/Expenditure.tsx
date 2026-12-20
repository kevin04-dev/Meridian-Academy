import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, TrendingDown } from "lucide-react";
import {
  apiGet,
  apiList,
  apiPost,
  downloadFile,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, titleCase } from "../../lib/utils";

const CATEGORIES = [
  "SALARIES",
  "UTILITIES",
  "MAINTENANCE",
  "SUPPLIES",
  "TRANSPORT",
  "CAPITAL",
  "EVENTS",
  "OTHER",
];

export default function Expenditure() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["expenditure", page, category],
    queryFn: () =>
      apiList<any>(
        `/finance/expenditure${qs({ page, pageSize: 20, category })}`,
      ),
  });

  const { data: budgets } = useQuery({
    queryKey: ["budgets"],
    queryFn: () => apiGet<any[]>("/finance/budgets"),
  });

  const columns: Column<any>[] = [
    {
      key: "spentAt",
      header: "Date",
      render: (e) => <span className="text-xs">{formatDate(e.spentAt)}</span>,
    },
    { key: "description", header: "Description", render: (e) => e.description },
    {
      key: "category",
      header: "Category",
      render: (e) => <Badge tone="neutral">{titleCase(e.category)}</Badge>,
    },
    { key: "payee", header: "Payee", render: (e) => e.payee ?? "—" },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (e) => (
        <span className="font-semibold text-danger">
          {formatCurrency(e.amount)}
        </span>
      ),
    },
    {
      key: "recordedBy",
      header: "Recorded by",
      render: (e) => (
        <span className="text-xs text-ink-muted">
          {e.recordedBy?.name ?? "—"}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Finance"
        title="Expenditure & budgets"
        description="Track school spending against approved budgets."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              onClick={() =>
                void downloadFile(
                  "/reports/expenditure?format=csv",
                  "expenditure.csv",
                )
              }
            >
              Export
            </Button>
            <Button variant="secondary" onClick={() => setBudgetOpen(true)}>
              New budget
            </Button>
            <Button
              icon={<Plus size={15} />}
              onClick={() => setCreateOpen(true)}
            >
              Record expense
            </Button>
          </>
        }
      />

      <StatGrid>
        <StatCard
          label="Total expenditure"
          value={formatCurrency(data?.meta?.totalAmount ?? 0)}
          icon={TrendingDown}
          tone="danger"
        />
        <StatCard
          label="Budgets"
          value={budgets?.length ?? 0}
          icon={TrendingDown}
          tone="brand"
        />
        <StatCard
          label="Approved budgets"
          value={budgets?.filter((b) => b.status === "APPROVED").length ?? 0}
          icon={TrendingDown}
          tone="success"
        />
        <StatCard
          label="Budgeted total"
          value={formatCurrency(
            budgets?.reduce(
              (a, b) => a + (b.status !== "CLOSED" ? b.totalAmount : 0),
              0,
            ) ?? 0,
          )}
          icon={TrendingDown}
          tone="gold"
        />
      </StatGrid>

      <Card className="mt-4">
        <CardHeader
          title="Expenditure"
          description="All recorded spending"
          action={
            <Select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="w-44"
            >
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {titleCase(c)}
                </option>
              ))}
            </Select>
          }
        />
        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(e) => e.id}
          loading={isLoading}
          onRetry={() => void refetch()}
          emptyTitle="No expenditure recorded"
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
      </Card>

      {budgets && budgets.length > 0 && (
        <Card className="mt-4">
          <CardHeader
            title="Budgets"
            description="Approved and draft budgets"
          />
          <ul className="divide-y divide-line/70">
            {budgets.map((b) => (
              <li
                key={b.id}
                className="flex items-center justify-between px-4 py-3"
              >
                <div>
                  <p className="text-[13px] font-semibold">{b.name}</p>
                  <p className="text-2xs text-ink-muted">
                    {b.academicYear?.name ?? "—"} · {b.lines?.length ?? 0} lines
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold">
                    {formatCurrency(b.totalAmount)}
                  </span>
                  <Badge
                    tone={
                      b.status === "APPROVED"
                        ? "success"
                        : b.status === "CLOSED"
                          ? "neutral"
                          : "warning"
                    }
                  >
                    {titleCase(b.status)}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <RecordExpenseDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onDone={() => {
          push("Expense recorded");
          void queryClient.invalidateQueries({ queryKey: ["expenditure"] });
        }}
      />
      <CreateBudgetDialog
        open={budgetOpen}
        onClose={() => setBudgetOpen(false)}
        onDone={() => {
          push("Budget created");
          void queryClient.invalidateQueries({ queryKey: ["budgets"] });
        }}
      />
    </div>
  );
}

function RecordExpenseDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    category: "SUPPLIES",
    description: "",
    amount: "",
    payee: "",
    reference: "",
    spentAt: new Date().toISOString().slice(0, 10),
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/finance/expenditure", {
        ...form,
        amount: Number(form.amount),
        spentAt: new Date(form.spentAt).toISOString(),
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({
        ...form,
        description: "",
        amount: "",
        payee: "",
        reference: "",
      });
    },
    onError: (err) =>
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not record the expense",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record expenditure"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.description.trim().length < 3)
                return setError("Enter a description");
              if (!Number(form.amount)) return setError("Enter an amount");
              save.mutate();
            }}
          >
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" required>
            <Select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {titleCase(c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date" required>
            <Input
              type="date"
              value={form.spentAt}
              onChange={(e) => setForm({ ...form, spentAt: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Description" required>
          <Input
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (KES)" required>
            <Input
              type="number"
              min={0}
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </Field>
          <Field label="Payee">
            <Input
              value={form.payee}
              onChange={(e) => setForm({ ...form, payee: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Reference / voucher number">
          <Input
            value={form.reference}
            onChange={(e) => setForm({ ...form, reference: e.target.value })}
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

function CreateBudgetDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState([
    { category: "SUPPLIES", description: "", amount: "" },
  ]);
  const [error, setError] = useState("");

  const total = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0);

  const save = useMutation({
    mutationFn: () =>
      apiPost("/finance/budgets", {
        name,
        notes: notes || undefined,
        lines: lines
          .filter((l) => l.description && Number(l.amount) > 0)
          .map((l) => ({
            category: l.category,
            description: l.description,
            amount: Number(l.amount),
          })),
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setName("");
      setLines([{ category: "SUPPLIES", description: "", amount: "" }]);
    },
    onError: (err) =>
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not create the budget",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a budget"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (name.trim().length < 3)
                return setError("Enter a budget name");
              if (!lines.some((l) => l.description && Number(l.amount) > 0))
                return setError("Add at least one budget line");
              save.mutate();
            }}
          >
            Create budget
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Budget name" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. 2026 Operating Budget"
          />
        </Field>
        <div>
          <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
            Budget lines
          </p>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_1.4fr_0.8fr] gap-2">
                <Select
                  value={l.category}
                  onChange={(e) => {
                    const next = [...lines];
                    next[i] = { ...l, category: e.target.value };
                    setLines(next);
                  }}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {titleCase(c)}
                    </option>
                  ))}
                </Select>
                <Input
                  value={l.description}
                  placeholder="Description"
                  onChange={(e) => {
                    const next = [...lines];
                    next[i] = { ...l, description: e.target.value };
                    setLines(next);
                  }}
                />
                <Input
                  type="number"
                  min={0}
                  value={l.amount}
                  placeholder="Amount"
                  onChange={(e) => {
                    const next = [...lines];
                    next[i] = { ...l, amount: e.target.value };
                    setLines(next);
                  }}
                />
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            onClick={() =>
              setLines([
                ...lines,
                { category: "OTHER", description: "", amount: "" },
              ])
            }
          >
            <Plus size={13} /> Add line
          </Button>
        </div>
        <div className="flex justify-between rounded-lg bg-canvas/70 px-3 py-2 text-[13px]">
          <span className="text-ink-muted">Total</span>
          <span className="font-bold">{formatCurrency(total)}</span>
        </div>
        <Field label="Notes">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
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
