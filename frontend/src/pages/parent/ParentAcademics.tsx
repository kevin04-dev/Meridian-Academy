import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  BookOpen,
  Download,
  Printer,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { apiGet, downloadFile } from "../../services/api";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatusBadge,
  Tabs,
} from "../../components/ui";
import { AreaTrend, ChartCard } from "../../components/data/Charts";
import { formatDate, formatPercent } from "../../lib/utils";
import { useParent } from "../../context/ParentContext";
import { ReportCardDocument } from "../../components/reports/ReportCardDocument";

export default function ParentAcademics() {
  const { selectedChild, children, selectChild } = useParent();
  const [tab, setTab] = useState<"results" | "progress">("results");
  const [reportOpen, setReportOpen] = useState(false);
  const childId = selectedChild?.id;

  const { data: results, isLoading } = useQuery({
    queryKey: ["parent", "results", childId],
    queryFn: () => apiGet<any[]>(`/parent/children/${childId}/results`),
    enabled: !!childId,
  });

  const { data: progress } = useQuery({
    queryKey: ["parent", "progress", childId],
    queryFn: () => apiGet<any>(`/parent/children/${childId}/progress`),
    enabled: !!childId,
  });

  if (!selectedChild) {
    return (
      <Card>
        <EmptyState title="No child selected" illustration="students" />
      </Card>
    );
  }

  const trendData =
    progress?.examinations?.map((e: any) => ({
      exam: e.title.length > 18 ? `${e.title.slice(0, 18)}…` : e.title,
      mean: e.meanPercent,
    })) ?? [];

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="Academic performance"
        description="Published results, progress over time and the printable report card."
        actions={
          <Button
            icon={<BookOpen size={15} />}
            onClick={() => setReportOpen(true)}
          >
            Report card
          </Button>
        }
      />

      {children.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {children.map((c) => (
            <button
              key={c.id}
              onClick={() => selectChild(c.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                c.id === childId
                  ? "border-brand bg-brand-soft text-brand"
                  : "border-line bg-surface text-ink-muted hover:border-brand/40"
              }`}
            >
              {c.firstName} {c.lastName}
            </button>
          ))}
        </div>
      )}

      <Card>
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "results", label: "Results" },
              { value: "progress", label: "Progress & insights" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === "results" ? (
          isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : !results?.length ? (
            <EmptyState
              title="No published results"
              message="Results appear here once the school publishes them."
              illustration="results"
            />
          ) : (
            <div className="space-y-4 p-4">
              {results.map((exam) => (
                <div
                  key={exam.examination.id}
                  className="rounded-lg border border-line"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
                    <div>
                      <p className="text-[13px] font-semibold">
                        {exam.examination.title}
                      </p>
                      <p className="text-2xs text-ink-muted">
                        {formatDate(exam.examination.startsAt)}
                      </p>
                    </div>
                    <Badge tone="gold">
                      Mean {formatPercent(exam.average)}
                    </Badge>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Subject</th>
                          <th className="text-right">Score</th>
                          <th className="text-right">Percent</th>
                          <th>Grade</th>
                          <th>Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exam.subjects.map((s: any, i: number) => (
                          <tr key={i}>
                            <td className="font-medium">{s.subject}</td>
                            <td className="text-right">
                              {s.score ?? "—"} / {s.maxScore}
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
                            <td className="text-xs text-ink-muted">
                              {s.remarks ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : !progress ? (
          <LoadingSkeleton rows={5} />
        ) : (
          <div className="space-y-4 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  progress.risk.level === "HIGH"
                    ? "danger"
                    : progress.risk.level === "MODERATE"
                      ? "warning"
                      : "success"
                }
              >
                {progress.risk.level} risk
              </Badge>
              <Badge
                tone={
                  progress.trend === "IMPROVING"
                    ? "success"
                    : progress.trend === "DECLINING"
                      ? "danger"
                      : "neutral"
                }
              >
                {progress.trend === "IMPROVING" ? (
                  <TrendingUp size={11} />
                ) : progress.trend === "DECLINING" ? (
                  <TrendingDown size={11} />
                ) : null}
                {progress.trend}
              </Badge>
              {progress.changePoints !== null && (
                <span className="text-xs text-ink-muted">
                  {progress.changePoints > 0 ? "+" : ""}
                  {progress.changePoints} points since the previous examination
                </span>
              )}
            </div>

            {trendData.length > 1 && (
              <ChartCard
                title="Mean score trend"
                description="Across published examinations"
              >
                <AreaTrend
                  data={trendData}
                  xKey="exam"
                  series={[{ key: "mean", name: "Mean %" }]}
                />
              </ChartCard>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-line p-3">
                <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Why this classification
                </p>
                <ul className="mt-2 space-y-1.5">
                  {progress.risk.reasons.map((r: string, i: number) => (
                    <li key={i} className="flex gap-2 text-xs text-ink-muted">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand" />
                      {r}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-line p-3">
                <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Subjects needing support
                </p>
                {!progress.weakSubjects.length ? (
                  <p className="mt-2 text-xs text-ink-muted">
                    No subjects are currently below the class average.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {progress.weakSubjects.map((s: any) => (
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
            </div>

            {progress.strongSubjects.length > 0 && (
              <div className="rounded-lg border border-success/30 bg-success/5 p-3">
                <p className="text-2xs font-bold uppercase tracking-wide text-success">
                  Strengths
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {progress.strongSubjects
                    .map(
                      (s: any) => `${s.subject} (${formatPercent(s.percent)})`,
                    )
                    .join(", ")}
                </p>
              </div>
            )}
          </div>
        )}
      </Card>

      <ParentReportCard
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        studentId={selectedChild.id}
        studentName={`${selectedChild.firstName} ${selectedChild.lastName}`}
      />
    </div>
  );
}

/**
 * Report card modal. Loads the student's published results and renders the
 * shared printable document. The PDF download uses the server-rendered file.
 */
export function ParentReportCard({
  open,
  onClose,
  studentId,
  studentName,
}: {
  open: boolean;
  onClose: () => void;
  studentId: string;
  studentName: string;
}) {
  const { data: results } = useQuery({
    queryKey: ["parent", "results", studentId],
    queryFn: () => apiGet<any[]>(`/parent/children/${studentId}/results`),
    enabled: open,
  });
  const { data: overview } = useQuery({
    queryKey: ["parent", "overview", studentId],
    queryFn: () => apiGet<any>(`/parent/children/${studentId}/overview`),
    enabled: open,
  });

  const latest = results?.[0];
  const exam = latest
    ? {
        title: latest.examination.title,
        date: latest.examination.startsAt,
        subjects: latest.subjects.map((s: any) => ({
          subject: s.subject,
          score: s.score,
          maxScore: s.maxScore,
          percent: s.percent,
          grade: s.grade,
          remarks: s.remarks,
        })),
        meanPercent: latest.average,
        totalScore: latest.subjects.reduce(
          (a: number, s: any) => a + (s.score ?? 0),
          0,
        ),
        totalMax: latest.subjects.reduce(
          (a: number, s: any) => a + s.maxScore,
          0,
        ),
        meanGrade: latest.subjects.find((s: any) => s.grade)?.grade ?? null,
      }
    : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Report card — ${studentName}`}
      size="xl"
    >
      <div className="no-print mb-3 flex justify-end gap-2">
        <Button
          variant="secondary"
          icon={<Download size={15} />}
          onClick={() =>
            void downloadFile(
              `/reports/report-card/${studentId}.pdf`,
              `report-card-${studentName.replace(/\s+/g, "-").toLowerCase()}.pdf`,
            )
          }
        >
          Download PDF
        </Button>
        <Button icon={<Printer size={15} />} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      {overview ? (
        <ReportCardDocument
          school={overview.school ?? null}
          student={overview.student}
          exam={exam}
          attendance={
            overview.attendance
              ? {
                  present: overview.attendance.recent.filter(
                    (r: any) => r.status === "PRESENT" || r.status === "LATE",
                  ).length,
                  total: overview.attendance.recent.length,
                  rate: overview.attendance.rate,
                }
              : null
          }
        />
      ) : (
        <LoadingSkeleton rows={8} />
      )}
    </Modal>
  );
}
