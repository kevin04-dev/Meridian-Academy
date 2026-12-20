import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BrainCircuit,
  Download,
  FileDown,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  UserRound,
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
import {
  BarSeries,
  ChartCard,
  DonutChart,
  LineSeries,
} from "../../components/data/Charts";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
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

type Tab = "overview" | "risk" | "interventions" | "classes";

export default function Analytics() {
  const [tab, setTab] = useState<Tab>("overview");

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Academic performance insights"
        description="Detect risk, compare examinations and plan interventions from real academic records."
        actions={
          <Button
            variant="secondary"
            icon={<Download size={15} />}
            onClick={() =>
              void downloadFile(
                "/reports/documents/intervention-report.pdf",
                "intervention-report.pdf",
              )
            }
          >
            Intervention report
          </Button>
        }
      />

      <Card>
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "overview", label: "Overview" },
              { value: "risk", label: "Risk register" },
              { value: "interventions", label: "Interventions" },
              { value: "classes", label: "Class analysis" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "overview" && <OverviewTab />}
        {tab === "risk" && <RiskTab />}
        {tab === "interventions" && <InterventionsTab />}
        {tab === "classes" && <ClassesTab />}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- overview
function OverviewTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => apiGet<any>("/analytics/overview"),
  });

  const { data: exams } = useQuery({
    queryKey: ["examinations"],
    queryFn: () => apiList<any>("/examinations"),
  });

  const recalc = useMutation({
    mutationFn: () => apiPost("/analytics/risk/recalculate"),
    onSuccess: (r: any) => {
      push(`${r.created} risk assessments generated`);
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not recalculate",
        "error",
      ),
  });

  const { data: comparison, isLoading: comparing } = useQuery({
    queryKey: ["analytics", "compare", compareA, compareB],
    queryFn: () =>
      apiGet<any>(`/analytics/compare${qs({ a: compareA, b: compareB })}`),
    enabled: !!compareA && !!compareB && compareA !== compareB,
  });

  if (isLoading || !data) return <LoadingSkeleton rows={8} />;

  const subjectData =
    data.bySubject?.map((s: any) => ({
      subject: s.subject.length > 12 ? `${s.subject.slice(0, 12)}…` : s.subject,
      average: s.averagePercent,
    })) ?? [];

  return (
    <div className="space-y-4 p-4">
      <StatGrid>
        <StatCard
          label="High risk"
          value={
            data.riskDistribution.find((r: any) => r.name === "High risk")
              ?.value ?? 0
          }
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Moderate risk"
          value={
            data.riskDistribution.find((r: any) => r.name === "Moderate risk")
              ?.value ?? 0
          }
          icon={TrendingDown}
          tone="warning"
        />
        <StatCard
          label="On track"
          value={
            data.riskDistribution.find((r: any) => r.name === "Low risk")
              ?.value ?? 0
          }
          icon={TrendingUp}
          tone="success"
        />
        <StatCard
          label="Assessed examinations"
          value={data.examinations?.length ?? 0}
          icon={BrainCircuit}
          tone="brand"
        />
      </StatGrid>

      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          icon={<RefreshCw size={14} />}
          loading={recalc.isPending}
          onClick={() => recalc.mutate()}
        >
          Recalculate risk register
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Risk distribution"
          description="Active students with published results"
          autoHeight
          empty={!data.riskDistribution?.some((r: any) => r.value > 0)}
        >
          <DonutChart data={data.riskDistribution} size={180} />
        </ChartCard>
        <ChartCard
          title="Subject averages"
          description={data.latestExamination?.title ?? "Latest examination"}
          empty={!subjectData.length}
        >
          <BarSeries
            data={subjectData}
            xKey="subject"
            series={[{ key: "average", name: "Average %" }]}
          />
        </ChartCard>
      </div>

      <Card className="border-line">
        <CardHeader
          title="Compare examinations"
          description="Identifies schools-wide movement between two assessment cycles"
        />
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <Field label="Earlier examination">
            <Select
              value={compareA}
              onChange={(e) => setCompareA(e.target.value)}
            >
              <option value="">Select…</option>
              {exams?.data?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Later examination">
            <Select
              value={compareB}
              onChange={(e) => setCompareB(e.target.value)}
            >
              <option value="">Select…</option>
              {exams?.data?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {comparing ? (
          <LoadingSkeleton rows={4} />
        ) : comparison ? (
          <div className="space-y-3 border-t border-line p-4">
            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <span>
                {comparison.a.title}:{" "}
                <strong>{formatPercent(comparison.a.average)}</strong>
              </span>
              <span className="text-ink-faint">→</span>
              <span>
                {comparison.b.title}:{" "}
                <strong>{formatPercent(comparison.b.average)}</strong>
              </span>
              <Badge tone={comparison.change >= 0 ? "success" : "danger"}>
                {comparison.change >= 0 ? "+" : ""}
                {comparison.change} pts
              </Badge>
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className="text-right">Earlier</th>
                  <th className="text-right">Later</th>
                  <th className="text-right">Change</th>
                </tr>
              </thead>
              <tbody>
                {comparison.bySubject.map((s: any) => (
                  <tr key={s.subject}>
                    <td>{s.subject}</td>
                    <td className="text-right">
                      {s.a === null ? "—" : formatPercent(s.a)}
                    </td>
                    <td className="text-right">
                      {s.b === null ? "—" : formatPercent(s.b)}
                    </td>
                    <td className="text-right">
                      {s.change === null ? (
                        "—"
                      ) : (
                        <span
                          className={
                            s.change >= 0 ? "text-success" : "text-danger"
                          }
                        >
                          {s.change >= 0 ? "+" : ""}
                          {s.change}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- risk register
function RiskTab() {
  const [level, setLevel] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<any>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["analytics", "risk", level, search],
    queryFn: () => apiGet<any[]>(`/analytics/risk${qs({ level, search })}`),
  });

  const filtered = useMemo(() => data ?? [], [data]);

  return (
    <>
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search student…"
          className="w-full sm:w-64"
        />
        <Select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="w-full sm:w-44"
        >
          <option value="">All risk levels</option>
          <option value="HIGH">High risk</option>
          <option value="MODERATE">Moderate risk</option>
          <option value="LOW">Low risk</option>
        </Select>
        <span className="ml-auto self-center text-2xs text-ink-muted">
          {filtered.length} student{filtered.length === 1 ? "" : "s"}
        </span>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : !filtered.length ? (
        <EmptyState title="No students match" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {filtered.map((s) => (
            <li key={s.studentId}>
              <button
                onClick={() => setSelected(s)}
                className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left transition hover:bg-brand-tint/50"
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    s.risk.level === "HIGH"
                      ? "bg-danger"
                      : s.risk.level === "MODERATE"
                        ? "bg-warning"
                        : "bg-success"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">
                    {s.name}
                  </span>
                  <span className="block text-2xs text-ink-muted">
                    {s.admissionNumber} · {s.class?.name ?? "—"}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-[13px] font-semibold">
                    {s.meanPercent === null
                      ? "—"
                      : formatPercent(s.meanPercent)}
                  </span>
                  <span className="block text-2xs text-ink-muted">
                    {s.changePoints === null
                      ? "No comparison"
                      : `${s.changePoints >= 0 ? "+" : ""}${s.changePoints} pts`}
                  </span>
                </span>
                <Badge
                  tone={
                    s.risk.level === "HIGH"
                      ? "danger"
                      : s.risk.level === "MODERATE"
                        ? "warning"
                        : "success"
                  }
                >
                  {s.risk.level}
                </Badge>
              </button>
            </li>
          ))}
        </ul>
      )}

      <StudentAnalysisModal
        student={selected}
        onClose={() => setSelected(null)}
      />
    </>
  );
}

function StudentAnalysisModal({
  student,
  onClose,
}: {
  student: any;
  onClose: () => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [suggestion, setSuggestion] = useState<any>(null);

  const { data } = useQuery({
    queryKey: ["analytics", "student", student?.studentId],
    queryFn: () => apiGet<any>(`/analytics/students/${student.studentId}`),
    enabled: !!student,
  });

  const suggest = useMutation({
    mutationFn: () =>
      apiPost<any>("/analytics/interventions/suggest", {
        studentId: student.studentId,
      }),
    onSuccess: (r) => setSuggestion(r),
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not generate suggestions",
        "error",
      ),
  });

  const createIntervention = useMutation({
    mutationFn: (payload: { title: string; recommendation: string }) =>
      apiPost("/analytics/interventions", {
        ...payload,
        studentId: student.studentId,
      }),
    onSuccess: () => {
      push("Intervention recorded for review");
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save",
        "error",
      ),
  });

  const trend =
    data?.examinations?.map((e: any) => ({
      exam: e.title.length > 14 ? `${e.title.slice(0, 14)}…` : e.title,
      mean: e.meanPercent,
    })) ?? [];

  return (
    <Modal
      open={!!student}
      onClose={onClose}
      title={student?.name ?? "Student"}
      size="xl"
    >
      {!data ? (
        <LoadingSkeleton rows={8} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                data.risk.level === "HIGH"
                  ? "danger"
                  : data.risk.level === "MODERATE"
                    ? "warning"
                    : "success"
              }
            >
              {data.risk.level} risk
            </Badge>
            <Badge
              tone={
                data.trend === "IMPROVING"
                  ? "success"
                  : data.trend === "DECLINING"
                    ? "danger"
                    : "neutral"
              }
            >
              {data.trend}
            </Badge>
            <span className="text-xs text-ink-muted">
              Mean {formatPercent(data.currentMeanPercent)} · attendance{" "}
              {data.attendancePercent === null
                ? "—"
                : formatPercent(data.attendancePercent)}
            </span>
            <div className="ml-auto flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={<FileDown size={14} />}
                onClick={() =>
                  void downloadFile(
                    `/reports/documents/report-card/${student.studentId}.pdf`,
                    `report-card-${data.admissionNumber}.pdf`,
                  )
                }
              >
                Report card
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-line p-3">
            <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Why this classification
            </p>
            <ul className="mt-2 space-y-1.5">
              {data.risk.reasons.map((r: string, i: number) => (
                <li key={i} className="flex gap-2 text-xs text-ink-muted">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand" />
                  {r}
                </li>
              ))}
            </ul>
          </div>

          {data.narrative && (
            <div className="rounded-lg border border-info/30 bg-info/5 p-3">
              <p className="text-2xs font-bold uppercase tracking-wide text-info">
                AI summary — advisory only
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {data.narrative}
              </p>
            </div>
          )}

          {trend.length > 1 && (
            <ChartCard title="Mean score trend" height={200}>
              <LineSeries
                data={trend}
                xKey="exam"
                series={[{ key: "mean", name: "Mean %" }]}
              />
            </ChartCard>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line p-3">
              <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Weak subjects
              </p>
              {!data.weakSubjects.length ? (
                <p className="mt-1 text-xs text-ink-muted">
                  None below threshold.
                </p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {data.weakSubjects.map((s: any) => (
                    <li
                      key={s.subject}
                      className="flex justify-between text-xs"
                    >
                      <span>{s.subject}</span>
                      <span className="font-semibold text-danger">
                        {formatPercent(s.percent)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-lg border border-line p-3">
              <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Strengths
              </p>
              {!data.strongSubjects.length ? (
                <p className="mt-1 text-xs text-ink-muted">
                  No strong subjects recorded.
                </p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {data.strongSubjects.map((s: any) => (
                    <li
                      key={s.subject}
                      className="flex justify-between text-xs"
                    >
                      <span>{s.subject}</span>
                      <span className="font-semibold text-success">
                        {formatPercent(s.percent)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Recommended interventions
              </p>
              <Button
                size="sm"
                variant="secondary"
                loading={suggest.isPending}
                onClick={() => suggest.mutate()}
              >
                Generate suggestions
              </Button>
            </div>
            {suggestion ? (
              <div className="space-y-2">
                <p className="text-2xs italic text-ink-muted">
                  {suggestion.disclaimer}
                </p>
                {suggestion.suggestions.map((s: string, i: number) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-line p-3"
                  >
                    <p className="flex-1 text-xs leading-relaxed">{s}</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={createIntervention.isPending}
                      onClick={() =>
                        createIntervention.mutate({
                          title: `Support plan — ${student.name}`,
                          recommendation: s,
                        })
                      }
                    >
                      Save for review
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                Generate advisory suggestions from this student's records, then
                review and save.
              </p>
            )}
          </div>

          {data.interventions?.length > 0 && (
            <div>
              <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Intervention history
              </p>
              <ul className="space-y-1.5">
                {data.interventions.map((i: any) => (
                  <li
                    key={i.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-line p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium">{i.title}</p>
                      <p className="text-2xs text-ink-muted">
                        {i.recommendation}
                      </p>
                    </div>
                    <StatusBadge status={i.status} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- interventions
function InterventionsTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["analytics", "interventions", page, status],
    queryFn: () =>
      apiList<any>(
        `/analytics/interventions${qs({ page, pageSize: 20, status })}`,
      ),
  });

  const update = useMutation({
    mutationFn: ({ id, status: next }: { id: string; status: string }) =>
      apiPatch(`/analytics/interventions/${id}`, { status: next }),
    onSuccess: () => {
      push("Intervention updated");
      void queryClient.invalidateQueries({
        queryKey: ["analytics", "interventions"],
      });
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
      render: (i) => (
        <div>
          <p className="font-semibold">
            {i.student.firstName} {i.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {i.student.admissionNumber} · {i.student.class?.name ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "title",
      header: "Intervention",
      render: (i) => <span className="text-[13px]">{i.title}</span>,
    },
    {
      key: "recommendation",
      header: "Recommendation",
      render: (i) => (
        <span className="block max-w-md truncate text-xs text-ink-muted">
          {i.recommendation}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (i) => <StatusBadge status={i.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (i) =>
        i.status !== "COMPLETED" && i.status !== "DISMISSED" ? (
          <Select
            className="w-36"
            value={i.status}
            onChange={(e) =>
              update.mutate({ id: i.id, status: e.target.value })
            }
          >
            {[
              "PROPOSED",
              "ACCEPTED",
              "IN_PROGRESS",
              "COMPLETED",
              "DISMISSED",
            ].map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-2xs text-ink-faint">
            {i.reviewedBy?.name ?? ""}
          </span>
        ),
    },
  ];

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line p-3">
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">All statuses</option>
          {[
            "PROPOSED",
            "ACCEPTED",
            "IN_PROGRESS",
            "COMPLETED",
            "DISMISSED",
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
        rowKey={(i) => i.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No interventions"
        emptyMessage="Generate suggestions from a student's analysis to create one."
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

// ---------------------------------------------------------------- class analysis
function ClassesTab() {
  const [examId, setExamId] = useState("");

  const { data: exams } = useQuery({
    queryKey: ["examinations"],
    queryFn: () => apiList<any>("/examinations"),
  });

  const { data, isLoading } = useQuery({
    queryKey: ["analytics", "classes", examId],
    queryFn: () => apiGet<any[]>(`/analytics/examinations/${examId}/classes`),
    enabled: !!examId,
  });

  return (
    <div className="p-4">
      <div className="mb-4 max-w-sm">
        <Field label="Examination">
          <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
            <option value="">Select an examination…</option>
            {exams?.data?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {!examId ? (
        <EmptyState title="Select an examination" illustration="results" />
      ) : isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : !data?.length ? (
        <EmptyState
          title="No subject marks for this examination"
          illustration="results"
        />
      ) : (
        <div className="space-y-4">
          {data.map((c) => (
            <div key={c.classId} className="rounded-lg border border-line">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
                <p className="text-[13px] font-semibold">
                  {c.className ?? "Class"}
                </p>
                <div className="flex items-center gap-2">
                  <Badge tone="gold">
                    Mean {formatPercent(c.classMeanPercent)}
                  </Badge>
                  <Badge tone="neutral">{c.studentsAssessed} assessed</Badge>
                </div>
              </div>
              <div className="grid gap-4 p-3 lg:grid-cols-[1fr_240px]">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th className="text-right">Average</th>
                      <th className="text-right">Pass rate</th>
                      <th className="text-right">Entered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.bySubject.map((s: any) => (
                      <tr key={s.subjectId}>
                        <td>{s.subject}</td>
                        <td className="text-right">
                          {formatPercent(s.averagePercent)}
                        </td>
                        <td className="text-right">
                          {formatPercent(s.passRate)}
                        </td>
                        <td className="text-right text-xs text-ink-muted">
                          {s.entered}/{s.expected}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div>
                  <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                    Distribution
                  </p>
                  <DonutChart
                    size={150}
                    data={[
                      { name: "75%+", value: c.distribution.above75 },
                      { name: "50–75%", value: c.distribution.between50and75 },
                      { name: "Below 50%", value: c.distribution.below50 },
                    ]}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
