import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  Download,
  FileText,
  Megaphone,
  ScrollText,
  Settings as SettingsIcon,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  downloadCsv,
  qs,
  RequestError,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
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
import {
  formatDate,
  formatDateTime,
  initials,
  relativeTime,
  titleCase,
} from "../../lib/utils";
import type {
  Announcement,
  AuditLog,
  Notification,
  SchoolEvent,
  SchoolSettings,
} from "../../types";

// ---------------------------------------------------------------- Announcements
export function Announcements() {
  const { isAdmin, user } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [composeOpen, setComposeOpen] = useState(false);
  const [page, setPage] = useState(1);

  const canPublish =
    isAdmin || !["STUDENT", "NON_TEACHING_STAFF"].includes(user?.role ?? "");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["announcements", page],
    queryFn: () =>
      apiList<Announcement>(`/announcements${qs({ page, pageSize: 10 })}`),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Workspace"
        title="Announcements"
        description="Official school notices, targeted to the right audience."
        actions={
          canPublish && (
            <Button
              icon={<Megaphone size={16} />}
              onClick={() => setComposeOpen(true)}
            >
              New announcement
            </Button>
          )
        }
      />

      <Card>
        <DataTable
          columns={[
            {
              key: "title",
              header: "Announcement",
              render: (a) => (
                <div className="max-w-lg">
                  <p className="font-semibold text-ink">{a.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-2xs leading-relaxed text-ink-muted">
                    {a.body}
                  </p>
                </div>
              ),
            },
            {
              key: "category",
              header: "Category",
              render: (a) => <Badge tone="brand">{a.category}</Badge>,
            },
            {
              key: "audience",
              header: "Audience",
              render: (a) => (
                <span className="text-xs">{titleCase(a.audience)}</span>
              ),
            },
            {
              key: "author",
              header: "Published by",
              render: (a) => (
                <span className="text-xs text-ink-muted">
                  {a.author?.name ?? "—"}
                </span>
              ),
            },
            {
              key: "publishedAt",
              header: "Published",
              render: (a) => (
                <span className="text-xs">{relativeTime(a.publishedAt)}</span>
              ),
            },
          ]}
          rows={data?.data ?? []}
          rowKey={(a) => a.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          emptyTitle="No announcements"
          emptyMessage="Published notices will appear here."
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
      </Card>

      <ComposeAnnouncement
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        onDone={() => {
          push("Announcement published");
          void queryClient.invalidateQueries({ queryKey: ["announcements"] });
        }}
      />
    </div>
  );
}

function ComposeAnnouncement({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    title: "",
    body: "",
    category: "GENERAL",
    audience: "ALL",
  });
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiPost("/announcements", { ...form, publish: true });
      onDone();
      onClose();
      setForm({ title: "", body: "", category: "GENERAL", audience: "ALL" });
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Could not publish");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New announcement"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Publish</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Title" required>
          <Input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            required
          />
        </Field>
        <Field label="Message" required>
          <Textarea
            value={form.body}
            onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            rows={5}
            required
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <Select
              value={form.category}
              onChange={(e) =>
                setForm((f) => ({ ...f, category: e.target.value }))
              }
            >
              <option value="GENERAL">General</option>
              <option value="ACADEMIC">Academic</option>
              <option value="LIBRARY">Library</option>
              <option value="SPORTS">Sports</option>
              <option value="EXAMINATION">Examination</option>
              <option value="FINANCE">Finance</option>
            </Select>
          </Field>
          <Field label="Audience">
            <Select
              value={form.audience}
              onChange={(e) =>
                setForm((f) => ({ ...f, audience: e.target.value }))
              }
            >
              <option value="ALL">Everyone</option>
              <option value="STUDENTS">Students</option>
              <option value="STAFF">Staff</option>
            </Select>
          </Field>
        </div>
        {error && <p className="text-xs font-medium text-danger">{error}</p>}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Notifications
export function Notifications() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["notifications", page],
    queryFn: () =>
      apiList<Notification>(`/notifications${qs({ page, pageSize: 15 })}`),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiPost(`/notifications/${id}/read`),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const markAll = useMutation({
    mutationFn: () => apiPost("/notifications/read-all"),
    onSuccess: () => {
      push("All notifications marked as read");
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  return (
    <div>
      <PageHeader
        breadcrumb="My account"
        title="Notifications"
        description="Updates relevant to your role."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => markAll.mutate()}
          >
            Mark all read
          </Button>
        }
      />
      <Card>
        {isLoading ? (
          <LoadingSkeleton rows={8} />
        ) : error ? (
          <EmptyState
            title="Could not load notifications"
            message={(error as Error).message}
           illustration="results" />
        ) : !data?.data.length ? (
          <EmptyState
            title="No notifications"
            message="You're all caught up."
            illustration="notifications"
          />
        ) : (
          <>
            <ul className="divide-y divide-line/70">
              {data.data.map((n) => (
                <li
                  key={n.id}
                  className={`flex items-start gap-3 px-4 py-3 ${!n.isRead ? "bg-brand-tint/40" : ""}`}
                >
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.isRead ? "bg-line" : "bg-gold"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-ink">
                      {n.title}
                    </p>
                    {n.body && (
                      <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                        {n.body}
                      </p>
                    )}
                    <p className="mt-1 text-2xs text-ink-faint">
                      {relativeTime(n.createdAt)}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      onClick={() => markRead.mutate(n.id)}
                      className="shrink-0 text-2xs font-semibold text-brand hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          </>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Calendar
export function CalendarPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["events"],
    queryFn: () => apiGet<SchoolEvent[]>("/events"),
  });

  const grouped = (data ?? []).reduce<Record<string, SchoolEvent[]>>(
    (acc, e) => {
      const key = new Date(e.startsAt).toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
      });
      (acc[key] ??= []).push(e);
      return acc;
    },
    {},
  );

  return (
    <div>
      <PageHeader
        breadcrumb="Workspace"
        title="School calendar"
        description="Events, examinations, holidays and meetings."
      />
      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={6} />
        </Card>
      ) : !data?.length ? (
        <Card>
          <EmptyState
            title="No upcoming events"
            message="Scheduled events will appear here."
            illustration="events"
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).map(([month, events]) => (
            <Card key={month}>
              <CardHeader
                title={month}
                description={`${events.length} event${events.length === 1 ? "" : "s"}`}
              />
              <ul className="divide-y divide-line/70">
                {events.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                      <span className="text-sm font-bold leading-none">
                        {new Date(e.startsAt).getDate()}
                      </span>
                      <span className="mt-0.5 text-[8px] font-semibold uppercase leading-none">
                        {new Date(e.startsAt).toLocaleString("en", {
                          weekday: "short",
                        })}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-ink">
                        {e.title}
                      </p>
                      <p className="text-2xs text-ink-muted">
                        {formatDateTime(e.startsAt)}
                        {e.location ? ` · ${e.location}` : ""}
                      </p>
                    </div>
                    <Badge tone="neutral">{titleCase(e.type)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Reports
const REPORT_TYPES = [
  { value: "enrollment", label: "Student enrolment" },
  { value: "attendance", label: "Attendance" },
  { value: "academic-performance", label: "Academic performance" },
  { value: "fees", label: "Fees and balances" },
  { value: "discipline", label: "Discipline cases" },
  { value: "staff-workload", label: "Staff workload" },
  { value: "library-inventory", label: "Library inventory" },
  { value: "library-borrowing", label: "Library borrowing" },
  { value: "sports", label: "Sports participation" },
  { value: "recruitment", label: "Recruitment" },
  { value: "syllabus-coverage", label: "Syllabus coverage" },
  { value: "audit-logs", label: "Audit logs" },
];

export function Reports() {
  const { push } = useToast();
  const [type, setType] = useState("enrollment");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, setResult] = useState<{
    title: string;
    rows: Record<string, unknown>[];
    count: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    try {
      const data = await apiGet<{
        title: string;
        rows: Record<string, unknown>[];
        count: number;
      }>(`/reports/${type}${qs({ from, to })}`);
      setResult(data);
    } catch (err) {
      push(
        err instanceof RequestError
          ? err.message
          : "Could not generate the report",
        "error",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void run(); /* eslint-disable-next-line */
  }, [type]);

  const headers = result?.rows[0] ? Object.keys(result.rows[0]) : [];

  return (
    <div>
      <PageHeader
        breadcrumb="Insights"
        title="Reports"
        description="Generate, review and export school records."
        actions={
          <Button
            variant="secondary"
            icon={<Download size={15} />}
            onClick={() =>
              void downloadCsv(
                `/reports/${type}${qs({ from, to, format: "csv" })}`,
                `${type}.csv`,
              )
            }
          >
            Export CSV
          </Button>
        }
      />

      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-2 p-3">
          <Field label="Report" className="w-full sm:w-56">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              {REPORT_TYPES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From" className="w-full sm:w-40">
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Field>
          <Field label="To" className="w-full sm:w-40">
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </Field>
          <Button onClick={() => void run()} loading={loading}>
            Generate
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={result?.title ?? "Report"}
          description={result ? `${result.count} rows` : undefined}
          action={
            <Button
              variant="ghost"
              size="sm"
              icon={<FileText size={14} />}
              onClick={() => window.print()}
              className="no-print"
            >
              Print
            </Button>
          }
        />
        {loading ? (
          <LoadingSkeleton rows={8} />
        ) : !result?.rows.length ? (
          <EmptyState
            title="No data"
            message="There are no records for this report and period."
            illustration="data"
          />
        ) : (
          <div className="max-h-[600px] overflow-auto">
            <table className="data-table">
              <thead className="sticky top-0">
                <tr>
                  {headers.map((h) => (
                    <th key={h}>{titleCase(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={i}>
                    {headers.map((h) => (
                      <td key={h} className="max-w-[240px] truncate">
                        {String(row[h] ?? "—")}
                      </td>
                    ))}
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

// ---------------------------------------------------------------- Audit log
export function AuditLogPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["audit", page, search],
    queryFn: () =>
      apiList<AuditLog>(
        `/admin/audit-logs${qs({ page, pageSize: 25, search })}`,
      ),
  });

  const columns: Column<AuditLog>[] = [
    {
      key: "action",
      header: "Action",
      render: (a) => <Badge tone="neutral">{titleCase(a.action)}</Badge>,
    },
    { key: "entityType", header: "Entity", render: (a) => a.entityType },
    {
      key: "actor",
      header: "Actor",
      render: (a) =>
        a.actor?.name ?? <span className="text-ink-faint">System</span>,
    },
    {
      key: "role",
      header: "Role",
      render: (a) => (
        <span className="text-xs text-ink-muted">
          {a.actor?.role?.replace(/_/g, " ") ?? "—"}
        </span>
      ),
    },
    {
      key: "ip",
      header: "IP",
      render: (a) => (
        <span className="font-mono text-2xs text-ink-muted">
          {a.ipAddress ?? "—"}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "When",
      render: (a) => (
        <span className="text-xs">{formatDateTime(a.createdAt)}</span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Insights"
        title="Audit log"
        description="Every sensitive action recorded with actor, time and source."
      />
      <Card>
        <div className="border-b border-line p-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search action or actor…"
            className="w-full sm:w-64"
          />
        </div>
        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(a) => a.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          emptyTitle="No audit entries"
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
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Settings
export function Settings() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiGet<SchoolSettings>("/admin/settings"),
  });
  const [form, setForm] = useState<Partial<SchoolSettings>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiPatch("/admin/settings", {
        schoolName: form.schoolName,
        schoolMotto: form.schoolMotto,
        schoolAddress: form.schoolAddress,
        schoolPhone: form.schoolPhone,
        schoolEmail: form.schoolEmail,
        libraryLoanDays: Number(form.libraryLoanDays),
        libraryMaxActiveLoans: Number(form.libraryMaxActiveLoans),
        libraryMaxRenewals: Number(form.libraryMaxRenewals),
        libraryFineEnabled: form.libraryFineEnabled,
        libraryFinePerDay: Number(form.libraryFinePerDay),
        lessonDurationMinutes: Number(form.lessonDurationMinutes),
        schoolStartTime: form.schoolStartTime,
        schoolEndTime: form.schoolEndTime,
        breakStartTime: form.breakStartTime,
        breakEndTime: form.breakEndTime,
      });
      push("Settings saved");
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
    } catch (err) {
      setError(
        err instanceof RequestError ? err.message : "Could not save settings",
      );
    }
  };

  if (isLoading)
    return (
      <Card>
        <LoadingSkeleton rows={8} />
      </Card>
    );

  return (
    <div>
      <PageHeader
        breadcrumb="Insights"
        title="School settings"
        description="Institutional identity, schedule and library policy."
      />
      <form onSubmit={save} className="space-y-4">
        <Card>
          <CardHeader title="School identity" />
          <div className="grid gap-3.5 p-4 sm:grid-cols-2">
            <Field label="School name">
              <Input
                value={form.schoolName ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolName: e.target.value }))
                }
              />
            </Field>
            <Field label="Motto">
              <Input
                value={form.schoolMotto ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolMotto: e.target.value }))
                }
              />
            </Field>
            <Field label="Address">
              <Input
                value={form.schoolAddress ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolAddress: e.target.value }))
                }
              />
            </Field>
            <Field label="Phone">
              <Input
                value={form.schoolPhone ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolPhone: e.target.value }))
                }
              />
            </Field>
            <Field label="Email" className="sm:col-span-2">
              <Input
                type="email"
                value={form.schoolEmail ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolEmail: e.target.value }))
                }
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="School day"
            description="Used for timetable conflict detection"
          />
          <div className="grid gap-3.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Start time">
              <Input
                value={form.schoolStartTime ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolStartTime: e.target.value }))
                }
                placeholder="08:00"
              />
            </Field>
            <Field label="End time">
              <Input
                value={form.schoolEndTime ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, schoolEndTime: e.target.value }))
                }
                placeholder="16:00"
              />
            </Field>
            <Field label="Lesson duration (minutes)">
              <Input
                type="number"
                value={form.lessonDurationMinutes ?? 40}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    lessonDurationMinutes: Number(e.target.value),
                  }))
                }
              />
            </Field>
            <Field label="Break start">
              <Input
                value={form.breakStartTime ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, breakStartTime: e.target.value }))
                }
              />
            </Field>
            <Field label="Break end">
              <Input
                value={form.breakEndTime ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, breakEndTime: e.target.value }))
                }
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Library policy"
            description="Loan periods, limits and fines"
          />
          <div className="grid gap-3.5 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Loan period (days)">
              <Input
                type="number"
                value={form.libraryLoanDays ?? 14}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    libraryLoanDays: Number(e.target.value),
                  }))
                }
              />
            </Field>
            <Field label="Max active loans">
              <Input
                type="number"
                value={form.libraryMaxActiveLoans ?? 3}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    libraryMaxActiveLoans: Number(e.target.value),
                  }))
                }
              />
            </Field>
            <Field label="Max renewals">
              <Input
                type="number"
                value={form.libraryMaxRenewals ?? 1}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    libraryMaxRenewals: Number(e.target.value),
                  }))
                }
              />
            </Field>
            <Field label="Fine per day">
              <Input
                type="number"
                value={form.libraryFinePerDay ?? 0}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    libraryFinePerDay: Number(e.target.value),
                  }))
                }
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-ink-muted sm:col-span-2">
              <input
                type="checkbox"
                checked={!!form.libraryFineEnabled}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    libraryFineEnabled: e.target.checked,
                  }))
                }
                className="h-3.5 w-3.5 rounded border-line text-brand"
              />
              Enable library fines
            </label>
          </div>
        </Card>

        {error && <p className="text-xs font-medium text-danger">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button type="submit" icon={<SettingsIcon size={15} />}>
            Save settings
          </Button>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- Profile
export function Profile() {
  const { user, isAdmin } = useAuth();
  const { push } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: () => apiGet<any>("/auth/me"),
  });
  const [pwd, setPwd] = useState({
    currentPassword: "",
    newPassword: "",
    confirm: "",
  });
  const [error, setError] = useState("");

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (pwd.newPassword !== pwd.confirm)
      return setError("Passwords do not match");
    try {
      await apiPost("/auth/change-password", {
        currentPassword: pwd.currentPassword,
        newPassword: pwd.newPassword,
      });
      push("Password updated");
      setPwd({ currentPassword: "", newPassword: "", confirm: "" });
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not change the password",
      );
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumb="My account"
        title="My profile"
        description="Your account details and security."
      />
      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={4} />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <Card>
            <CardHeader title="Account" />
            <div className="p-4">
              <div className="flex items-center gap-3">
                <div className="grid h-14 w-14 place-items-center rounded-full bg-brand text-base font-bold text-gold">
                  {initials(user?.name ?? "")}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {data?.profile?.name}
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    {data?.profile?.email}
                  </p>
                  <Badge tone="brand" className="mt-1">
                    {titleCase(user?.role ?? "")}
                  </Badge>
                </div>
              </div>
              <dl className="mt-4 space-y-2.5 border-t border-line pt-4 text-[13px]">
                {data?.profile?.staff && (
                  <>
                    <Row
                      label="Staff number"
                      value={data.profile.staff.staffNumber}
                    />
                    <Row
                      label="Job title"
                      value={data.profile.staff.jobTitle ?? "—"}
                    />
                  </>
                )}
                {data?.profile?.student && (
                  <>
                    <Row
                      label="Admission no."
                      value={data.profile.student.admissionNumber}
                    />
                    <Row
                      label="Class"
                      value={data.profile.student.class?.name ?? "—"}
                    />
                  </>
                )}
                <Row
                  label="Last sign-in"
                  value={formatDateTime(data?.profile?.lastLoginAt)}
                />
                {isAdmin && (
                  <Row
                    label="Administrator"
                    value={
                      <Badge tone="gold">
                        <ShieldCheck size={10} /> Full access
                      </Badge>
                    }
                  />
                )}
              </dl>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Change password"
              description="Use at least 8 characters."
            />
            <form onSubmit={changePassword} className="space-y-3.5 p-4">
              <Field label="Current password" required>
                <Input
                  type="password"
                  value={pwd.currentPassword}
                  onChange={(e) =>
                    setPwd((p) => ({ ...p, currentPassword: e.target.value }))
                  }
                  required
                />
              </Field>
              <Field label="New password" required>
                <Input
                  type="password"
                  value={pwd.newPassword}
                  onChange={(e) =>
                    setPwd((p) => ({ ...p, newPassword: e.target.value }))
                  }
                  required
                />
              </Field>
              <Field label="Confirm new password" required>
                <Input
                  type="password"
                  value={pwd.confirm}
                  onChange={(e) =>
                    setPwd((p) => ({ ...p, confirm: e.target.value }))
                  }
                  required
                />
              </Field>
              {error && (
                <p className="text-xs font-medium text-danger">{error}</p>
              )}
              <Button type="submit" icon={<ShieldCheck size={15} />}>
                Update password
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </dt>
      <dd className="text-right text-ink">{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- Search
export function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get("q") ?? "";
  const [search, setSearch] = useState(q);

  const { data: students, isLoading } = useQuery({
    queryKey: ["search", "students", search],
    queryFn: () => apiList<any>(`/students${qs({ search, pageSize: 10 })}`),
    enabled: search.length > 1,
  });

  const { data: books } = useQuery({
    queryKey: ["search", "books", search],
    queryFn: () =>
      apiList<any>(`/library/books${qs({ search, pageSize: 10 })}`),
    enabled: search.length > 1,
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Workspace"
        title="Search"
        description="Find students and library titles across the school."
      />
      <Card className="mb-4">
        <div className="p-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search students or books…"
          />
        </div>
      </Card>

      {!search ? (
        <Card>
          <EmptyState
            title="Start typing"
            message="Search for a student by name or admission number, or a book title."
           illustration="results" />
        </Card>
      ) : isLoading ? (
        <Card>
          <LoadingSkeleton rows={4} />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Students"
              description={`${students?.meta.total ?? 0} matches`}
            />
            {!students?.data.length ? (
              <EmptyState title="No students found"  illustration="students" />
            ) : (
              <ul className="divide-y divide-line/70">
                {students.data.map((s: any) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between px-4 py-2.5"
                  >
                    <div>
                      <p className="text-[13px] font-medium">
                        {s.firstName} {s.lastName}
                      </p>
                      <p className="text-2xs text-ink-muted">
                        {s.admissionNumber}
                      </p>
                    </div>
                    <Badge tone="neutral">{s.class?.name ?? "No class"}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader
              title="Library titles"
              description={`${books?.meta.total ?? 0} matches`}
            />
            {!books?.data.length ? (
              <EmptyState
                title="No books found"
                illustration="books"
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {books.data.map((b: any) => (
                  <li
                    key={b.id}
                    className="flex items-center justify-between px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">
                        {b.title}
                      </p>
                      <p className="truncate text-2xs text-ink-muted">
                        {b.authors}
                      </p>
                    </div>
                    <Badge tone="neutral">{b.availableCopies} available</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
