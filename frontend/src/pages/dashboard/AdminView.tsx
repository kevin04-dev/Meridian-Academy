import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  Library,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { StatCard } from "../../components/data/StatCard";
import { Bento, BentoItem, MetricTile } from "../../components/data/Bento";
import {
  BarSeries,
  ChartCard,
  DonutChart,
} from "../../components/data/Charts";
import { Card, CardHeader, EmptyState } from "../../components/ui";
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  relativeTime,
  titleCase,
} from "../../lib/utils";

/** Administrator dashboard — a bento grid led by a hero enrolment tile. */
export function AdminView({ data }: { data: any }) {
  const s = data.stats ?? {};
  const attendanceMarked = (s.studentAttendanceToday?.marked ?? 0) > 0;

  return (
    <Bento>
      {/* Hero: the one number that matters most to an administrator. */}
      <BentoItem span={4}>
        <StatCard
          hero
          label="Total students"
          value={s.totalStudents ?? 0}
          icon={GraduationCap}
          hint={`${s.totalClasses ?? 0} classes · ${s.totalDepartments ?? 0} departments`}
          spark={data.enrollmentByClass?.map((c: any) => c.students)}
        />
      </BentoItem>

      <BentoItem span={8}>
        <div className="grid h-full grid-cols-2 gap-3">
          <MetricTile
            label="Teaching staff"
            value={formatNumber(s.teachingStaff)}
            icon={<Users size={16} />}
            tone="info"
            hint={`${s.nonTeachingStaff ?? 0} non-teaching`}
          />
          <MetricTile
            label="Attendance today"
            value={
              attendanceMarked
                ? formatPercent(s.studentAttendanceToday.rate)
                : "—"
            }
            icon={<UserCheck size={16} />}
            tone={attendanceMarked ? "success" : "brand"}
            hint={
              attendanceMarked
                ? `${s.studentAttendanceToday.marked} marked`
                : "Register open"
            }
          />
          <MetricTile
            label="Fees collected"
            value={formatCurrency(s.totalFeeCollections)}
            icon={<Wallet size={16} />}
            tone="success"
            hint="This academic year"
          />
          <MetricTile
            label="Outstanding"
            value={formatCurrency(s.outstandingFeeBalances)}
            icon={<Wallet size={16} />}
            tone="warning"
            hint="Across all students"
          />
        </div>
      </BentoItem>

      {/* Charts */}
      <BentoItem span={8}>
        <ChartCard
          title="Enrolment by class"
          description="Active students per class"
          height={280}
          empty={!data.enrollmentByClass?.length}
          action={
            <Link
              to="/app/students"
              className="inline-flex items-center gap-1 text-2xs font-semibold text-brand hover:underline"
            >
              Students <ArrowUpRight size={12} />
            </Link>
          }
        >
          <BarSeries
            data={data.enrollmentByClass ?? []}
            xKey="name"
            series={[{ key: "students", name: "Students" }]}
          />
        </ChartCard>
      </BentoItem>

      <BentoItem span={4}>
        <ChartCard
          title="Staff mix"
          description="Teaching vs non-teaching"
          autoHeight
          empty={!data.staffDistribution?.length}
        >
          <DonutChart
            data={data.staffDistribution ?? []}
            nameKey="type"
            valueKey="count"
            size={165}
          />
        </ChartCard>
      </BentoItem>

      {/* Operational counters */}
      <BentoItem span={12}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <MetricTile
            label="Departments"
            value={s.totalDepartments ?? 0}
            icon={<Building2 size={16} />}
          />
          <MetricTile
            label="Subjects"
            value={s.totalSubjects ?? 0}
            icon={<BookOpen size={16} />}
            tone="info"
          />
          <MetricTile
            label="Upcoming exams"
            value={s.upcomingExaminations ?? 0}
            icon={<FileSpreadsheet size={16} />}
            tone="gold"
          />
          <MetricTile
            label="Result reviews"
            value={s.pendingResultReviews ?? 0}
            icon={<ClipboardCheck size={16} />}
            tone="warning"
          />
          <MetricTile
            label="Library loans"
            value={s.activeLibraryLoans ?? 0}
            icon={<Library size={16} />}
          />
          <MetricTile
            label="Overdue books"
            value={s.overdueLibraryBooks ?? 0}
            icon={<AlertTriangle size={16} />}
            tone="danger"
          />
        </div>
      </BentoItem>

      {/* Activity feed */}
      <BentoItem span={7}>
        <Card className="h-full">
          <CardHeader
            title="Recent activity"
            description="Latest audited actions across the school"
            action={
              <Link
                to="/app/audit"
                className="text-2xs font-semibold text-brand hover:underline"
              >
                View log
              </Link>
            }
          />
          {!data.recentActivity?.length ? (
            <EmptyState
              title="No activity yet"
              message="Actions will be recorded here as staff use the system."
             illustration="results" />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.recentActivity.slice(0, 7).map((a: any) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-tint text-brand">
                    <Activity size={13} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-ink">
                      <span className="font-semibold">
                        {a.actor?.name ?? "System"}
                      </span>{" "}
                      <span className="text-ink-muted">
                        {titleCase(a.action)}
                      </span>{" "}
                      <span className="text-ink-faint">· {a.entityType}</span>
                    </p>
                  </div>
                  <span className="shrink-0 text-2xs text-ink-faint">
                    {relativeTime(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </BentoItem>

      {/* Upcoming events */}
      <BentoItem span={5}>
        <Card className="h-full">
          <CardHeader
            title="Coming up"
            description="School calendar"
            action={
              <Link
                to="/app/calendar"
                className="inline-flex items-center gap-1 text-2xs font-semibold text-brand hover:underline"
              >
                Calendar <ArrowUpRight size={12} />
              </Link>
            }
          />
          {!data.upcomingEvents?.length ? (
            <EmptyState
              title="No upcoming events"
              message="Scheduled events will appear here."
              illustration="events"
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.upcomingEvents.slice(0, 5).map((e: any) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                    <span className="text-2xs font-bold leading-none">
                      {new Date(e.startsAt).getDate()}
                    </span>
                    <span className="text-[8px] font-semibold uppercase leading-none">
                      {new Date(e.startsAt).toLocaleString("en", {
                        month: "short",
                      })}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink">
                      {e.title}
                    </p>
                    <p className="truncate text-2xs text-ink-muted">
                      {e.location ?? titleCase(e.type)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </BentoItem>

      {/* Recruitment + discipline strip */}
      <BentoItem span={12}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricTile
            label="Open discipline"
            value={s.openDisciplineCases ?? 0}
            icon={<Activity size={16} />}
            tone="warning"
            hint="Cases needing action"
          />
          <MetricTile
            label="Pending applications"
            value={s.pendingJobApplications ?? 0}
            icon={<Briefcase size={16} />}
            tone="info"
            hint={`${s.publishedVacancies ?? 0} vacancies open`}
          />
          <MetricTile
            label="Sports teams"
            value={s.activeSportsTeams ?? 0}
            icon={<Users size={16} />}
            hint="Active this term"
          />
          <MetricTile
            label="Pending tasks"
            value={s.pendingTasks ?? 0}
            icon={<ClipboardCheck size={16} />}
            tone="gold"
            hint="Assigned to staff"
          />
        </div>
      </BentoItem>
    </Bento>
  );
}
