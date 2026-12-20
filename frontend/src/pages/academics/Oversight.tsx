import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Layers, Search } from "lucide-react";
import { apiGet } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { ResourcePage } from "../shared/ResourcePage";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from "../../components/ui";
import { formatDate, formatPercent, titleCase } from "../../lib/utils";

// ---------------------------------------------------------------- Curriculum
export function Curriculum() {
  const { data, isLoading } = useQuery({
    queryKey: ["syllabus-coverage"],
    queryFn: () =>
      apiGet<{ subjects: any[]; overall: number }>(
        "/academic/syllabus-coverage",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Curriculum & syllabus"
        description="Track syllabus coverage across subjects and classes."
      />

      <StatGrid>
        <StatCard
          label="Overall coverage"
          value={formatPercent(data?.overall)}
          icon={Layers}
          tone="gold"
        />
        <StatCard
          label="Subjects tracked"
          value={data?.subjects.length ?? 0}
          icon={Layers}
        />
        <StatCard
          label="Subjects behind"
          value={data?.subjects.filter((s) => s.behind > 0).length ?? 0}
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Fully covered"
          value={
            data?.subjects.filter((s) => s.coveragePercent >= 100).length ?? 0
          }
          icon={Layers}
          tone="success"
        />
      </StatGrid>

      <Card className="mt-4">
        <CardHeader
          title="Coverage by subject"
          description="Completed topics as a share of the syllabus"
        />
        {isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : !data?.subjects.length ? (
          <EmptyState
            title="No syllabus data"
            message="Create syllabi and record topic coverage to see progress."
            illustration="data"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Department</th>
                  <th>Topics</th>
                  <th>Completed</th>
                  <th>Behind</th>
                  <th>Coverage</th>
                </tr>
              </thead>
              <tbody>
                {data.subjects.map((s) => (
                  <tr key={s.subjectId}>
                    <td className="font-medium">{s.subject}</td>
                    <td className="text-xs text-ink-muted">{s.department}</td>
                    <td>{s.total}</td>
                    <td>
                      <Badge tone="success">{s.completed}</Badge>
                    </td>
                    <td>
                      {s.behind > 0 ? (
                        <Badge tone="danger">{s.behind}</Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-line">
                          <div
                            className={`h-full rounded-full ${s.coveragePercent >= 75 ? "bg-success" : s.coveragePercent >= 40 ? "bg-warning" : "bg-danger"}`}
                            style={{
                              width: `${Math.min(100, s.coveragePercent)}%`,
                            }}
                          />
                        </div>
                        <span className="text-2xs font-semibold">
                          {formatPercent(s.coveragePercent, 0)}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Inspections
export function Inspections() {
  return (
    <ResourcePage<any>
      breadcrumb="Academics"
      title="Examination inspections"
      description="Inspect examination preparation, record findings and track corrections."
      endpoint="/academic/inspections"
      paginated={false}
      searchPlaceholder="Search inspections…"
      rowKey={(i) => i.id}
      emptyTitle="No inspections"
      emptyMessage="Schedule an inspection to begin quality assurance."
      columns={[
        {
          key: "examination",
          header: "Examination",
          render: (i) => (
            <span className="font-semibold text-ink">
              {i.examination?.title}
            </span>
          ),
        },
        {
          key: "inspector",
          header: "Inspector",
          render: (i) => i.inspector?.name ?? "—",
        },
        {
          key: "scheduledFor",
          header: "Scheduled",
          render: (i) => (
            <span className="text-xs">{formatDate(i.scheduledFor)}</span>
          ),
        },
        {
          key: "findings",
          header: "Findings",
          render: (i) => (
            <Badge tone={i.findings?.length ? "warning" : "neutral"}>
              {i.findings?.length ?? 0}
            </Badge>
          ),
        },
        {
          key: "status",
          header: "Status",
          render: (i) => <StatusBadge status={i.status} />,
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Department reports
export function DepartmentReports() {
  return (
    <ResourcePage<any>
      breadcrumb="Academics"
      title="Department reports"
      description="Reports submitted by departments to the academic office."
      endpoint="/academic/department-reports"
      paginated={false}
      searchPlaceholder="Search reports…"
      rowKey={(r) => r.id}
      emptyTitle="No department reports"
      emptyMessage="Department HODs submit reports here."
      columns={[
        {
          key: "title",
          header: "Report",
          render: (r) => (
            <span className="font-semibold text-ink">{r.title}</span>
          ),
        },
        {
          key: "department",
          header: "Department",
          render: (r) => <Badge tone="brand">{r.department?.name}</Badge>,
        },
        { key: "period", header: "Period", render: (r) => r.period ?? "—" },
        {
          key: "author",
          header: "Submitted by",
          render: (r) => r.author?.name ?? "—",
        },
        {
          key: "createdAt",
          header: "Date",
          render: (r) => (
            <span className="text-xs">{formatDate(r.createdAt)}</span>
          ),
        },
        {
          key: "status",
          header: "Status",
          render: (r) => <StatusBadge status={r.status} />,
        },
      ]}
    />
  );
}
