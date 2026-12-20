import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  downloadFile,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { BarSeries, ChartCard, DonutChart } from "../../components/data/Charts";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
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

type Tab = "applications" | "waitlist" | "analytics";

export default function Admissions() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("applications");
  const [selected, setSelected] = useState<string | null>(null);

  const { data: stats } = useQuery({
    queryKey: ["admissions", "stats"],
    queryFn: () => apiGet<any>("/admissions/stats"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="School"
        title="Admissions"
        description="Review online applications, schedule interviews and enrol approved students."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              onClick={() =>
                void downloadFile(
                  "/reports/admissions?format=csv",
                  "admissions.csv",
                )
              }
            >
              Export
            </Button>
            <Button
              icon={<UserPlus size={16} />}
              onClick={() => navigate("/app/admissions/new")}
            >
              New Admission
            </Button>
          </>
        }
      />

      <StatGrid>
        <StatCard
          label="Total applications"
          value={stats?.total ?? 0}
          icon={ClipboardList}
        />
        <StatCard
          label="Pending review"
          value={
            (stats?.byStatus?.PENDING ?? 0) +
            (stats?.byStatus?.UNDER_REVIEW ?? 0)
          }
          icon={CalendarClock}
          tone="warning"
        />
        <StatCard
          label="Approved"
          value={stats?.byStatus?.APPROVED ?? 0}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Waitlisted"
          value={stats?.byStatus?.WAITLISTED ?? 0}
          icon={Users}
          tone="gold"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "applications", label: "Applications" },
              { value: "waitlist", label: "Waitlist" },
              { value: "analytics", label: "Analytics" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "applications" && <ApplicationsTab onOpen={setSelected} />}
        {tab === "waitlist" && <WaitlistTab onOpen={setSelected} />}
        {tab === "analytics" && <AnalyticsTab stats={stats} />}
      </Card>

      <ApplicationDetail id={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function ApplicationsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["admissions", page, search, status],
    queryFn: () =>
      apiList<any>(`/admissions${qs({ page, pageSize: 20, search, status })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "applicant",
      header: "Applicant",
      render: (a) => (
        <div>
          <p className="font-semibold text-ink">
            {a.firstName} {a.lastName}
          </p>
          <p className="font-mono text-2xs text-ink-muted">
            {a.trackingNumber}
          </p>
        </div>
      ),
    },
    {
      key: "guardian",
      header: "Guardian",
      render: (a) => (
        <div>
          <p className="text-[13px]">{a.guardianName}</p>
          <p className="text-2xs text-ink-muted">{a.guardianPhone}</p>
        </div>
      ),
    },
    {
      key: "class",
      header: "Class applied",
      render: (a) => a.class?.name ?? "—",
    },
    {
      key: "documents",
      header: "Docs",
      render: (a) => <Badge tone="neutral">{a._count?.documents ?? 0}</Badge>,
    },
    {
      key: "createdAt",
      header: "Applied",
      render: (a) => <span className="text-xs">{formatDate(a.createdAt)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (a) => <StatusBadge status={a.status} />,
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search name, tracking number, guardian…"
          className="w-full sm:w-72"
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-44"
        >
          <option value="">All statuses</option>
          {[
            "PENDING",
            "UNDER_REVIEW",
            "APPROVED",
            "REJECTED",
            "WAITLISTED",
          ].map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        onRowClick={(a) => onOpen(a.id)}
        emptyTitle="No applications"
        emptyMessage="Applications submitted through the public portal appear here."
        emptyIllustration="students"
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

function WaitlistTab({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["admissions", "waitlist"],
    queryFn: () => apiGet<any[]>("/admissions/waitlist"),
  });

  if (isLoading) return <LoadingSkeleton rows={5} />;
  if (!data?.length)
    return <EmptyState title="Waitlist is empty" illustration="students" />;

  return (
    <ul className="divide-y divide-line/70">
      {data.map((a, i) => (
        <li key={a.id} className="flex items-center gap-3 px-4 py-3">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-gold-soft text-xs font-bold text-gold-deep">
            {a.waitlistPosition ?? i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold">
              {a.firstName} {a.lastName}
            </p>
            <p className="text-2xs text-ink-muted">
              {a.class?.name ?? "No class"} · {a.trackingNumber}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => onOpen(a.id)}>
            Review
          </Button>
        </li>
      ))}
    </ul>
  );
}

function AnalyticsTab({ stats }: { stats: any }) {
  if (!stats) return <LoadingSkeleton rows={5} />;
  const statusData = Object.entries(stats.byStatus ?? {}).map(
    ([name, value]) => ({
      name: titleCase(name),
      value: value as number,
    }),
  );
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-2">
      <ChartCard title="Applications by status" description="All time">
        <DonutChart data={statusData} />
      </ChartCard>
      <ChartCard title="Applications by month" description="Current year">
        <BarSeries
          data={stats.monthly ?? []}
          xKey="month"
          series={[{ key: "count", name: "Applications" }]}
        />
      </ChartCard>
      <div className="lg:col-span-2">
        <CardHeader
          title="Demand by class"
          description="Approved and waitlisted applicants"
        />
        {!stats.byClass?.length ? (
          <EmptyState title="No class demand yet" illustration="data" />
        ) : (
          <ul className="divide-y divide-line/70">
            {stats.byClass.map((c: any) => (
              <li
                key={c.classId ?? c.name}
                className="flex justify-between px-4 py-2.5 text-[13px]"
              >
                <span>{c.name}</span>
                <span className="font-semibold">{c.count}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ApplicationDetail({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [decision, setDecision] = useState<
    "APPROVED" | "REJECTED" | "WAITLISTED" | "UNDER_REVIEW" | null
  >(null);
  const [note, setNote] = useState("");
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [enrolOpen, setEnrolOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["admission", id],
    queryFn: () => apiGet<any>(`/admissions/${id}`),
    enabled: !!id,
  });

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<any[]>("/classes"),
    enabled: !!id,
  });

  const decide = useMutation({
    mutationFn: () =>
      apiPatch(`/admissions/${id}/status`, {
        status: decision,
        note: note || undefined,
        rejectionReason: decision === "REJECTED" ? note : undefined,
      }),
    onSuccess: () => {
      push("Application updated");
      setDecision(null);
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["admission", id] });
      void queryClient.invalidateQueries({ queryKey: ["admissions"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  return (
    <Modal
      open={!!id}
      onClose={onClose}
      title={data ? `${data.firstName} ${data.lastName}` : "Application"}
      description={
        data ? `${data.trackingNumber} · ${titleCase(data.status)}` : ""
      }
      size="lg"
    >
      {isLoading || !data ? (
        <LoadingSkeleton rows={8} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge status={data.status} />
            {data.class && <Badge tone="neutral">{data.class.name}</Badge>}
            {data.academicYear && (
              <Badge tone="neutral">{data.academicYear.name}</Badge>
            )}
            {data.student && (
              <Badge tone="success">
                Enrolled as {data.student.admissionNumber}
              </Badge>
            )}
          </div>

          <Section title="Applicant">
            <Row label="Date of birth" value={formatDate(data.dateOfBirth)} />
            <Row label="Gender" value={data.gender ?? "—"} />
            <Row label="Nationality" value={data.nationality ?? "—"} />
            <Row label="Address" value={data.address ?? "—"} />
            <Row label="Medical notes" value={data.medicalNotes ?? "—"} />
          </Section>

          <Section title="Guardian">
            <Row
              label="Name"
              value={`${data.guardianName} (${data.guardianRelationship})`}
            />
            <Row label="Phone" value={data.guardianPhone} />
            <Row label="Email" value={data.guardianEmail ?? "—"} />
            <Row
              label="Emergency contact"
              value={data.emergencyContact ?? "—"}
            />
          </Section>

          <Section title="Previous school">
            <Row label="School" value={data.previousSchool ?? "—"} />
            <Row label="Class" value={data.previousClass ?? "—"} />
            <Row label="Results" value={data.previousResults ?? "—"} />
            <Row
              label="Reason for transfer"
              value={data.transferReason ?? "—"}
            />
          </Section>

          <div>
            <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Documents
            </p>
            {!data.documents.length ? (
              <p className="text-xs text-ink-muted">No documents uploaded.</p>
            ) : (
              <ul className="space-y-1.5">
                {data.documents.map((d: any) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between rounded-lg border border-line px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <FileText size={14} className="text-ink-faint" />
                      <div>
                        <p className="text-[13px]">{d.fileName}</p>
                        <p className="text-2xs text-ink-muted">
                          {titleCase(d.type)} ·{" "}
                          {(d.sizeBytes / 1024).toFixed(0)} KB
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Download size={13} />}
                      onClick={() =>
                        void downloadFile(
                          `/admissions/documents/${d.id}/download`,
                          d.fileName,
                        )
                      }
                    >
                      Download
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {data.interviews.length > 0 && (
            <Section title="Interviews">
              {data.interviews.map((i: any) => (
                <Row
                  key={i.id}
                  label={formatDateTime(i.scheduledAt)}
                  value={`${i.mode} · ${i.status}${i.location ? ` · ${i.location}` : ""}`}
                />
              ))}
            </Section>
          )}

          {data.statusHistory.length > 0 && (
            <Section title="History">
              {data.statusHistory.map((h: any) => (
                <Row
                  key={h.id}
                  label={formatDateTime(h.createdAt)}
                  value={`${h.fromStatus ? `${titleCase(h.fromStatus)} → ` : ""}${titleCase(h.toStatus)}${h.note ? ` — ${h.note}` : ""}`}
                />
              ))}
            </Section>
          )}

          {!data.student && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <Button
                size="sm"
                variant="secondary"
                icon={<CalendarClock size={14} />}
                onClick={() => setInterviewOpen(true)}
              >
                Schedule interview
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setDecision("UNDER_REVIEW")}
              >
                Mark under review
              </Button>
              <Button size="sm" onClick={() => setDecision("APPROVED")}>
                <CheckCircle2 size={14} /> Approve
              </Button>
              <Button
                size="sm"
                variant="gold"
                onClick={() => setDecision("WAITLISTED")}
              >
                Waitlist
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setDecision("REJECTED")}
              >
                <XCircle size={14} /> Reject
              </Button>
              {data.status === "APPROVED" && (
                <Button
                  size="sm"
                  icon={<UserPlus size={14} />}
                  onClick={() => setEnrolOpen(true)}
                >
                  Enrol as student
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!decision}
        onClose={() => setDecision(null)}
        onConfirm={() => decide.mutate()}
        loading={decide.isPending}
        title={`Set status to ${decision ? titleCase(decision) : ""}`}
        message="The guardian will be notified by SMS. Add an optional note below."
        confirmLabel="Confirm"
        tone={decision === "REJECTED" ? "danger" : "primary"}
      />
      {decision && (
        <div className="mt-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note for the record (optional)"
            rows={2}
          />
        </div>
      )}

      <InterviewDialog
        open={interviewOpen}
        onClose={() => setInterviewOpen(false)}
        applicationId={id}
        onDone={() => {
          void queryClient.invalidateQueries({ queryKey: ["admission", id] });
          void queryClient.invalidateQueries({ queryKey: ["admissions"] });
        }}
      />
      <EnrolDialog
        open={enrolOpen}
        onClose={() => setEnrolOpen(false)}
        applicationId={id}
        classes={classes ?? []}
        onDone={() => {
          void queryClient.invalidateQueries({ queryKey: ["admission", id] });
          void queryClient.invalidateQueries({ queryKey: ["admissions"] });
        }}
      />
    </Modal>
  );
}

function InterviewDialog({
  open,
  onClose,
  applicationId,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  applicationId: string | null;
  onDone: () => void;
}) {
  const { push } = useToast();
  const [scheduledAt, setScheduledAt] = useState("");
  const [location, setLocation] = useState("");
  const [mode, setMode] = useState("IN_PERSON");

  const save = useMutation({
    mutationFn: () =>
      apiPost(`/admissions/${applicationId}/interviews`, {
        scheduledAt: new Date(scheduledAt).toISOString(),
        location: location || undefined,
        mode,
      }),
    onSuccess: () => {
      push("Interview scheduled");
      onDone();
      onClose();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not schedule",
        "error",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Schedule admission interview"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!scheduledAt}
            onClick={() => save.mutate()}
          >
            Schedule
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Date & time" required>
          <Input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
          />
        </Field>
        <Field label="Mode">
          <Select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="IN_PERSON">In person</option>
            <option value="ONLINE">Online</option>
            <option value="PHONE">Phone</option>
          </Select>
        </Field>
        <Field label="Location">
          <Input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function EnrolDialog({
  open,
  onClose,
  applicationId,
  classes,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  applicationId: string | null;
  classes: any[];
  onDone: () => void;
}) {
  const { push } = useToast();
  const [classId, setClassId] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [result, setResult] = useState<any>(null);

  const enrol = useMutation({
    mutationFn: () =>
      apiPost<any>(`/admissions/${applicationId}/approve-to-student`, {
        classId,
        feeAmount: feeAmount ? Number(feeAmount) : undefined,
      }),
    onSuccess: (data) => {
      setResult(data);
      onDone();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not enrol",
        "error",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={() => {
        setResult(null);
        onClose();
      }}
      title="Enrol as student"
      description="Creates the student account, guardian link and fee account."
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={enrol.isPending}
              disabled={!classId}
              onClick={() => enrol.mutate()}
            >
              Enrol student
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-2 text-[13px]">
          <p className="flex items-center gap-2 font-semibold text-success">
            <CheckCircle2 size={16} /> Student created
          </p>
          <Row label="Admission number" value={result.admissionNumber} />
          {result.temporaryPassword && (
            <Row label="Temporary password" value={result.temporaryPassword} />
          )}
          <p className="text-2xs text-ink-muted">
            Share the admission number and temporary password with the guardian.
            The student must change the password at first sign-in.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="Class" required>
            <Select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
            >
              <option value="">Select a class…</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Initial fee invoice (optional)"
            hint="Leave blank to bill later."
          >
            <Input
              type="number"
              min={0}
              value={feeAmount}
              onChange={(e) => setFeeAmount(e.target.value)}
              placeholder="e.g. 45000"
            />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
        {title}
      </p>
      <div className="space-y-1 rounded-lg border border-line p-3">
        {children}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-[13px]">
      <span className="text-ink-muted">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
