import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CreditCard,
  GraduationCap,
  HeartHandshake,
  IdCard,
  Mail,
  MapPin,
  Phone,
  Printer,
  ShieldAlert,
  TrendingUp,
  UserRound,
  Users,
} from "lucide-react";
import { apiGet, downloadFile, qs, RequestError } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { Avatar } from "../../components/ui/Avatar";
import {
  Badge,
  Button,
  Card,
  DetailSkeleton,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PageHeader,
  StatusBadge,
  Tabs,
  useToast,
} from "../../components/ui";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { AreaTrend, ChartCard } from "../../components/data/Charts";
import {
  formatCurrency,
  formatDate,
  formatPercent,
  titleCase,
} from "../../lib/utils";

type Tab =
  | "overview"
  | "academics"
  | "attendance"
  | "fees"
  | "library"
  | "discipline"
  | "guardians";

export default function StudentProfile() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { push } = useToast();
  const [tab, setTab] = useState<Tab>("overview");

  const {
    data: student,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["student", id],
    queryFn: () => apiGet<any>(`/students/${id}`),
    enabled: !!id,
  });

  const canSeeDiscipline =
    isAdmin ||
    [
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "CLASS_TEACHER",
      "SENIOR_TEACHER",
    ].includes(user?.role ?? "");

  if (isLoading) {
    return (
      <div>
        <PageHeader
          breadcrumb="Students"
          title="Student profile"
          description="Loading record…"
        />
        <Card>
          <DetailSkeleton />
        </Card>
      </div>
    );
  }

  if (error || !student) {
    return (
      <div>
        <PageHeader breadcrumb="Students" title="Student profile" />
        <Card>
          <ErrorState
            message={(error as Error)?.message ?? "Student not found"}
            onRetry={() => void refetch()}
          />
        </Card>
      </div>
    );
  }

  const fullName = `${student.firstName} ${student.lastName}`;
  const fee = student.feeAccount;

  const tabs: { value: Tab; label: string }[] = [
    { value: "overview", label: "Overview" },
    { value: "academics", label: "Academics" },
    { value: "attendance", label: "Attendance" },
    { value: "fees", label: "Fees" },
    { value: "library", label: "Library" },
    ...(canSeeDiscipline
      ? [{ value: "discipline" as Tab, label: "Discipline" }]
      : []),
    { value: "guardians", label: "Guardians" },
  ];

  return (
    <div>
      <button
        onClick={() => navigate("/app/students")}
        className="mb-3 inline-flex items-center gap-1.5 text-2xs font-semibold text-ink-muted transition hover:text-brand"
      >
        <ArrowLeft size={13} /> All students
      </button>

      {/* Identity header */}
      <Card className="mb-4 overflow-hidden">
        <div className="flex flex-wrap items-start gap-4 p-5">
          <Avatar name={fullName} src={student.photoUrl} size="xl" />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-ink">
                {fullName}
              </h1>
              <StatusBadge status={student.status} />
              {!student.isActive && (
                <Badge tone="danger">Account inactive</Badge>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
              <span className="font-mono">{student.admissionNumber}</span>
              {student.class && (
                <span className="inline-flex items-center gap-1">
                  <GraduationCap size={12} /> {student.class.name}
                </span>
              )}
              {student.gender && <span>{student.gender}</span>}
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={12} /> Admitted{" "}
                {formatDate(student.admissionDate)}
              </span>
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-faint">
              <span className="inline-flex items-center gap-1">
                <Mail size={11} /> {student.user.email}
              </span>
              {student.address && (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={11} /> {student.address}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link to={`/app/students/${student.id}/report-card`}>
              <Button
                variant="secondary"
                size="sm"
                icon={<Printer size={14} />}
              >
                Report card
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              icon={<IdCard size={14} />}
              onClick={() =>
                void downloadFile(
                  `/reports/documents/id-card/${student.id}.pdf`,
                  `id-card-${student.admissionNumber}.pdf`,
                ).catch((err) =>
                  push(
                    err instanceof RequestError
                      ? err.message
                      : "Could not generate the ID card",
                    "error",
                  ),
                )
              }
            >
              ID card
            </Button>
          </div>
        </div>
      </Card>

      {/* Quick stats */}
      <StatGrid className="mb-4">
        <StatCard
          label="Fee balance"
          value={fee ? formatCurrency(fee.balance) : "—"}
          icon={CreditCard}
          tone={fee && fee.balance > 0 ? "danger" : "success"}
          hint={fee ? `${formatCurrency(fee.totalPaid)} paid` : "No account"}
        />
        <StatCard
          label="Enrolments"
          value={student.enrollments?.length ?? 0}
          icon={CalendarDays}
          tone="info"
          hint={student.enrollments?.[0]?.academicYear?.name ?? "—"}
        />
        <StatCard
          label="Guardians"
          value={student.guardians?.length ?? 0}
          icon={Users}
          tone="brand"
        />
        <StatCard
          label="Sports teams"
          value={student.teamMemberships?.length ?? 0}
          icon={TrendingUp}
          tone="gold"
        />
      </StatGrid>

      <Card>
        <div className="px-3 pt-1">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
        </div>

        {tab === "overview" && <OverviewTab student={student} />}
        {tab === "academics" && <AcademicsTab studentId={student.id} />}
        {tab === "attendance" && <AttendanceTab studentId={student.id} />}
        {tab === "fees" && <FeesTab studentId={student.id} />}
        {tab === "library" && <LibraryTab studentId={student.id} />}
        {tab === "discipline" && canSeeDiscipline && (
          <DisciplineTab studentId={student.id} />
        )}
        {tab === "guardians" && <GuardiansTab student={student} />}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Tabs
function OverviewTab({ student }: { student: any }) {
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-2">
      <div>
        <h3 className="mb-2.5 text-2xs font-bold uppercase tracking-wider text-ink-faint">
          Personal details
        </h3>
        <dl className="space-y-2.5 text-[13px]">
          <Row label="Date of birth" value={formatDate(student.dateOfBirth)} />
          <Row label="Gender" value={student.gender ?? "—"} />
          <Row label="Blood group" value={student.bloodGroup ?? "—"} />
          <Row label="Address" value={student.address ?? "—"} />
          <Row
            label="Medical notes"
            value={student.medicalNotes ?? "None recorded"}
          />
        </dl>
      </div>

      <div>
        <h3 className="mb-2.5 text-2xs font-bold uppercase tracking-wider text-ink-faint">
          Enrolment history
        </h3>
        {!student.enrollments?.length ? (
          <p className="text-xs text-ink-muted">No enrolment records.</p>
        ) : (
          <ul className="space-y-2">
            {student.enrollments.map((e: any) => (
              <li
                key={e.id}
                className="flex items-center justify-between rounded-lg border border-line px-3 py-2"
              >
                <div>
                  <p className="text-[13px] font-medium text-ink">
                    {e.class?.name}
                  </p>
                  <p className="text-2xs text-ink-muted">
                    {e.academicYear?.name}
                  </p>
                </div>
                <StatusBadge status={e.status} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function AcademicsTab({ studentId }: { studentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["student", studentId, "results"],
    queryFn: () => apiGet<any[]>(`/students/${studentId}/results`),
  });

  if (isLoading) return <ListSkeleton rows={5} />;
  if (!data?.length) {
    return (
      <EmptyState
        title="No results yet"
        message="Published results will appear here."
        illustration="data"
      />
    );
  }

  // Group by examination for a readable summary.
  type ExamGroup = { title: string; date: string; marks: any[] };
  const byExam = new Map<string, ExamGroup>();
  for (const m of data) {
    const ex = m.examinationSubject.examination;
    const entry: ExamGroup = byExam.get(ex.id) ?? {
      title: ex.title,
      date: ex.startsAt,
      marks: [],
    };
    entry.marks.push(m);
    byExam.set(ex.id, entry);
  }

  return (
    <div className="space-y-4 p-4">
      {[...byExam.values()].map((exam) => {
        const scored = exam.marks.filter((m) => m.score !== null);
        const avg = scored.length
          ? scored.reduce(
              (a, m) => a + (m.score / m.examinationSubject.maxScore) * 100,
              0,
            ) / scored.length
          : 0;
        return (
          <div key={exam.title} className="rounded-lg border border-line">
            <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
              <div>
                <p className="text-[13px] font-semibold text-ink">
                  {exam.title}
                </p>
                <p className="text-2xs text-ink-muted">
                  {formatDate(exam.date)}
                </p>
              </div>
              <Badge tone="gold">Average {formatPercent(avg)}</Badge>
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Score</th>
                  <th>Grade</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {exam.marks.map((m) => (
                  <tr key={m.id}>
                    <td className="font-medium">
                      {m.examinationSubject.subject.name}
                    </td>
                    <td>
                      {m.score ?? "—"} / {m.examinationSubject.maxScore}
                    </td>
                    <td>
                      {m.grade ? <Badge tone="brand">{m.grade}</Badge> : "—"}
                    </td>
                    <td>
                      <StatusBadge status={m.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

function AttendanceTab({ studentId }: { studentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["student", studentId, "attendance"],
    queryFn: () => apiGet<any[]>(`/students/${studentId}/attendance`),
  });

  if (isLoading) return <ListSkeleton rows={6} />;
  if (!data?.length) {
    return (
      <EmptyState
        title="No attendance records"
        message="Registers will appear here once recorded."
        illustration="events"
      />
    );
  }

  const counts = data.reduce<Record<string, number>>((acc, r) => {
    acc[r.status] = (acc[r.status] ?? 0) + 1;
    return acc;
  }, {});
  const total = data.length;
  const rate = (((counts.PRESENT ?? 0) + (counts.LATE ?? 0)) / total) * 100;

  // Monthly trend for the chart.
  const monthly = new Map<string, { present: number; total: number }>();
  for (const r of data) {
    const key = new Date(r.date).toLocaleDateString("en-GB", {
      month: "short",
      year: "2-digit",
    });
    const e = monthly.get(key) ?? { present: 0, total: 0 };
    e.total += 1;
    if (r.status === "PRESENT" || r.status === "LATE") e.present += 1;
    monthly.set(key, e);
  }
  const trend = [...monthly.entries()]
    .reverse()
    .map(([month, v]) => ({
      month,
      rate: Math.round((v.present / v.total) * 100),
    }));

  return (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="Rate" value={formatPercent(rate)} tone="success" />
        <MiniStat label="Present" value={counts.PRESENT ?? 0} />
        <MiniStat label="Absent" value={counts.ABSENT ?? 0} tone="danger" />
        <MiniStat label="Late" value={counts.LATE ?? 0} tone="warning" />
      </div>

      {trend.length > 1 && (
        <ChartCard
          title="Attendance trend"
          description="Monthly rate"
          height={200}
        >
          <AreaTrend
            data={trend}
            xKey="month"
            series={[{ key: "rate", name: "Attendance %" }]}
          />
        </ChartCard>
      )}

      <div className="max-h-80 overflow-y-auto rounded-lg border border-line">
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Status</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {data.slice(0, 60).map((r) => (
              <tr key={r.id}>
                <td className="text-xs">
                  {formatDate(r.date, {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </td>
                <td>
                  <StatusBadge status={r.status} />
                </td>
                <td className="text-xs text-ink-muted">{r.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FeesTab({ studentId }: { studentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["student", studentId, "fees"],
    queryFn: () => apiGet<any>(`/student-fees/${studentId}`),
  });

  if (isLoading) return <ListSkeleton rows={4} />;
  if (!data) {
    return (
      <EmptyState
        title="No fee account"
        message="A fee account has not been created for this student."
        illustration="data"
      />
    );
  }

  return (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Billed" value={formatCurrency(data.totalBilled)} />
        <MiniStat
          label="Paid"
          value={formatCurrency(data.totalPaid)}
          tone="success"
        />
        <MiniStat
          label="Balance"
          value={formatCurrency(data.balance)}
          tone={data.balance > 0 ? "danger" : "success"}
        />
      </div>

      <div>
        <h3 className="mb-2 text-2xs font-bold uppercase tracking-wider text-ink-faint">
          Payments
        </h3>
        {!data.payments?.length ? (
          <p className="text-xs text-ink-muted">No payments recorded.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-line">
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
                    <td>{titleCase(p.method)}</td>
                    <td className="text-right font-semibold">
                      {formatCurrency(p.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function LibraryTab({ studentId }: { studentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["student", studentId, "library"],
    queryFn: () =>
      apiGet<any>(`/library/loans${qs({ search: "", pageSize: 50 })}`),
  });

  if (isLoading) return <ListSkeleton rows={4} />;

  const loans = (data?.data ?? []).filter(
    (l: any) => l.borrower?.id === studentId,
  );

  if (!loans.length) {
    return (
      <EmptyState
        title="No library activity"
        message="This student has not borrowed any books."
        illustration="loans"
      />
    );
  }

  return (
    <div className="p-4">
      <div className="overflow-hidden rounded-lg border border-line">
        <table className="data-table">
          <thead>
            <tr>
              <th>Book</th>
              <th>Issued</th>
              <th>Due</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loans.map((l: any) => (
              <tr key={l.id}>
                <td className="font-medium">{l.book.title}</td>
                <td className="text-xs">{formatDate(l.issuedAt)}</td>
                <td className="text-xs">{formatDate(l.dueAt)}</td>
                <td>
                  <StatusBadge status={l.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DisciplineTab({ studentId }: { studentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["student", studentId, "discipline"],
    queryFn: () => apiGet<any>(`/discipline${qs({ pageSize: 50 })}`),
  });

  if (isLoading) return <ListSkeleton rows={3} />;

  const cases = (data?.data ?? []).filter(
    (c: any) => c.student?.id === studentId,
  );

  if (!cases.length) {
    return (
      <EmptyState
        title="No discipline cases"
        message="This student has no recorded incidents."
        illustration="access"
      />
    );
  }

  return (
    <div className="space-y-2 p-4">
      <div className="mb-2 flex items-center gap-2 rounded-lg border border-gold/30 bg-gold-soft px-3 py-2 text-2xs text-gold-deep">
        <ShieldAlert size={13} /> Confidential — restricted to authorised staff.
      </div>
      {cases.map((c: any) => (
        <div key={c.id} className="rounded-lg border border-line p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-ink">{c.category}</p>
            <div className="flex gap-1.5">
              <Badge
                tone={
                  c.severity === "CRITICAL" || c.severity === "SERIOUS"
                    ? "danger"
                    : "warning"
                }
              >
                {titleCase(c.severity)}
              </Badge>
              <StatusBadge status={c.status} />
            </div>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            {c.description}
          </p>
          <p className="mt-1.5 text-2xs text-ink-faint">
            {formatDate(c.occurredAt)}
          </p>
        </div>
      ))}
    </div>
  );
}

function GuardiansTab({ student }: { student: any }) {
  if (!student.guardians?.length) {
    return (
      <EmptyState
        title="No guardians recorded"
        message="Add a guardian to this student's record."
        illustration="students"
      />
    );
  }

  return (
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      {student.guardians.map((g: any) => (
        <div key={g.id} className="rounded-lg border border-line p-3.5">
          <div className="flex items-center gap-2.5">
            <Avatar name={g.name} size="md" />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-ink">
                {g.name}
              </p>
              <p className="text-2xs text-ink-muted">{g.relationship}</p>
            </div>
          </div>
          <div className="mt-3 space-y-1.5 text-xs text-ink-muted">
            <p className="flex items-center gap-1.5">
              <Phone size={12} /> {g.phone}
            </p>
            {g.email && (
              <p className="flex items-center gap-1.5">
                <Mail size={12} /> {g.email}
              </p>
            )}
            {g.occupation && (
              <p className="flex items-center gap-1.5">
                <UserRound size={12} /> {g.occupation}
              </p>
            )}
          </div>
          <div className="mt-2.5 flex gap-1.5">
            {g.isPrimary && <Badge tone="brand">Primary</Badge>}
            {g.isEmergency && <Badge tone="danger">Emergency</Badge>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- helpers
function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 pb-2 last:border-0">
      <dt className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </dt>
      <dd className="text-right text-ink">{value}</dd>
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone = "brand",
}: {
  label: string;
  value: React.ReactNode;
  tone?: "brand" | "success" | "danger" | "warning";
}) {
  const tones = {
    brand: "text-ink",
    success: "text-success",
    danger: "text-danger",
    warning: "text-[#9A6B0F]",
  };
  return (
    <div className="rounded-lg border border-line bg-canvas/40 p-3">
      <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </p>
      <p className={`nums mt-1 text-lg font-bold ${tones[tone]}`}>{value}</p>
    </div>
  );
}
