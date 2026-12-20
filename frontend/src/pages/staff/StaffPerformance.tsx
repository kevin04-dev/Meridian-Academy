import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, BookOpen, CalendarCheck, GraduationCap, Plus, Users } from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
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
import { formatDate, formatPercent, titleCase } from "../../lib/utils";

export default function StaffPerformance() {
  const [tab, setTab] = useState<"staff" | "appraisals">("staff");
  const [selected, setSelected] = useState<any>(null);
  const [appraise, setAppraise] = useState<any>(null);

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Teacher performance"
        description="Workload, attendance, syllabus coverage, outcomes and appraisals on configurable criteria."
      />
      <Card>
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "staff", label: "Staff overview" },
              { value: "appraisals", label: "Appraisals" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "staff" ? (
          <StaffTab onOpen={setSelected} onAppraise={setAppraise} />
        ) : (
          <AppraisalsTab onCreate={() => setAppraise({})} />
        )}
      </Card>

      <StaffDetail staff={selected} onClose={() => setSelected(null)} onAppraise={setAppraise} />
      <AppraisalDialog
        staff={appraise}
        onClose={() => setAppraise(null)}
      />
    </div>
  );
}

function StaffTab({
  onOpen,
  onAppraise,
}: {
  onOpen: (s: any) => void;
  onAppraise: (s: any) => void;
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["staff-performance", page, search],
    queryFn: () => apiList<any>(`/staff-performance${qs({ page, pageSize: 20, search })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "name",
      header: "Staff member",
      render: (s) => (
        <div>
          <p className="font-semibold">{s.name}</p>
          <p className="text-2xs text-ink-muted">
            {s.staffNumber} · {s.jobTitle ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "departments",
      header: "Departments",
      render: (s) => (
        <div className="flex flex-wrap gap-1">
          {s.departments.length ? (
            s.departments.map((d: string) => (
              <Badge key={d} tone="neutral">
                {d}
              </Badge>
            ))
          ) : (
            <span className="text-2xs text-ink-faint">—</span>
          )}
        </div>
      ),
    },
    {
      key: "workload",
      header: "Weekly lessons",
      align: "right",
      render: (s) => <span className="font-semibold">{s.weeklyLessons}</span>,
    },
    {
      key: "attendance",
      header: "Attendance",
      align: "right",
      render: (s) =>
        s.attendancePercent === null ? (
          <span className="text-2xs text-ink-faint">Not recorded</span>
        ) : (
          <span
            className={
              s.attendancePercent < 80 ? "font-semibold text-danger" : "font-semibold text-success"
            }
          >
            {formatPercent(s.attendancePercent)}
          </span>
        ),
    },
    {
      key: "appraisal",
      header: "Latest appraisal",
      render: (s) =>
        s.latestAppraisal ? (
          <div className="flex items-center gap-2">
            <Badge tone="brand">{s.latestAppraisal.overallScore?.toFixed(0) ?? "—"}</Badge>
            <span className="text-2xs text-ink-muted">{s.latestAppraisal.period}</span>
          </div>
        ) : (
          <span className="text-2xs text-ink-faint">None</span>
        ),
    },
    {
      key: "actions",
      header: "",
      render: (s) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" onClick={() => onOpen(s)}>
            View
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onAppraise(s)}>
            Appraise
          </Button>
        </div>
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
          placeholder="Search staff…"
          className="w-full sm:w-64"
        />
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(s) => s.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        onRowClick={(s) => onOpen(s)}
        emptyTitle="No staff found"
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

function StaffDetail({
  staff,
  onClose,
  onAppraise,
}: {
  staff: any;
  onClose: () => void;
  onAppraise: (s: any) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["staff-performance", staff?.id],
    queryFn: () => apiGet<any>(`/staff-performance/${staff.id}`),
    enabled: !!staff?.id,
  });

  return (
    <Modal open={!!staff} onClose={onClose} title={staff?.name ?? "Staff"} size="xl">
      {isLoading || !data ? (
        <LoadingSkeleton rows={8} />
      ) : (
        <div className="space-y-4">
          <StatGrid>
            <StatCard label="Weekly lessons" value={data.summary.weeklyLessons} icon={CalendarCheck} />
            <StatCard label="Subjects" value={data.summary.subjects.length} icon={BookOpen} tone="brand" />
            <StatCard label="Classes" value={data.summary.classes.length} icon={Users} tone="info" />
            <StatCard
              label="Attendance"
              value={
                data.summary.attendancePercent === null
                  ? "—"
                  : formatPercent(data.summary.attendancePercent)
              }
              icon={Award}
              tone={(data.summary.attendancePercent ?? 100) < 80 ? "danger" : "success"}
            />
          </StatGrid>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-line p-3">
              <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Teaching assignment
              </p>
              {!data.assignments.length ? (
                <p className="mt-1 text-xs text-ink-muted">No subjects assigned.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {data.assignments.map((a: any) => (
                    <li key={a.id} className="flex justify-between text-xs">
                      <span>
                        {a.subject.name} · {a.class.name}
                      </span>
                      <span className="text-ink-muted">{a.lessonsPerWeek}/wk</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-line p-3">
              <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Syllabus coverage
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {data.coverage.completed} completed · {data.coverage.inProgress} in progress ·{" "}
                {data.coverage.behind} behind
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full bg-brand"
                  style={{
                    width: `${
                      data.coverage.total
                        ? Math.round((data.coverage.completed / data.coverage.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Academic outcomes (assigned classes)
            </p>
            {!data.outcomes.length ? (
              <p className="text-xs text-ink-muted">No examination results yet.</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Examination</th>
                    <th>Subject</th>
                    <th className="text-right">Average</th>
                    <th className="text-right">Pass rate</th>
                    <th className="text-right">Entries</th>
                  </tr>
                </thead>
                <tbody>
                  {data.outcomes.map((o: any, i: number) => (
                    <tr key={i}>
                      <td className="text-xs">{o.examination}</td>
                      <td>{o.subject}</td>
                      <td className="text-right">{formatPercent(o.averagePercent)}</td>
                      <td className="text-right">{formatPercent(o.passRate)}</td>
                      <td className="text-right text-xs text-ink-muted">{o.entries}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {data.appraisals?.length > 0 && (
            <div>
              <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Appraisal history
              </p>
              <ul className="space-y-1.5">
                {data.appraisals.map((a: any) => (
                  <li key={a.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2">
                    <div>
                      <p className="text-[13px] font-semibold">{a.period}</p>
                      <p className="text-2xs text-ink-muted">
                        {a.reviewer?.name ?? "—"} · {formatDate(a.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="brand">{a.overallScore?.toFixed(0) ?? "—"}</Badge>
                      <StatusBadge status={a.status} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.professionalDevelopment?.length > 0 && (
            <div>
              <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Professional development
              </p>
              <ul className="space-y-1.5">
                {data.professionalDevelopment.map((p: any) => (
                  <li key={p.id} className="flex justify-between rounded-lg border border-line px-3 py-2 text-xs">
                    <span>{p.title}</span>
                    <span className="text-ink-muted">
                      {p.provider ?? ""} {p.hours ? `· ${p.hours}h` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Button
            onClick={() => {
              onClose();
              onAppraise(staff);
            }}
            icon={<Plus size={15} />}
          >
            New appraisal
          </Button>
        </div>
      )}
    </Modal>
  );
}

function AppraisalsTab({ onCreate }: { onCreate: () => void }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["appraisals", page, status],
    queryFn: () => apiList<any>(`/staff-performance/appraisals${qs({ page, pageSize: 20, status })}`),
  });

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line p-3">
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-44">
          <option value="">All statuses</option>
          {["DRAFT", "SUBMITTED", "REVIEWED", "ACKNOWLEDGED", "FINALIZED"].map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
        <Button className="ml-auto" icon={<Plus size={15} />} onClick={onCreate}>
          New appraisal
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : !data?.data.length ? (
        <EmptyState title="No appraisals" message="Create an appraisal to begin." illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.data.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-4 py-3">
              <GraduationCap size={16} className="text-ink-faint" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold">
                  {a.staff.firstName} {a.staff.lastName}
                </p>
                <p className="text-2xs text-ink-muted">
                  {a.period} · reviewer {a.reviewer?.name ?? "—"}
                </p>
              </div>
              <Badge tone="brand">{a.overallScore?.toFixed(0) ?? "—"}</Badge>
              <StatusBadge status={a.status} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------- appraisal dialog
function AppraisalDialog({ staff, onClose }: { staff: any; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { push } = useToast();

  const { data: suggestions } = useQuery({
    queryKey: ["staff-performance", staff?.id, "suggestions"],
    queryFn: () => apiGet<any>(`/staff-performance/${staff.id}/suggested-scores`),
    enabled: !!staff?.id,
  });

  const [period, setPeriod] = useState(
    new Date().toISOString().slice(0, 7),
  );
  const [scores, setScores] = useState<Record<string, string>>({});
  const [strengths, setStrengths] = useState("");
  const [improvements, setImprovements] = useState("");
  const [goals, setGoals] = useState("");
  const [error, setError] = useState("");

  const criteria = suggestions?.criteria ?? [];
  const totalWeight = criteria.reduce((a: number, c: any) => a + c.weight, 0);
  const weighted = criteria.reduce(
    (a: number, c: any) => a + (Number(scores[c.key] ?? 0) * c.weight) / 100,
    0,
  );

  const save = useMutation({
    mutationFn: () =>
      apiPost("/staff-performance/appraisals", {
        staffId: staff.id,
        period,
        criteria: criteria.map((c: any) => ({
          key: c.key,
          label: c.label,
          weight: c.weight,
          score: Number(scores[c.key] ?? 0),
        })),
        strengths: strengths || undefined,
        improvements: improvements || undefined,
        goals: goals || undefined,
      }),
    onSuccess: () => {
      push("Appraisal submitted");
      void queryClient.invalidateQueries({ queryKey: ["appraisals"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-performance"] });
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save the appraisal"),
  });

  return (
    <Modal
      open={!!staff}
      onClose={onClose}
      title={staff?.name ? `Appraise ${staff.name}` : "New appraisal"}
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
              if (criteria.some((c: any) => scores[c.key] === undefined))
                return setError("Score every criterion");
              save.mutate();
            }}
          >
            Submit appraisal
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Staff member" required>
            <Input value={staff?.name ?? ""} readOnly />
          </Field>
          <Field label="Period" required hint="e.g. 2026-Q3 or Term 3">
            <Input value={period} onChange={(e) => setPeriod(e.target.value)} />
          </Field>
        </div>

        <div>
          <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
            Criteria (weighted)
          </p>
          {!criteria.length ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <div className="space-y-2">
              {criteria.map((c: any) => (
                <div key={c.key} className="grid grid-cols-[1fr_60px_110px] items-center gap-2">
                  <div>
                    <p className="text-[13px]">{c.label}</p>
                    <p className="text-2xs text-ink-muted">
                      Weight {c.weight}%
                      {c.suggested !== null && ` · suggested ${c.suggested}`}
                    </p>
                  </div>
                  <span className="text-xs text-ink-faint">{c.weight}%</span>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    placeholder={c.suggested !== null ? String(c.suggested) : "0–100"}
                    value={scores[c.key] ?? ""}
                    onChange={(e) => setScores((s) => ({ ...s, [c.key]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          )}
          {criteria.length > 0 && (
            <div className="mt-2 flex justify-between rounded-lg bg-canvas/70 px-3 py-2 text-[13px]">
              <span className="text-ink-muted">Weighted score</span>
              <span className="font-bold">{weighted.toFixed(1)} / {totalWeight || 100}</span>
            </div>
          )}
          <p className="mt-1 text-2xs text-ink-faint">
            Suggested scores come from attendance, syllabus coverage and results. Use professional
            judgement for the rest.
          </p>
        </div>

        <Field label="Strengths">
          <Textarea value={strengths} onChange={(e) => setStrengths(e.target.value)} rows={2} />
        </Field>
        <Field label="Areas for improvement">
          <Textarea value={improvements} onChange={(e) => setImprovements(e.target.value)} rows={2} />
        </Field>
        <Field label="Goals for next period">
          <Textarea value={goals} onChange={(e) => setGoals(e.target.value)} rows={2} />
        </Field>

        {error && <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
