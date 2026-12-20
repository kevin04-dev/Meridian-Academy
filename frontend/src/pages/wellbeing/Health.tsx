import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Plus,
  Stethoscope,
  Thermometer,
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
import { formatDate, formatDateTime, titleCase } from "../../lib/utils";

const TYPES = [
  "CLINIC_VISIT",
  "FIRST_AID",
  "MEDICATION",
  "INJURY",
  "ILLNESS",
  "REFERRAL",
  "EMERGENCY",
];

export default function Health() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");

  const { data: summary } = useQuery({
    queryKey: ["health", "summary"],
    queryFn: () => apiGet<any>("/health-records/summary"),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["health", "records", page, search, status, type],
    queryFn: () =>
      apiList<any>(
        `/health-records${qs({ page, pageSize: 20, search, status, type })}`,
      ),
  });

  const close = useMutation({
    mutationFn: (id: string) =>
      apiPatch(`/health-records/${id}`, { status: "RESOLVED" }),
    onSuccess: () => {
      push("Record closed");
      setSelected(null);
      void queryClient.invalidateQueries({ queryKey: ["health"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "student",
      header: "Student",
      render: (h) => (
        <div>
          <p className="font-semibold">
            {h.student.firstName} {h.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {h.student.admissionNumber} · {h.student.class?.name ?? "—"}
            {h.student.bloodGroup ? ` · ${h.student.bloodGroup}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (h) => <Badge tone="neutral">{titleCase(h.type)}</Badge>,
    },
    {
      key: "description",
      header: "Issue",
      render: (h) => (
        <span className="block max-w-xs truncate text-xs">{h.description}</span>
      ),
    },
    {
      key: "occurredAt",
      header: "When",
      render: (h) => (
        <span className="text-xs">{formatDateTime(h.occurredAt)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (h) => <StatusBadge status={h.status} />,
    },
    {
      key: "parentNotified",
      header: "Parent",
      render: (h) =>
        h.parentNotified ? (
          <Badge tone="success">Notified</Badge>
        ) : (
          <span className="text-2xs text-ink-faint">—</span>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Wellbeing"
        title="Student health"
        description="Clinic visits, treatment, referrals and parent notifications. Access is restricted and audited."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setOpen(true)}>
            Record incident
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Cases (30 days)"
          value={summary?.totalLast30Days ?? 0}
          icon={Activity}
        />
        <StatCard
          label="Open cases"
          value={summary?.openCases ?? 0}
          icon={Stethoscope}
          tone={summary?.openCases ? "warning" : "success"}
        />
        <StatCard
          label="Referrals"
          value={summary?.referralsLast30Days ?? 0}
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Average per day"
          value={summary?.averagePerDay ?? 0}
          icon={Thermometer}
          tone="brand"
        />
      </StatGrid>

      {summary?.byType?.length > 0 && (
        <div className="mt-4">
          <ChartCard title="Cases by type" description="Last 30 days">
            <DonutChart
              data={summary.byType.map((t: any) => ({
                name: titleCase(t.type),
                value: t.count,
              }))}
            />
          </ChartCard>
        </div>
      )}

      <Card className="mt-4">
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search student…"
            className="w-full sm:w-56"
          />
          <Select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            className="w-40"
          >
            <option value="">All types</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {titleCase(t)}
              </option>
            ))}
          </Select>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="w-36"
          >
            <option value="">All statuses</option>
            {["OPEN", "TREATED", "REFERRED", "RESOLVED"].map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(h) => h.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          onRowClick={setSelected}
          emptyTitle="No health records"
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

      <RecordDialog
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          push("Health record saved");
          void queryClient.invalidateQueries({ queryKey: ["health"] });
        }}
      />

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={
          selected
            ? `${selected.student.firstName} ${selected.student.lastName}`
            : ""
        }
        description={selected ? titleCase(selected.type) : ""}
        footer={
          selected && selected.status !== "RESOLVED" ? (
            <Button
              loading={close.isPending}
              onClick={() => close.mutate(selected.id)}
            >
              Mark resolved
            </Button>
          ) : null
        }
      >
        {selected && (
          <dl className="divide-y divide-line rounded-lg border border-line text-[13px]">
            <Row label="When" value={formatDateTime(selected.occurredAt)} />
            <Row label="Description" value={selected.description} />
            {selected.symptoms && (
              <Row label="Symptoms" value={selected.symptoms} />
            )}
            {selected.treatment && (
              <Row label="Treatment" value={selected.treatment} />
            )}
            {selected.medication && (
              <Row
                label="Medication"
                value={`${selected.medication}${selected.dosage ? ` · ${selected.dosage}` : ""}`}
              />
            )}
            {selected.temperature && (
              <Row label="Temperature" value={`${selected.temperature} °C`} />
            )}
            {selected.referredTo && (
              <Row label="Referred to" value={selected.referredTo} />
            )}
            <Row label="Recorded by" value={selected.recordedBy?.name ?? "—"} />
            {selected.student.guardians?.length ? (
              <Row
                label="Emergency contact"
                value={selected.student.guardians
                  .map((g: any) => `${g.name} ${g.phone}`)
                  .join(", ")}
              />
            ) : null}
            <Row
              label="Parent notified"
              value={selected.parentNotified ? "Yes" : "No"}
            />
          </dl>
        )}
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 px-3 py-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="max-w-[60%] text-right font-medium">{value}</dd>
    </div>
  );
}

function RecordDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    studentId: "",
    type: "CLINIC_VISIT",
    description: "",
    symptoms: "",
    treatment: "",
    medication: "",
    dosage: "",
    temperature: "",
    referredTo: "",
    clinicVisit: false,
    notifyParent: true,
  });
  const [error, setError] = useState("");

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/health-records", {
        studentId: form.studentId,
        type: form.type,
        description: form.description,
        symptoms: form.symptoms || undefined,
        treatment: form.treatment || undefined,
        medication: form.medication || undefined,
        dosage: form.dosage || undefined,
        temperature: form.temperature ? Number(form.temperature) : undefined,
        referredTo: form.referredTo || undefined,
        notifyParent: form.notifyParent,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({ ...form, description: "", symptoms: "", treatment: "" });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a health incident"
      description="This record is confidential and access is audited."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!form.studentId) return setError("Select a student");
              if (form.description.trim().length < 3)
                return setError("Describe the issue");
              save.mutate();
            }}
          >
            Save record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Student" required>
          <Select
            value={form.studentId}
            onChange={(e) => setForm({ ...form, studentId: e.target.value })}
          >
            <option value="">Select…</option>
            {students?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} — {s.admissionNumber}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Type" required>
          <Select
            value={form.type}
            onChange={(e) => setForm({ ...form, type: e.target.value })}
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {titleCase(t)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" required>
          <Textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            rows={2}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Symptoms">
            <Input
              value={form.symptoms}
              onChange={(e) => setForm({ ...form, symptoms: e.target.value })}
            />
          </Field>
          <Field label="Temperature (°C)">
            <Input
              type="number"
              step="0.1"
              value={form.temperature}
              onChange={(e) =>
                setForm({ ...form, temperature: e.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Treatment given">
          <Textarea
            value={form.treatment}
            onChange={(e) => setForm({ ...form, treatment: e.target.value })}
            rows={2}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Medication">
            <Input
              value={form.medication}
              onChange={(e) => setForm({ ...form, medication: e.target.value })}
            />
          </Field>
          <Field label="Dosage">
            <Input
              value={form.dosage}
              onChange={(e) => setForm({ ...form, dosage: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Referred to">
          <Input
            value={form.referredTo}
            onChange={(e) => setForm({ ...form, referredTo: e.target.value })}
          />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={form.notifyParent}
            onChange={(e) =>
              setForm({ ...form, notifyParent: e.target.checked })
            }
            className="h-4 w-4 rounded border-line"
          />
          Notify the guardian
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
