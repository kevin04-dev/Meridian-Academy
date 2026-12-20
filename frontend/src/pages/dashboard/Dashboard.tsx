import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  Library,
  ListChecks,
  Megaphone,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { apiGet } from "../../services/api";
import { roleLabels } from "../../config/navigation";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { AdminView } from "./AdminView";
import {
  AreaTrend,
  BarSeries,
  ChartCard,
  DonutChart,
} from "../../components/data/Charts";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from "../../components/ui";
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  relativeTime,
  titleCase,
} from "../../lib/utils";
import type { Announcement, SchoolEvent } from "../../types";

export default function Dashboard() {
  const { user } = useAuth();
  if (!user) return null;

  const greeting =
    new Date().getHours() < 12
      ? "Good morning"
      : new Date().getHours() < 17
        ? "Good afternoon"
        : "Good evening";
  const firstName = user.name.split(" ")[0];

  return (
    <div>
      <PageHeader
        breadcrumb={`${roleLabels[user.role]} workspace`}
        title={`${greeting}, ${firstName}`}
        description={descriptionFor(user.role)}
      />
      {user.role === "STUDENT" ? <StudentDashboard /> : <StaffDashboard />}
    </div>
  );
}

function descriptionFor(role: string): string {
  switch (role) {
    case "ADMINISTRATOR":
      return "A complete view of your school — enrolment, academics, operations and finance.";
    case "PRINCIPAL":
      return "Institutional performance, staffing and academic outcomes at a glance.";
    case "DEPUTY_PRINCIPAL":
      return "Daily operations, attendance and student welfare.";
    case "ACADEMIC_HOD":
      return "School-wide academic oversight, examinations and curriculum progress.";
    case "DEPARTMENT_HOD":
      return "Your department’s teachers, subjects, marks and syllabus coverage.";
    case "SENIOR_TEACHER":
      return "Teaching coordination, assessment progress and academic support.";
    case "CLASS_TEACHER":
      return "Your class register, attendance and student progress.";
    case "TEACHER":
      return "Your classes, timetable and assessment tasks.";
    case "GAMES_TEACHER":
      return "Teams, fixtures, training and equipment.";
    case "LIBRARIAN":
      return "Collection health, circulation and digital resources.";
    case "NON_TEACHING_STAFF":
      return "Your assigned tasks, requests and schedule.";
    case "SUPER_ADMINISTRATOR":
      return "System administration, user accounts and permissions across the school.";
    case "ADMISSION_OFFICER":
      return "Applications, admissions decisions and new student records.";
    case "BURSAR":
      return "Fee collection, balances and financial reporting.";
    case "TRANSPORT_MANAGER":
      return "Vehicles, routes and student transport allocations.";
    case "HR_MANAGER":
      return "Staff records, leave and payroll.";
    case "STOREKEEPER":
      return "Stock levels, assets and purchase requests.";
    case "STUDENT":
      return "Your learning, attendance and library activity.";
    default:
      return "Here is what is happening across your school today.";
  }
}

// ---------------------------------------------------------------- Staff dashboards
function StaffDashboard() {
  const { user } = useAuth();
  const role = user!.role;

  const endpoint = role === "PRINCIPAL"
    ? "/dashboard/principal"
    : role === "DEPUTY_PRINCIPAL"
      ? "/dashboard/deputy"
      : role === "ACADEMIC_HOD"
        ? "/dashboard/academic-hod"
        : role === "DEPARTMENT_HOD"
          ? "/dashboard/department-hod"
          : role === "CLASS_TEACHER"
            ? "/dashboard/class-teacher"
            : role === "NON_TEACHING_STAFF"
              ? "/dashboard/non-teaching"
              : role === "LIBRARIAN"
                ? "/library/dashboard"
                : role === "GAMES_TEACHER"
                  ? "/sports/dashboard"
                  // Functional roles read the non-teaching dashboard: their own
                  // tasks and requests, never school-wide finance.
                  : [
                        "ADMISSION_OFFICER",
                        "BURSAR",
                        "TRANSPORT_MANAGER",
                        "HR_MANAGER",
                        "STOREKEEPER",
                      ].includes(role)
                    ? "/dashboard/non-teaching"
                    : "/dashboard/admin";

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard", role],
    queryFn: () => apiGet<Record<string, any>>(endpoint),
  });

  const { data: announcements } = useQuery({
    queryKey: ["announcements", "recent"],
    queryFn: () => apiGet<Announcement[]>("/announcements?pageSize=4"),
  });

  const { data: events } = useQuery({
    queryKey: ["events", "upcoming"],
    queryFn: () => apiGet<SchoolEvent[]>("/events"),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <StatGrid>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card h-[104px]">
              <LoadingSkeleton rows={2} />
            </div>
          ))}
        </StatGrid>
        <div className="card">
          <LoadingSkeleton rows={8} />
        </div>
      </div>
    );
  }

  if (error)
    return (
      <Card>
        <ErrorState
          message="Could not load your dashboard."
          onRetry={() => void refetch()}
        />
      </Card>
    );

  return (
    <div className="space-y-4">
      {(role === "SUPER_ADMINISTRATOR" || role === "ADMINISTRATOR") && (
        <AdminView data={data} />
      )}
      {role === "PRINCIPAL" && <PrincipalView data={data} />}
      {role === "DEPUTY_PRINCIPAL" && <DeputyView data={data} />}
      {role === "ACADEMIC_HOD" && <AcademicHodView data={data} />}
      {role === "DEPARTMENT_HOD" && <DepartmentHodView data={data} />}
      {role === "CLASS_TEACHER" && <ClassTeacherView data={data} />}
      {role === "LIBRARIAN" && <LibrarianView data={data} />}
      {role === "GAMES_TEACHER" && <GamesView data={data} />}
      {role === "NON_TEACHING_STAFF" && <NonTeachingView data={data} />}
      {[
        "ADMISSION_OFFICER",
        "BURSAR",
        "TRANSPORT_MANAGER",
        "HR_MANAGER",
        "STOREKEEPER",
      ].includes(role) && <GenericView data={data} />}
      {![
        "SUPER_ADMINISTRATOR",
        "ADMINISTRATOR",
        "PRINCIPAL",
        "DEPUTY_PRINCIPAL",
        "ACADEMIC_HOD",
        "DEPARTMENT_HOD",
        "CLASS_TEACHER",
        "LIBRARIAN",
        "GAMES_TEACHER",
        "NON_TEACHING_STAFF",
        "ADMISSION_OFFICER",
        "BURSAR",
        "TRANSPORT_MANAGER",
        "HR_MANAGER",
        "STOREKEEPER",
      ].includes(role) && <GenericView data={data} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="School notices"
            description="Latest published announcements"
            action={
              <Link
                to="/app/announcements"
                className="text-2xs font-semibold text-brand hover:underline"
              >
                View all
              </Link>
            }
          />
          {!announcements?.length ? (
            <EmptyState
              title="No announcements"
              message="Published notices will appear here."
              illustration="results"
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {announcements.map((a) => (
                <li key={a.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13px] font-semibold text-ink">
                      {a.title}
                    </p>
                    <Badge tone="brand">{a.category}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-2xs leading-relaxed text-ink-muted">
                    {a.body}
                  </p>
                  <p className="mt-1.5 text-2xs text-ink-faint">
                    {relativeTime(a.publishedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Upcoming events"
            description="School calendar"
            action={
              <Link
                to="/app/calendar"
                className="text-2xs font-semibold text-brand hover:underline"
              >
                Calendar
              </Link>
            }
          />
          {!events?.length ? (
            <EmptyState
              title="No upcoming events"
              message="Scheduled events will appear here."
              illustration="events"
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {events.slice(0, 5).map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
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
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {e.title}
                    </p>
                    <p className="text-2xs text-ink-muted">
                      {formatDate(e.startsAt)}{" "}
                      {e.location ? `· ${e.location}` : ""}
                    </p>
                  </div>
                  <Badge tone="neutral">{titleCase(e.type)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Role views
function PrincipalView({ data: raw }: { data: any }) {
  const data = raw ?? {};
  const s = data.stats ?? {};
  return (
    <>
      <StatGrid>
        <StatCard
          label="Total students"
          value={formatNumber(s.totalStudents)}
          icon={GraduationCap}
          hint={`${s.totalClasses} classes`}
        />
        <StatCard
          label="Student attendance"
          value={formatPercent(s.studentAttendanceToday.rate)}
          icon={UserCheck}
          tone="success"
        />
        <StatCard
          label="Teaching staff"
          value={formatNumber(s.teachingStaff)}
          icon={Users}
          tone="info"
        />
        <StatCard
          label="Outstanding fees"
          value={formatCurrency(s.outstandingFeeBalances)}
          icon={Wallet}
          tone="warning"
        />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Departments"
            description="Subjects and staff per department"
          />
          <ul className="divide-y divide-line/70">
            {(data.departments ?? []).map((d: any) => (
              <li
                key={d.id}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <span className="text-[13px] font-medium text-ink">
                  {d.name}
                </span>
                <span className="flex gap-1.5">
                  <Badge tone="neutral">{d._count.subjects} subjects</Badge>
                  <Badge tone="brand">{d._count.staff} staff</Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Recent examinations"
            description="Status of recent assessments"
          />
          {!data.recentExaminations?.length ? (
            <EmptyState
              title="No examinations"
              message="Examinations will appear here once created."
             illustration="results" />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.recentExaminations.map((e: any) => (
                <li
                  key={e.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-ink">
                      {e.title}
                    </p>
                    <p className="text-2xs text-ink-muted">
                      {formatDate(e.startsAt)} · {e._count.subjects} subjects
                    </p>
                  </div>
                  <StatusBadge status={e.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function DeputyView({ data }: { data: any }) {
  const a = data.attendance ?? {};
  const total =
    (a.PRESENT ?? 0) + (a.ABSENT ?? 0) + (a.LATE ?? 0) + (a.EXCUSED ?? 0);
  return (
    <>
      <StatGrid>
        <StatCard
          label="Present today"
          value={formatNumber(a.PRESENT ?? 0)}
          icon={UserCheck}
          tone="success"
          hint={`of ${total} marked`}
        />
        <StatCard
          label="Absent today"
          value={formatNumber(a.ABSENT ?? 0)}
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Late arrivals"
          value={formatNumber(a.LATE ?? 0)}
          icon={Clock}
          tone="warning"
        />
        <StatCard
          label="Open discipline cases"
          value={data.openDisciplineCases?.length ?? 0}
          icon={Activity}
          tone="gold"
        />
      </StatGrid>

      <Card>
        <CardHeader
          title="Open discipline cases"
          description="Cases requiring follow-up"
          action={
            <Link
              to="/app/discipline"
              className="text-2xs font-semibold text-brand hover:underline"
            >
              View all
            </Link>
          }
        />
        {!data.openDisciplineCases?.length ? (
          <EmptyState
            title="No open cases"
            message="There are no discipline cases awaiting action."
            illustration="results"
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.openDisciplineCases.map((c: any) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-2 px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {c.student.firstName} {c.student.lastName}
                    <span className="ml-1.5 text-2xs text-ink-muted">
                      {c.student.class?.name}
                    </span>
                  </p>
                  <p className="truncate text-2xs text-ink-muted">
                    {c.category}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Badge
                    tone={
                      c.severity === "CRITICAL" || c.severity === "SERIOUS"
                        ? "danger"
                        : "gold"
                    }
                  >
                    {titleCase(c.severity)}
                  </Badge>
                  <StatusBadge status={c.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function AcademicHodView({ data }: { data: any }) {
  return (
    <>
      <StatGrid>
        <StatCard
          label="Departments"
          value={data.totalDepartments}
          icon={Building2}
        />
        <StatCard
          label="Subjects"
          value={data.totalSubjects}
          icon={BookOpen}
          tone="info"
        />
        <StatCard
          label="Academic staff"
          value={data.academicStaff}
          icon={Users}
          tone="success"
        />
        <StatCard
          label="Syllabus coverage"
          value={formatPercent(data.syllabusCoverage)}
          icon={TrendingUp}
          tone="gold"
        />
      </StatGrid>
      <StatGrid>
        <StatCard
          label="Pending inspections"
          value={data.pendingInspections}
          icon={ClipboardCheck}
          tone="warning"
        />
        <StatCard
          label="Timetables to review"
          value={data.pendingTimetables}
          icon={CalendarDays}
          tone="info"
        />
        <StatCard
          label="Results to review"
          value={data.pendingResults}
          icon={Award}
          tone="gold"
        />
        <StatCard
          label="Outstanding mark submissions"
          value={data.outstandingMarkSubmissions}
          icon={FileSpreadsheet}
          tone="danger"
        />
      </StatGrid>
    </>
  );
}

function DepartmentHodView({ data }: { data: any }) {
  if (!data.department) {
    return (
      <Card>
        <EmptyState
          title="No department assigned"
          message="Contact the administrator to be assigned to a department."
         illustration="results" />
      </Card>
    );
  }
  return (
    <>
      <div className="mb-1 flex items-center gap-2">
        <Badge tone="brand">{data.department.name}</Badge>
      </div>
      <StatGrid>
        <StatCard label="Subjects" value={data.totalSubjects} icon={BookOpen} />
        <StatCard
          label="Department teachers"
          value={data.totalTeachers}
          icon={Users}
          tone="info"
        />
        <StatCard
          label="Classes served"
          value={data.classesServed}
          icon={Building2}
          tone="success"
        />
        <StatCard
          label="Syllabus coverage"
          value={formatPercent(data.syllabusCoverage)}
          icon={TrendingUp}
          tone="gold"
        />
      </StatGrid>
      <StatGrid>
        <StatCard
          label="Marks awaiting submission"
          value={data.marksAwaitingSubmission}
          icon={FileSpreadsheet}
          tone="warning"
        />
        <StatCard
          label="Results awaiting review"
          value={data.resultsAwaitingReview}
          icon={Award}
          tone="gold"
        />
      </StatGrid>
    </>
  );
}

function ClassTeacherView({ data }: { data: any }) {
  if (!data.class) {
    return (
      <Card>
        <EmptyState
          title="No class assigned"
          message="Contact the administrator to be assigned as a class teacher."
         illustration="results" />
      </Card>
    );
  }
  return (
    <>
      <StatGrid>
        <StatCard
          label="Students in class"
          value={data.class._count.students}
          icon={GraduationCap}
          hint={data.class.name}
        />
        <StatCard
          label="Present today"
          value={data.attendance.PRESENT}
          icon={UserCheck}
          tone="success"
        />
        <StatCard
          label="Absent today"
          value={data.attendance.ABSENT}
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Attendance rate"
          value={formatPercent(data.attendance.rate)}
          icon={TrendingUp}
          tone="gold"
        />
      </StatGrid>
      <Card>
        <CardHeader
          title="Upcoming examinations"
          description={`For ${data.class.name}`}
        />
        {!data.upcomingExaminations?.length ? (
          <EmptyState
            title="No upcoming examinations"
            message="Scheduled assessments will appear here."
           illustration="results" />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.upcomingExaminations.map((e: any) => (
              <li
                key={e.id}
                className="flex items-center justify-between px-4 py-2.5"
              >
                <div>
                  <p className="text-[13px] font-medium text-ink">
                    {e.subject.name}
                  </p>
                  <p className="text-2xs text-ink-muted">
                    {e.examination.title}
                  </p>
                </div>
                <span className="text-2xs text-ink-muted">
                  {formatDate(e.examDate)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function LibrarianView({ data }: { data: any }) {
  const s = data.stats;
  return (
    <>
      <StatGrid>
        <StatCard
          label="Catalog titles"
          value={formatNumber(s.titles)}
          icon={Library}
          hint={`${s.copies} copies`}
        />
        <StatCard
          label="Available copies"
          value={formatNumber(s.available)}
          icon={BookOpen}
          tone="success"
        />
        <StatCard
          label="On loan"
          value={formatNumber(s.onLoan)}
          icon={Users}
          tone="info"
        />
        <StatCard
          label="Overdue"
          value={formatNumber(s.overdue)}
          icon={AlertTriangle}
          tone="danger"
        />
      </StatGrid>
      <StatGrid>
        <StatCard
          label="Pending requests"
          value={s.pendingRequests}
          icon={ClipboardCheck}
          tone="warning"
        />
        <StatCard
          label="Pending renewals"
          value={s.pendingRenewals}
          icon={Clock}
          tone="gold"
        />
        <StatCard
          label="Digital resources"
          value={formatNumber(s.digital)}
          icon={BookOpen}
          tone="brand"
        />
        <StatCard
          label="Active borrowers"
          value={s.activeBorrowers}
          icon={Users}
          tone="info"
        />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Monthly borrowing"
          description="Loans issued over the last 6 months"
          empty={!data.monthlyBorrowing?.length}
        >
          <AreaTrend
            data={data.monthlyBorrowing ?? []}
            xKey="month"
            series={[{ key: "count", name: "Loans" }]}
          />
        </ChartCard>
        <ChartCard
          title="Popular titles"
          description="Most borrowed books"
          empty={!data.popularTitles?.length}
        >
          <BarSeries
            data={data.popularTitles ?? []}
            xKey="title"
            series={[{ key: "count", name: "Loans" }]}
            layout="vertical"
          />
        </ChartCard>
      </div>
    </>
  );
}

function GamesView({ data }: { data: any }) {
  return (
    <StatGrid>
      <StatCard label="Active teams" value={data.teams} icon={Users} />
      <StatCard
        label="Registered participants"
        value={data.participants}
        icon={GraduationCap}
        tone="info"
      />
      <StatCard
        label="Upcoming fixtures"
        value={data.upcomingFixtures}
        icon={CalendarDays}
        tone="gold"
      />
      <StatCard
        label="Upcoming trainings"
        value={data.upcomingTrainings}
        icon={Clock}
        tone="success"
      />
      <StatCard
        label="Equipment items"
        value={data.equipmentItems}
        icon={ListChecks}
        tone="brand"
      />
      <StatCard
        label="Outstanding equipment"
        value={data.outstandingEquipment}
        icon={AlertTriangle}
        tone="warning"
      />
    </StatGrid>
  );
}

function NonTeachingView({ data }: { data: any }) {
  return (
    <>
      <StatGrid>
        <StatCard
          label="Assigned tasks"
          value={data.assignedTasks}
          icon={ListChecks}
        />
        <StatCard
          label="Pending tasks"
          value={data.pendingTasks}
          icon={Clock}
          tone="warning"
        />
        <StatCard
          label="Open requests"
          value={data.openRequests}
          icon={ClipboardCheck}
          tone="info"
        />
        <StatCard
          label="Announcements"
          value={data.announcements?.length ?? 0}
          icon={Megaphone}
          tone="gold"
        />
      </StatGrid>
      <Card>
        <CardHeader
          title="My tasks"
          description="Work assigned to you"
          action={
            <Link
              to="/app/tasks"
              className="text-2xs font-semibold text-brand hover:underline"
            >
              View all
            </Link>
          }
        />
        {!data.tasks?.length ? (
          <EmptyState
            title="No tasks assigned"
            message="Tasks assigned to you will appear here."
            illustration="tasks"
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.tasks.slice(0, 6).map((t: any) => (
              <li
                key={t.id}
                className="flex items-center justify-between gap-2 px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {t.title}
                  </p>
                  <p className="text-2xs text-ink-muted">
                    {t.dueAt ? `Due ${formatDate(t.dueAt)}` : "No due date"}
                  </p>
                </div>
                <StatusBadge status={t.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function GenericView({ data }: { data: any }) {
  return (
    <Card>
      <CardHeader
        title="Your workspace"
        description="Summary of your current activity"
      />
      <div className="p-4">
        <pre className="overflow-x-auto rounded-lg bg-canvas p-3 text-2xs text-ink-muted">
          {JSON.stringify(data, null, 2).slice(0, 1200)}
        </pre>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- Student dashboard
function StudentDashboard() {
  const { data: raw, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard", "student"],
    queryFn: () => apiGet<Record<string, any>>("/dashboard/student"),
  });
  const data = raw ?? {};

  if (isLoading)
    return (
      <div className="card">
        <LoadingSkeleton rows={6} />
      </div>
    );
  if (error)
    return (
      <Card>
        <ErrorState
          message="Could not load your dashboard."
          onRetry={() => void refetch()}
        />
      </Card>
    );

  return (
    <>
      <StatGrid>
        <StatCard
          label="Attendance"
          value={formatPercent(data.attendance?.rate)}
          icon={UserCheck}
          tone="success"
        />
        <StatCard
          label="Average score"
          value={data.recentResults?.length ? formatPercent(data.averageScore) : "No results"}
          icon={Award}
          tone={data.recentResults?.length ? "gold" : "neutral"}
          hint={data.recentResults?.length ? "Across published results" : "Awaiting publication"}
        />
        <StatCard
          label="Active loans"
          value={data.activeLoans?.length ?? 0}
          icon={Library}
          tone="info"
        />
        <StatCard
          label="Sports teams"
          value={data.teams?.length ?? 0}
          icon={Users}
          tone="brand"
        />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Recent results"
            description="Your latest published marks"
            action={
              <Link
                to="/app/my-results"
                className="text-2xs font-semibold text-brand hover:underline"
              >
                All results
              </Link>
            }
          />
          {!data.recentResults?.length ? (
            <EmptyState
              title="No published results"
              message="Results appear here once your teachers publish them."
              illustration="data"
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.recentResults.map((r: any, i: number) => (
                <li
                  key={i}
                  className="flex items-center justify-between px-4 py-2.5"
                >
                  <span className="text-[13px] font-medium text-ink">
                    {r.subject}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-ink">
                      {r.score ?? "—"}
                    </span>
                    {r.grade && <Badge tone="brand">{r.grade}</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Library loans"
            description="Books currently borrowed"
            action={
              <Link
                to="/app/my-library"
                className="text-2xs font-semibold text-brand hover:underline"
              >
                My library
              </Link>
            }
          />
          {!data.activeLoans?.length ? (
            <EmptyState
              title="No active loans"
              message="Borrow a book from the library catalogue."
              illustration="loans"
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {data.activeLoans.map((l: any) => (
                <li
                  key={l.id}
                  className="flex items-center justify-between px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-ink">
                      {l.book.title}
                    </p>
                    <p className="text-2xs text-ink-muted">
                      Due {formatDate(l.dueAt)}
                    </p>
                  </div>
                  <StatusBadge status={l.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

