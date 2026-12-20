import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  MessagesSquare,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { apiGet, qs } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
  Tabs,
} from "../../components/ui";
import { formatCurrency, formatDate, formatPercent } from "../../lib/utils";
import { useParent } from "../../context/ParentContext";
import { PayFeesDialog } from "./ParentFees";
import { ParentReportCard } from "./ParentAcademics";

/**
 * Parent dashboard: a selector across linked children, then an overview of the
 * selected child's attendance, academics, fees and school life.
 */
export default function ParentHome() {
  const { children, selectedChild, selectChild } = useParent();
  const [tab, setTab] = useState<"overview" | "academics" | "finance">(
    "overview",
  );
  const [payOpen, setPayOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const childId = selectedChild?.id;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["parent", "overview", childId],
    queryFn: () => apiGet<any>(`/parent/children/${childId}/overview`),
    enabled: !!childId,
  });

  const { data: announcements } = useQuery({
    queryKey: ["parent", "announcements"],
    queryFn: () => apiGet<any>(`/parent/announcements${qs({ pageSize: 4 })}`),
  });

  if (!children.length) {
    return (
      <Card className="mx-auto mt-10 max-w-md">
        <EmptyState
          title="No children linked yet"
          message="Ask the school office to link your child's record to your account, then refresh this page."
          illustration="students"
        />
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="My children"
        description="Attendance, results, fees and school news for each of your children."
        actions={
          <Button
            variant="secondary"
            icon={<MessagesSquare size={15} />}
            onClick={() => window.location.assign("/parent/messages")}
          >
            Message a teacher
          </Button>
        }
      />

      <ChildSwitcher
        children={children}
        selectedId={selectedChild?.id ?? null}
        onSelect={selectChild}
      />

      {error ? (
        <Card>
          <ErrorState
            message={(error as Error).message}
            onRetry={() => void refetch()}
          />
        </Card>
      ) : isLoading || !data ? (
        <Card>
          <LoadingSkeleton rows={6} />
        </Card>
      ) : (
        <>
          <div className="mt-4">
            <StatGrid>
              <StatCard
                label="Attendance (30 days)"
                value={
                  data.attendance.rate === null
                    ? "Not recorded"
                    : formatPercent(data.attendance.rate)
                }
                icon={CalendarDays}
                tone={
                  data.attendance.rate !== null && data.attendance.rate < 80
                    ? "danger"
                    : "success"
                }
                hint={`${data.attendance.absences} absence${data.attendance.absences === 1 ? "" : "s"}`}
              />
              <StatCard
                label="Latest mean score"
                value={
                  data.academics?.currentMeanPercent === null ||
                  data.academics === null
                    ? "—"
                    : formatPercent(data.academics?.currentMeanPercent)
                }
                icon={Award}
                tone="gold"
                hint={
                  data.academics?.trend === "IMPROVING"
                    ? "Improving"
                    : data.academics?.trend === "DECLINING"
                      ? "Declining"
                      : "Stable"
                }
              />
              <StatCard
                label="Fee balance"
                value={formatCurrency(data.finance?.balance ?? 0)}
                icon={Wallet}
                tone={(data.finance?.balance ?? 0) > 0 ? "danger" : "success"}
                hint={`Paid ${formatCurrency(data.finance?.totalPaid ?? 0)}`}
              />
              <StatCard
                label="Class"
                value={data.student.class?.name ?? "Unassigned"}
                icon={GraduationCap}
                tone="brand"
                hint={data.student.admissionNumber}
              />
            </StatGrid>
          </div>

          <Card className="mt-4">
            <div className="px-3 pt-1">
              <Tabs
                tabs={[
                  { value: "overview", label: "Overview" },
                  { value: "academics", label: "Academics" },
                  { value: "finance", label: "Fees" },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>

            {tab === "overview" && (
              <div className="grid gap-4 p-4 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">
                    Recent attendance
                  </h3>
                  {!data.attendance.recent.length ? (
                    <EmptyState title="No records yet" illustration="data" />
                  ) : (
                    <ul className="divide-y divide-line/70 rounded-lg border border-line">
                      {data.attendance.recent.slice(0, 8).map((r: any) => (
                        <li
                          key={r.id}
                          className="flex items-center justify-between px-3 py-2"
                        >
                          <span className="text-[13px]">
                            {formatDate(r.date, {
                              weekday: "short",
                              day: "2-digit",
                              month: "short",
                            })}
                          </span>
                          <div className="flex items-center gap-2">
                            {r.reason && (
                              <span className="text-2xs text-ink-muted">
                                {r.reason}
                              </span>
                            )}
                            <StatusBadge status={r.status} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-semibold">Discipline</h3>
                  {!data.discipline.length ? (
                    <div className="flex items-center gap-2 rounded-lg border border-line bg-canvas/60 px-3 py-4">
                      <CheckCircle2 size={16} className="text-success" />
                      <p className="text-[13px] text-ink-muted">
                        No open disciplinary cases.
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {data.discipline.map((d: any) => (
                        <li
                          key={d.id}
                          className="rounded-lg border border-line p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[13px] font-semibold">
                              {d.category}
                            </p>
                            <StatusBadge status={d.status} />
                          </div>
                          <p className="mt-1 text-2xs text-ink-muted">
                            {formatDate(d.occurredAt)} · {d.severity}
                          </p>
                          {d.resolution && (
                            <p className="mt-1 text-xs text-ink-muted">
                              {d.resolution}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  <h3 className="mb-2 mt-4 text-sm font-semibold">
                    Upcoming events
                  </h3>
                  {!data.events.length ? (
                    <p className="text-xs text-ink-muted">
                      No events scheduled.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {data.events.map((e: any) => (
                        <li
                          key={e.id}
                          className="flex items-center justify-between text-[13px]"
                        >
                          <span>{e.title}</span>
                          <span className="text-2xs text-ink-muted">
                            {formatDate(e.startsAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {tab === "academics" && (
              <div className="p-4">
                {!data.academics ? (
                  <EmptyState
                    title="No published results yet"
                    message="Results appear here once the school publishes them."
                    illustration="results"
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          data.academics.risk === "HIGH"
                            ? "danger"
                            : data.academics.risk === "MODERATE"
                              ? "warning"
                              : "success"
                        }
                      >
                        {data.academics.risk} risk
                      </Badge>
                      {data.academics.trend !== "UNKNOWN" && (
                        <Badge
                          tone={
                            data.academics.trend === "IMPROVING"
                              ? "success"
                              : data.academics.trend === "DECLINING"
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {data.academics.trend === "IMPROVING" ? (
                            <TrendingUp size={11} />
                          ) : data.academics.trend === "DECLINING" ? (
                            <TrendingDown size={11} />
                          ) : null}
                          {data.academics.trend}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setReportOpen(true)}
                      >
                        <BookOpen size={14} /> View report card
                      </Button>
                    </div>

                    {data.academics.weakSubjects?.length > 0 && (
                      <div className="rounded-lg border border-warning/30 bg-warning/5 p-3">
                        <p className="text-xs font-semibold text-[#9A6B0F]">
                          Subjects needing support
                        </p>
                        <p className="mt-1 text-xs text-ink-muted">
                          {data.academics.weakSubjects
                            .map(
                              (s: any) =>
                                `${s.subject} (${formatPercent(s.percent)})`,
                            )
                            .join(", ")}
                        </p>
                      </div>
                    )}

                    {data.academics.examinations.map((exam: any) => (
                      <div
                        key={exam.examinationId}
                        className="rounded-lg border border-line"
                      >
                        <div className="flex items-center justify-between border-b border-line px-3 py-2">
                          <p className="text-[13px] font-semibold">
                            {exam.title}
                          </p>
                          <Badge tone="gold">
                            Mean {formatPercent(exam.meanPercent)}
                          </Badge>
                        </div>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Subject</th>
                              <th className="text-right">Score</th>
                              <th className="text-right">Percent</th>
                              <th>Grade</th>
                            </tr>
                          </thead>
                          <tbody>
                            {exam.subjects.map((s: any) => (
                              <tr key={s.subjectId}>
                                <td>{s.subject}</td>
                                <td className="text-right">
                                  {s.score ?? "—"}/{s.maxScore}
                                </td>
                                <td className="text-right">
                                  {formatPercent(s.percent)}
                                </td>
                                <td>
                                  {s.grade ? (
                                    <Badge tone="brand">{s.grade}</Badge>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "finance" && (
              <div className="p-4">
                {!data.finance ? (
                  <EmptyState title="No fee account" illustration="data" />
                ) : (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <SummaryTile
                        label="Billed"
                        value={formatCurrency(data.finance.totalBilled)}
                      />
                      <SummaryTile
                        label="Paid"
                        value={formatCurrency(data.finance.totalPaid)}
                        tone="success"
                      />
                      <SummaryTile
                        label="Balance"
                        value={formatCurrency(data.finance.balance)}
                        tone={data.finance.balance > 0 ? "danger" : "success"}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => setPayOpen(true)}>
                        <Wallet size={15} /> Pay with M-Pesa
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => navigateTo("/parent/fees")}
                      >
                        <Receipt size={15} /> Statement & receipts
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card className="mt-4">
            <CardHeader
              title="Latest announcements"
              action={
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => navigateTo("/parent/announcements")}
                >
                  View all <ChevronRight size={14} />
                </Button>
              }
            />
            {!announcements?.data?.length ? (
              <EmptyState title="No announcements" illustration="results" />
            ) : (
              <ul className="divide-y divide-line/70">
                {announcements.data.map((a: any) => (
                  <li key={a.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold">{a.title}</p>
                      <span className="shrink-0 text-2xs text-ink-muted">
                        {formatDate(a.publishedAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                      {a.body}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {selectedChild && (
        <>
          <PayFeesDialog
            open={payOpen}
            onClose={() => setPayOpen(false)}
            child={selectedChild}
            balance={data?.finance?.balance ?? 0}
            onPaid={() => void refetch()}
          />
          <ParentReportCard
            open={reportOpen}
            onClose={() => setReportOpen(false)}
            studentId={selectedChild.id}
            studentName={`${selectedChild.firstName} ${selectedChild.lastName}`}
          />
        </>
      )}
    </div>
  );
}

function navigateTo(path: string) {
  window.location.assign(path);
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "danger";
}) {
  const color =
    tone === "success"
      ? "text-success"
      : tone === "danger"
        ? "text-danger"
        : "text-ink";
  return (
    <div className="rounded-lg border border-line p-3">
      <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </p>
      <p className={`mt-1 text-lg font-bold ${color}`}>{value}</p>
    </div>
  );
}

function ChildSwitcher({
  children,
  selectedId,
  onSelect,
}: {
  children: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
    class?: { name: string } | null;
    photoUrl?: string | null;
  }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {children.map((c) => {
        const active = c.id === selectedId;
        return (
          <button
            key={c.id}
            onClick={() => onSelect(c.id)}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
              active
                ? "border-brand bg-brand-soft ring-1 ring-brand/20"
                : "border-line bg-surface hover:border-brand/40"
            }`}
            aria-pressed={active}
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-xs font-bold text-white">
              {c.firstName[0]}
              {c.lastName[0]}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-ink">
                {c.firstName} {c.lastName}
              </span>
              <span className="block text-2xs text-ink-muted">
                {c.class?.name ?? "No class"} · {c.admissionNumber}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
