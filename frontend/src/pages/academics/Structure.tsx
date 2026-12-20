import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../services/api";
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
import { formatDate } from "../../lib/utils";
import type {
  AcademicYear,
  ClassGroup,
  Department,
  Subject,
} from "../../types";

export function Departments() {
  return (
    <ResourcePage<Department>
      breadcrumb="School"
      title="Departments"
      description="Subject departments, their HODs, subjects and staffing."
      endpoint="/departments"
      paginated={false}
      searchPlaceholder="Search departments…"
      rowKey={(d) => d.id}
      emptyTitle="No departments"
      emptyMessage="Create departments to organise subjects and staff."
      columns={[
        {
          key: "name",
          header: "Department",
          render: (d) => (
            <span className="font-semibold text-ink">{d.name}</span>
          ),
        },
        {
          key: "code",
          header: "Code",
          render: (d) => (
            <span className="font-mono text-xs">{d.code ?? "—"}</span>
          ),
        },
        {
          key: "hod",
          header: "Head of department",
          render: (d) => {
            const hod = d.staff?.find((s) => (s as any).isHod) ?? d.staff?.[0];
            return hod ? (
              `${hod.staff.firstName} ${hod.staff.lastName}`
            ) : (
              <span className="text-ink-faint">Unassigned</span>
            );
          },
        },
        {
          key: "subjects",
          header: "Subjects",
          render: (d) => (
            <Badge tone="neutral">{d._count?.subjects ?? 0}</Badge>
          ),
        },
        {
          key: "staff",
          header: "Staff",
          render: (d) => <Badge tone="brand">{d._count?.staff ?? 0}</Badge>,
        },
        {
          key: "status",
          header: "Status",
          render: (d) => (
            <StatusBadge status={d.isActive ? "ACTIVE" : "INACTIVE"} />
          ),
        },
      ]}
    />
  );
}

export function Subjects() {
  return (
    <ResourcePage<Subject>
      breadcrumb="School"
      title="Subjects"
      description="All subjects offered, grouped by department."
      endpoint="/subjects"
      paginated={false}
      searchPlaceholder="Search subjects…"
      rowKey={(s) => s.id}
      emptyTitle="No subjects"
      columns={[
        {
          key: "name",
          header: "Subject",
          render: (s) => (
            <span className="font-semibold text-ink">{s.name}</span>
          ),
        },
        {
          key: "code",
          header: "Code",
          render: (s) => <span className="font-mono text-xs">{s.code}</span>,
        },
        {
          key: "department",
          header: "Department",
          render: (s) => s.department?.name ?? "—",
        },
        {
          key: "assignments",
          header: "Teacher assignments",
          render: (s) => (
            <Badge tone="neutral">{s._count?.assignments ?? 0}</Badge>
          ),
        },
        {
          key: "status",
          header: "Status",
          render: (s) => (
            <StatusBadge status={s.isActive ? "ACTIVE" : "INACTIVE"} />
          ),
        },
      ]}
    />
  );
}

export function Classes() {
  return (
    <ResourcePage<ClassGroup>
      breadcrumb="School"
      title="Classes"
      description="Class groups, streams and class teachers."
      endpoint="/classes"
      paginated={false}
      searchPlaceholder="Search classes…"
      rowKey={(c) => c.id}
      emptyTitle="No classes"
      columns={[
        {
          key: "name",
          header: "Class",
          render: (c) => (
            <span className="font-semibold text-ink">{c.name}</span>
          ),
        },
        {
          key: "yearLevel",
          header: "Year",
          render: (c) => (c.yearLevel ? `Form ${c.yearLevel}` : "—"),
        },
        { key: "stream", header: "Stream", render: (c) => c.stream ?? "—" },
        {
          key: "classTeacher",
          header: "Class teacher",
          render: (c) =>
            c.classTeacher ? (
              `${c.classTeacher.firstName} ${c.classTeacher.lastName}`
            ) : (
              <span className="text-ink-faint">Unassigned</span>
            ),
        },
        {
          key: "students",
          header: "Students",
          render: (c) => <Badge tone="brand">{c._count?.students ?? 0}</Badge>,
        },
        {
          key: "status",
          header: "Status",
          render: (c) => (
            <StatusBadge status={c.isActive ? "ACTIVE" : "INACTIVE"} />
          ),
        },
      ]}
    />
  );
}

export function AcademicYears() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["academic-years"],
    queryFn: () => apiGet<AcademicYear[]>("/academic-years"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="School"
        title="Academic years & terms"
        description="The school calendar that anchors enrolment, examinations and fees."
      />
      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={4} />
        </Card>
      ) : error ? (
        <Card>
          <EmptyState
            title="Could not load academic years"
            message={(error as Error).message}
           illustration="results" />
        </Card>
      ) : !data?.length ? (
        <Card>
          <EmptyState
            title="No academic years"
            message="Create an academic year to begin."
           illustration="results" />
        </Card>
      ) : (
        <div className="space-y-3">
          {data.map((year) => (
            <Card key={year.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    {year.name}
                    {year.isCurrent && <Badge tone="gold">Current</Badge>}
                  </span>
                }
                description={`${formatDate(year.startDate)} – ${formatDate(year.endDate)}`}
              />
              <div className="grid gap-2 p-4 sm:grid-cols-3">
                {year.terms.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-lg border border-line bg-canvas/50 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-[13px] font-semibold text-ink">
                        {t.name}
                      </p>
                      {t.isCurrent && <Badge tone="gold">Current</Badge>}
                    </div>
                    <p className="mt-1 text-2xs text-ink-muted">
                      {formatDate(t.startDate)} – {formatDate(t.endDate)}
                    </p>
                  </div>
                ))}
                {!year.terms.length && (
                  <p className="text-xs text-ink-muted">No terms defined.</p>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
