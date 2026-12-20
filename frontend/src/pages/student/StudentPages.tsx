import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  Award,
  BookMarked,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Dumbbell,
  TrendingUp,
} from "lucide-react";
import { apiGet, apiPost, RequestError } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { AreaTrend, ChartCard } from "../../components/data/Charts";
import { useAuth } from "../../context/AuthContext";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
  Tabs,
  useToast,
} from "../../components/ui";
import {
  formatCurrency,
  formatDate,
  formatPercent,
  titleCase,
} from "../../lib/utils";
import { useState } from "react";

// ---------------------------------------------------------------- Attendance
export function MyAttendance() {
  const { data, isLoading } = useQuery({
    queryKey: ["attendance", "me"],
    queryFn: () => apiGet<{ records: any[]; rate: number }>("/attendance/me"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Learning"
        title="My attendance"
        description="Your daily attendance record."
      />
      <StatGrid>
        <StatCard
          label="Attendance rate"
          value={formatPercent(data?.rate)}
          icon={TrendingUp}
          tone="success"
        />
        <StatCard
          label="Days recorded"
          value={data?.records.length ?? 0}
          icon={CalendarDays}
        />
        <StatCard
          label="Present"
          value={
            data?.records.filter((r) => r.status === "PRESENT").length ?? 0
          }
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Absent"
          value={data?.records.filter((r) => r.status === "ABSENT").length ?? 0}
          icon={Clock}
          tone="danger"
        />
      </StatGrid>

      <Card className="mt-4">
        <CardHeader
          title="Attendance history"
          description="Most recent records first"
        />
        {isLoading ? (
          <LoadingSkeleton rows={8} />
        ) : !data?.records.length ? (
          <EmptyState
            title="No attendance records"
            message="Your attendance will appear here once recorded."
           illustration="results" />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.records.slice(0, 60).map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <span className="text-[13px] text-ink">
                  {formatDate(r.date, {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
                <StatusBadge status={r.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Results
export function MyResults() {
  const { data, isLoading } = useQuery({
    queryKey: ["results", "mine"],
    queryFn: () => apiGet<any[]>("/examinations/my-results"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Learning"
        title="My results"
        description="Published examination results."
      />
      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={6} />
        </Card>
      ) : !data?.length ? (
        <Card>
          <EmptyState
            title="No published results"
            message="Results appear here once your teachers publish them."
            illustration="data"
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {data.map((exam) => (
            <Card key={exam.examination.id}>
              <CardHeader
                title={exam.examination.title}
                description={`${titleCase(exam.examination.type)} · ${formatDate(exam.examination.startsAt)}`}
                action={
                  <Badge tone="gold">
                    Average {formatPercent(exam.average)}
                  </Badge>
                }
              />
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Score</th>
                      <th>Percent</th>
                      <th>Grade</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exam.subjects.map((s: any, i: number) => (
                      <tr key={i}>
                        <td className="font-medium">{s.subject}</td>
                        <td>
                          {s.score ?? "—"} / {s.maxScore}
                        </td>
                        <td>{formatPercent(s.percent)}</td>
                        <td>
                          {s.grade ? (
                            <Badge tone="brand">{s.grade}</Badge>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="text-xs text-ink-muted">
                          {s.remarks ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Library
export function MyLibrary() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"loans" | "requests" | "history">("loans");

  const { data, isLoading } = useQuery({
    queryKey: ["library", "my"],
    queryFn: () => apiGet<any>("/library/my"),
  });

  const cancelRequest = useMutation({
    mutationFn: (id: string) =>
      apiPost(`/library/requests/${id}/review`, { decision: "REJECTED" }),
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not cancel",
        "error",
      ),
  });

  const requestRenewal = useMutation({
    mutationFn: (id: string) => apiPost(`/library/loans/${id}/renew`),
    onSuccess: () => {
      push("Renewal requested");
      void queryClient.invalidateQueries({ queryKey: ["library", "my"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not request a renewal",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Library"
        title="My library"
        description="Your loans, reservations and borrowing history."
      />

      <StatGrid>
        <StatCard
          label="Active loans"
          value={data?.loans?.length ?? 0}
          icon={BookMarked}
        />
        <StatCard
          label="Due soon"
          value={
            data?.loans?.filter(
              (l: any) =>
                new Date(l.dueAt) < new Date(Date.now() + 3 * 86400000),
            ).length ?? 0
          }
          icon={Clock}
          tone="warning"
        />
        <StatCard
          label="Reservations"
          value={data?.reservations?.length ?? 0}
          icon={BookOpen}
          tone="info"
        />
        <StatCard
          label="Pending requests"
          value={
            data?.requests?.filter((r: any) => r.status === "PENDING").length ??
            0
          }
          icon={CheckCircle2}
          tone="gold"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              {
                value: "loans",
                label: "Active loans",
                count: data?.loans?.length,
              },
              {
                value: "requests",
                label: "Requests",
                count: data?.requests?.length,
              },
              {
                value: "history",
                label: "History",
                count: data?.history?.length,
              },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : tab === "loans" ? (
          !data?.loans?.length ? (
            <EmptyState
              title="No active loans"
              message="Borrow a book from the library catalogue."
              illustration="loans"
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.loans.map((l: any) => {
                const overdue = new Date(l.dueAt) < new Date();
                return (
                  <li
                    key={l.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-ink">
                        {l.book.title}
                      </p>
                      <p className="text-2xs text-ink-muted">
                        Copy {l.copy.copyCode} · Due {formatDate(l.dueAt)}
                        {l.fine && l.fine.amount > 0
                          ? ` · Fine ${formatCurrency(l.fine.amount)}`
                          : ""}
                      </p>
                    </div>
                    <StatusBadge status={overdue ? "OVERDUE" : l.status} />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => requestRenewal.mutate(l.id)}
                    >
                      Renew
                    </Button>
                  </li>
                );
              })}
            </ul>
          )
        ) : tab === "requests" ? (
          !data?.requests?.length ? (
            <EmptyState
              title="No borrowing requests"
              message="Request a book from the catalogue."
             illustration="loans" />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.requests.map((r: any) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {r.book.title}
                    </p>
                    <p className="text-2xs text-ink-muted">
                      Requested {formatDate(r.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          )
        ) : !data?.history?.length ? (
          <EmptyState
            title="No borrowing history"
            message="Returned books will appear here."
           illustration="loans" />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.history.map((l: any) => (
              <li
                key={l.id}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] text-ink">
                    {l.book.title}
                  </p>
                  <p className="text-2xs text-ink-muted">
                    Returned {formatDate(l.returnedAt)}
                  </p>
                </div>
                <StatusBadge status={l.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data?.reservations?.length ? (
        <Card className="mt-4">
          <CardHeader
            title="Reservations"
            description="Books you have reserved"
          />
          <ul className="divide-y divide-line/70">
            {data.reservations.map((r: any) => (
              <li
                key={r.id}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <span className="text-[13px]">{r.book.title}</span>
                <StatusBadge status={r.status} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Sports
export function MySports() {
  const { data, isLoading } = useQuery({
    queryKey: ["sports", "my"],
    queryFn: () => apiGet<any[]>("/sports/my"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="School life"
        title="My sports"
        description="Teams you belong to and upcoming fixtures."
      />
      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={4} />
        </Card>
      ) : !data?.length ? (
        <Card>
          <EmptyState
            title="Not in any team"
            message="Join a sports team to see your fixtures here."
            illustration="students"
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((m) => (
            <Card key={m.id}>
              <CardHeader
                title={m.team.name}
                description={m.team.sport.name}
                action={<Badge tone="brand">{m.position ?? "Member"}</Badge>}
              />
              <div className="p-4">
                <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Upcoming fixtures
                </p>
                {!m.team.fixtures?.length ? (
                  <p className="text-xs text-ink-muted">
                    No fixtures scheduled.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {m.team.fixtures.map((f: any) => (
                      <li
                        key={f.id}
                        className="flex items-center justify-between text-[13px]"
                      >
                        <span>vs {f.opponent}</span>
                        <span className="text-2xs text-ink-muted">
                          {formatDate(f.scheduledAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Statement
export function MyStatement() {
  const { data, isLoading } = useQuery({
    queryKey: ["finance", "my-statement"],
    queryFn: () => apiGet<any>("/my-statement"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Account"
        title="Fee statement"
        description="Your fee balance and payment history."
      />
      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={4} />
        </Card>
      ) : !data ? (
        <Card>
          <EmptyState
            title="No fee account"
            message="Your fee statement has not been created yet."
           illustration="data" />
        </Card>
      ) : (
        <>
          <StatGrid>
            <StatCard
              label="Total billed"
              value={formatCurrency(data.totalBilled)}
              icon={CalendarDays}
            />
            <StatCard
              label="Total paid"
              value={formatCurrency(data.totalPaid)}
              icon={CheckCircle2}
              tone="success"
            />
            <StatCard
              label="Balance"
              value={formatCurrency(data.balance)}
              icon={TrendingUp}
              tone={data.balance > 0 ? "danger" : "success"}
            />
          </StatGrid>
          <Card className="mt-4">
            <CardHeader
              title="Payments"
              description="Confirmed payments and receipts"
            />
            {!data.payments?.length ? (
              <EmptyState title="No payments recorded"  illustration="data" />
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Reference</th>
                      <th>Method</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td className="text-xs">{formatDate(p.paidAt)}</td>
                        <td className="font-mono text-2xs">{p.reference}</td>
                        <td>{p.method.replace("_", " ")}</td>
                        <td className="text-right font-semibold">
                          {formatCurrency(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- My progress
/**
 * The student's own academic picture: trend, strengths, and the support the
 * school recommends. Recommendations are advisory and marked as such.
 */
export function MyProgress() {
  const { user } = useAuth();
  const studentId = user?.studentId;

  const { data: progress, isLoading: loading } = useQuery({
    queryKey: ["analytics", "me", studentId],
    queryFn: () => apiGet<any>(`/analytics/students/${studentId}`),
    enabled: !!studentId,
  });

  const trend =
    progress?.examinations?.map((e: any) => ({
      exam: e.title.length > 14 ? `${e.title.slice(0, 14)}…` : e.title,
      mean: e.meanPercent,
    })) ?? [];

  return (
    <div>
      <PageHeader
        breadcrumb="Learning"
        title="My progress"
        description="How your results are trending, and where extra support will help most."
      />

      {loading || !progress ? (
        <Card>
          <LoadingSkeleton rows={6} />
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                Latest mean
              </p>
              <p className="mt-1 text-2xl font-bold text-ink">
                {formatPercent(progress.currentMeanPercent)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                Change
              </p>
              <p className="mt-1 text-2xl font-bold text-ink">
                {progress.changePoints === null
                  ? "—"
                  : `${progress.changePoints >= 0 ? "+" : ""}${progress.changePoints} pts`}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                Attendance
              </p>
              <p className="mt-1 text-2xl font-bold text-ink">
                {progress.attendancePercent === null
                  ? "—"
                  : formatPercent(progress.attendancePercent)}
              </p>
            </Card>
          </div>

          {trend.length > 1 && (
            <ChartCard title="Your mean score over time" description="Across published examinations">
              <AreaTrend data={trend} xKey="exam" series={[{ key: "mean", name: "Mean %" }]} />
            </ChartCard>
          )}

          <Card>
            <CardHeader title="Where to focus" description="Based on your latest published results" />
            <div className="grid gap-4 p-4 md:grid-cols-2">
              <div>
                <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Growth areas
                </p>
                {!progress.weakSubjects.length ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    None of your subjects are below the class average. Keep it up.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {progress.weakSubjects.map((s: any) => (
                      <li key={s.subject} className="flex justify-between text-[13px]">
                        <span>{s.subject}</span>
                        <span className="font-semibold text-danger">
                          {formatPercent(s.percent)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Strengths
                </p>
                {!progress.strongSubjects.length ? (
                  <p className="mt-1 text-xs text-ink-muted">Keep building consistency.</p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {progress.strongSubjects.map((s: any) => (
                      <li key={s.subject} className="flex justify-between text-[13px]">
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
          </Card>

          <Card>
            <CardHeader
              title="Support plan"
              description="Your teachers may adjust these recommendations"
            />
            {!progress.interventions?.length ? (
              <EmptyState
                title="No support plan yet"
                message="Your teachers will add recommendations here when they are needed."
                illustration="results"
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {progress.interventions.map((i: any) => (
                  <li key={i.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold">{i.title}</p>
                      <StatusBadge status={i.status} />
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">{i.recommendation}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="border-t border-line px-4 py-2 text-2xs text-ink-faint">
              Recommendations are advisory and reviewed by your teachers.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
