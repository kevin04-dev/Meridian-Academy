import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  MessageSquareWarning,
  Plus,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DonutChart, ChartCard } from "../../components/data/Charts";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDateTime, relativeTime, titleCase } from "../../lib/utils";

const CATEGORIES = [
  "ACADEMIC",
  "FINANCE",
  "DISCIPLINE",
  "WELFARE",
  "FACILITIES",
  "TRANSPORT",
  "BOARDING",
  "STAFF_CONDUCT",
  "OTHER",
];

const STATUSES = [
  "SUBMITTED",
  "ACKNOWLEDGED",
  "UNDER_INVESTIGATION",
  "ESCALATED",
  "RESOLVED",
  "CLOSED",
];

export default function Complaints() {
  const [tab, setTab] = useState<"list" | "stats">("list");
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<any>(null);

  const { data: summary } = useQuery({
    queryKey: ["complaints", "summary"],
    queryFn: () => apiGet<any>("/complaints/reports/summary"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Complaints & incidents"
        description="Every complaint, who owns it, what was investigated and how it was resolved."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setOpen(true)}>
            Log a complaint
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Total"
          value={summary?.total ?? 0}
          icon={MessageSquareWarning}
        />
        <StatCard
          label="Open"
          value={summary?.open ?? 0}
          icon={Clock}
          tone={summary?.open ? "warning" : "success"}
        />
        <StatCard
          label="Awaiting action"
          value={
            summary?.byStatus?.find((s: any) => s.status === "SUBMITTED")
              ?.count ?? 0
          }
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Avg resolution"
          value={`${summary?.averageResolutionDays ?? 0} days`}
          icon={CheckCircle2}
          tone="brand"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "list", label: "Complaints" },
              { value: "stats", label: "Analysis" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "list" ? (
          <ComplaintList onOpen={setSelected} />
        ) : (
          <StatsTab summary={summary} />
        )}
      </Card>

      <CreateDialog
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          push("Complaint logged");
          void queryClient.invalidateQueries({ queryKey: ["complaints"] });
        }}
      />

      <ComplaintDetail
        complaint={selected}
        onClose={() => setSelected(null)}
        onUpdated={() => {
          void queryClient.invalidateQueries({ queryKey: ["complaints"] });
        }}
      />
    </div>
  );
}

function ComplaintList({ onOpen }: { onOpen: (c: any) => void }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["complaints", "list", page, search, status, category],
    queryFn: () =>
      apiList<any>(
        `/complaints${qs({ page, pageSize: 20, search, status, category })}`,
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "reference",
      header: "Complaint",
      render: (c) => (
        <div>
          <p className="flex items-center gap-1.5 font-semibold">
            {c.subject}
            {c.isAnonymous && <Badge tone="neutral">Anonymous</Badge>}
          </p>
          <p className="font-mono text-2xs text-ink-muted">{c.reference}</p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (c) => <Badge tone="neutral">{titleCase(c.category)}</Badge>,
    },
    {
      key: "priority",
      header: "Priority",
      render: (c) => (
        <Badge
          tone={
            c.priority === "URGENT"
              ? "danger"
              : c.priority === "HIGH"
                ? "warning"
                : "neutral"
          }
        >
          {titleCase(c.priority)}
        </Badge>
      ),
    },
    {
      key: "raisedBy",
      header: "Raised by",
      render: (c) =>
        c.isAnonymous ? (
          <span className="text-xs italic text-ink-faint">
            Identity withheld
          </span>
        ) : (
          <span className="text-xs">{c.raisedBy?.name ?? "—"}</span>
        ),
    },
    {
      key: "assignedTo",
      header: "Owner",
      render: (c) => (
        <span className="text-xs">{c.assignedTo?.name ?? "Unassigned"}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (c) => <StatusBadge status={c.status} />,
    },
    {
      key: "createdAt",
      header: "Age",
      render: (c) => (
        <span className="text-xs text-ink-muted">
          {relativeTime(c.createdAt)}
        </span>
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
          placeholder="Search complaints…"
          className="w-full sm:w-56"
        />
        <Select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="w-40"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {titleCase(c)}
            </option>
          ))}
        </Select>
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(c) => c.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        onRowClick={onOpen}
        emptyTitle="No complaints"
        emptyMessage="Logged complaints appear here for assignment and investigation."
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

function StatsTab({ summary }: { summary: any }) {
  if (!summary) return <LoadingSkeleton rows={5} />;
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-2">
      <ChartCard title="By category" description="All complaints">
        <DonutChart
          data={(summary.byCategory ?? []).map((c: any) => ({
            name: titleCase(c.category),
            value: c.count,
          }))}
        />
      </ChartCard>
      <ChartCard title="By status" description="All complaints">
        <DonutChart
          data={(summary.byStatus ?? []).map((s: any) => ({
            name: titleCase(s.status),
            value: s.count,
          }))}
        />
      </ChartCard>
      <div className="lg:col-span-2">
        <p className="text-2xs text-ink-muted">
          Average resolution time:{" "}
          <strong>{summary.averageResolutionDays ?? 0} days</strong> across{" "}
          {summary.total ?? 0} complaint(s).
        </p>
      </div>
    </div>
  );
}

function CreateDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    subject: "",
    description: "",
    category: "ACADEMIC",
    priority: "NORMAL",
    isAnonymous: false,
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () => apiPost("/complaints", form),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({ ...form, subject: "", description: "" });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not submit"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log a complaint"
      description="Complaints are routed to the leadership team for assignment."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.subject.trim().length < 3)
                return setError("Enter a subject");
              if (form.description.trim().length < 10)
                return setError("Describe the issue in more detail");
              save.mutate();
            }}
          >
            Submit
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Subject" required>
          <Input
            value={form.subject}
            onChange={(e) => setForm({ ...form, subject: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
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
          <Field label="Priority">
            <Select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
            >
              {["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => (
                <option key={p} value={p}>
                  {titleCase(p)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Description" required>
          <Textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            rows={4}
          />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={form.isAnonymous}
            onChange={(e) =>
              setForm({ ...form, isAnonymous: e.target.checked })
            }
            className="h-4 w-4 rounded border-line"
          />
          Submit anonymously — your identity is not stored with the complaint
        </label>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function ComplaintDetail({
  complaint,
  onClose,
  onUpdated,
}: {
  complaint: any;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { push } = useToast();
  const [status, setStatus] = useState("");
  const [resolution, setResolution] = useState("");
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState("");

  const { data } = useQuery({
    queryKey: ["complaints", "detail", complaint?.id],
    queryFn: () => apiGet<any>(`/complaints/${complaint.id}`),
    enabled: !!complaint,
  });

  const { data: staff } = useQuery({
    queryKey: ["users", "handlers"],
    queryFn: () => apiList<any>("/users?pageSize=100"),
    enabled: !!complaint,
  });

  const update = useMutation({
    mutationFn: () =>
      apiPatch(`/complaints/${complaint.id}`, {
        status: status || undefined,
        assignedToId: assignee || undefined,
        resolution: resolution || undefined,
        note: note || undefined,
      }),
    onSuccess: () => {
      push("Complaint updated");
      setNote("");
      setResolution("");
      onUpdated();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  return (
    <Modal
      open={!!complaint}
      onClose={onClose}
      title={complaint?.subject ?? ""}
      size="lg"
    >
      {!data ? (
        <LoadingSkeleton rows={6} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-ink-muted">
              {data.reference}
            </span>
            <StatusBadge status={data.status} />
            <Badge tone="neutral">{titleCase(data.category)}</Badge>
            <Badge tone={data.priority === "URGENT" ? "danger" : "neutral"}>
              {titleCase(data.priority)}
            </Badge>
            {data.isAnonymous && <Badge tone="neutral">Anonymous</Badge>}
          </div>

          <p className="rounded-lg bg-canvas/60 p-3 text-[13px] leading-relaxed">
            {data.description}
          </p>

          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <Info
              label="Raised by"
              value={
                data.isAnonymous
                  ? "Identity withheld"
                  : (data.raisedBy?.name ?? "—")
              }
            />
            <Info label="Owner" value={data.assignedTo?.name ?? "Unassigned"} />
            <Info label="Submitted" value={formatDateTime(data.createdAt)} />
            <Info
              label="Resolved"
              value={data.resolvedAt ? formatDateTime(data.resolvedAt) : "—"}
            />
          </div>

          {data.resolution && (
            <div className="rounded-lg border border-success/30 bg-success/5 p-3 text-[13px]">
              <p className="text-2xs font-bold uppercase tracking-wide text-success">
                Resolution
              </p>
              <p className="mt-1">{data.resolution}</p>
            </div>
          )}

          <div>
            <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Trail
            </p>
            <ol className="space-y-2">
              {data.updates.map((u: any) => (
                <li key={u.id} className="flex gap-2 text-xs">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                  <span>
                    <span className="font-medium">
                      {u.status ? titleCase(u.status) : "Update"}
                    </span>
                    {u.author ? ` · ${u.author.name}` : ""}
                    <span className="text-ink-muted">
                      {" "}
                      · {formatDateTime(u.createdAt)}
                    </span>
                    <span className="block text-ink-muted">{u.note}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          {!["RESOLVED", "CLOSED"].includes(data.status) && (
            <div className="space-y-3 rounded-lg border border-line p-3">
              <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Update
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Assign to">
                  <Select
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                  >
                    <option value="">Keep current owner</option>
                    {staff?.data?.map((u: any) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="New status">
                  <Select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="">No change</option>
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {titleCase(s)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Note (added to the trail)">
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                />
              </Field>
              {status === "RESOLVED" && (
                <Field label="Resolution summary">
                  <Textarea
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                    rows={2}
                  />
                </Field>
              )}
              <Button
                loading={update.isPending}
                onClick={() => update.mutate()}
                icon={<ArrowUpRight size={14} />}
              >
                Save update
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-2xs uppercase tracking-wide text-ink-faint">{label}</p>
      <p className="mt-0.5 text-ink">{value}</p>
    </div>
  );
}
