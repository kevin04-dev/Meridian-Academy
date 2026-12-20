import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Mail,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  XCircle,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  apiDelete,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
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
import { formatDateTime, relativeTime, titleCase } from "../../lib/utils";
import { roleLabels } from "../../config/navigation";
import type { Role } from "../../types";

type Tab = "compose" | "scheduled" | "templates" | "logs" | "automation";

export default function CommunicationCentre() {
  const [tab, setTab] = useState<Tab>("compose");

  const { data: stats } = useQuery({
    queryKey: ["comms", "stats"],
    queryFn: () => apiGet<any>("/communications/stats"),
  });

  const { data: providers } = useQuery({
    queryKey: ["comms", "providers"],
    queryFn: () => apiGet<any>("/communications/providers"),
  });

  const channel = (name: string) =>
    stats?.byChannel?.find((c: any) => c.channel === name) ?? {
      sent: 0,
      failed: 0,
    };

  return (
    <div>
      <PageHeader
        breadcrumb="Insights"
        title="Communication centre"
        description="SMS, email and in-app messaging with delivery tracking, templates and automation."
      />

      {!providers?.sms?.configured || !providers?.email?.configured ? (
        <Card className="mb-4 border-warning/40 bg-warning/5">
          <div className="flex gap-3 p-4">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-[#9A6B0F]"
            />
            <div className="text-xs leading-relaxed text-ink-muted">
              <p className="font-semibold text-[#9A6B0F]">
                Some channels are not configured
              </p>
              <p className="mt-1">
                {!providers?.sms?.configured &&
                  "SMS provider is not configured. "}
                {!providers?.email?.configured &&
                  "SMTP email is not configured. "}
                In-app notifications work regardless. Undelivered messages are
                recorded as failed with the reason, so nothing is silently lost.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      <StatGrid>
        <StatCard
          label="SMS sent (30d)"
          value={channel("SMS").sent}
          icon={Smartphone}
          tone="brand"
          hint={
            channel("SMS").failed
              ? `${channel("SMS").failed} failed`
              : undefined
          }
        />
        <StatCard
          label="Email sent (30d)"
          value={channel("EMAIL").sent}
          icon={Mail}
          tone="info"
          hint={
            channel("EMAIL").failed
              ? `${channel("EMAIL").failed} failed`
              : undefined
          }
        />
        <StatCard
          label="Pending scheduled"
          value={stats?.scheduledPending ?? 0}
          icon={CalendarClock}
          tone="warning"
        />
        <StatCard
          label="Active templates"
          value={stats?.activeTemplates ?? 0}
          icon={MessageSquare}
          tone="gold"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "compose", label: "Send message" },
              { value: "scheduled", label: "Scheduled" },
              { value: "templates", label: "Templates" },
              { value: "logs", label: "Delivery log" },
              { value: "automation", label: "Automation" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "compose" && <ComposeTab />}
        {tab === "scheduled" && <ScheduledTab />}
        {tab === "templates" && <TemplatesTab />}
        {tab === "logs" && <LogsTab />}
        {tab === "automation" && <AutomationTab />}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- compose
function ComposeTab() {
  const { push } = useToast();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [channels, setChannels] = useState<string[]>(["IN_APP"]);
  const [audience, setAudience] = useState("ALL");
  const [role, setRole] = useState<string>("STUDENT");
  const [classId, setClassId] = useState("");
  const [result, setResult] = useState<any>(null);

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<any[]>("/classes"),
  });

  const { data: templates } = useQuery({
    queryKey: ["comms", "templates"],
    queryFn: () => apiGet<any[]>("/communications/templates"),
  });

  const send = useMutation({
    mutationFn: () =>
      apiPost<any>("/communications/send", {
        title,
        message,
        channels,
        audience,
        role: audience === "ROLE" ? role : undefined,
        classId: audience === "CLASS" ? classId : undefined,
      }),
    onSuccess: (r) => {
      setResult(r);
      push(`${r.delivered} of ${r.attempted} messages delivered`);
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not send",
        "error",
      ),
  });

  const toggleChannel = (c: string) =>
    setChannels((list) =>
      list.includes(c) ? list.filter((x) => x !== c) : [...list, c],
    );

  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[1fr_290px]">
      <div className="space-y-4">
        <Field
          label="Template (optional)"
          hint="Selecting a template fills the subject and body."
        >
          <Select
            onChange={(e) => {
              const t = templates?.find((x) => x.key === e.target.value);
              if (t) {
                setTitle(t.subject ?? t.name);
                setMessage(t.body);
              }
            }}
            defaultValue=""
          >
            <option value="">Write a custom message</option>
            {templates?.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Title / subject" required>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Fee reminder"
          />
        </Field>

        <Field
          label="Message"
          required
          hint="Use {{name}} to personalise per recipient."
        >
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={6}
          />
        </Field>

        <div>
          <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
            Channels
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              { key: "IN_APP", label: "In-app", icon: MessageSquare },
              { key: "SMS", label: "SMS", icon: Smartphone },
              { key: "EMAIL", label: "Email", icon: Mail },
            ].map((c) => {
              const Icon = c.icon;
              const active = channels.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => toggleChannel(c.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-brand bg-brand-soft text-brand"
                      : "border-line bg-surface text-ink-muted hover:border-brand/40"
                  }`}
                  aria-pressed={active}
                >
                  <Icon size={13} /> {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Audience">
            <Select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            >
              <option value="ALL">Everyone</option>
              <option value="STUDENTS">All students</option>
              <option value="PARENTS">All parents</option>
              <option value="ROLE">Specific role</option>
              <option value="CLASS">A class</option>
            </Select>
          </Field>
          {audience === "ROLE" && (
            <Field label="Role">
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                {(Object.keys(roleLabels) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {roleLabels[r]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {audience === "CLASS" && (
            <Field label="Class">
              <Select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
              >
                <option value="">Select…</option>
                {classes?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>

        <Button
          loading={send.isPending}
          onClick={() => {
            setResult(null);
            if (title.trim().length < 2) return push("Enter a title", "error");
            if (message.trim().length < 2)
              return push("Enter a message", "error");
            if (!channels.length)
              return push("Choose at least one channel", "error");
            if (audience === "CLASS" && !classId)
              return push("Choose a class", "error");
            send.mutate();
          }}
        >
          <Send size={15} /> Send now
        </Button>
      </div>

      <div className="space-y-3">
        {result ? (
          <Card className="p-3">
            <p className="text-sm font-semibold">Delivery summary</p>
            <div className="mt-2 space-y-1 text-[13px]">
              <div className="flex justify-between">
                <span className="text-ink-muted">Recipients</span>
                <span className="font-semibold">{result.recipients}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Delivered</span>
                <span className="font-semibold text-success">
                  {result.delivered}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Failed</span>
                <span className="font-semibold text-danger">
                  {result.failed}
                </span>
              </div>
            </div>
            {result.failed > 0 && (
              <div className="mt-2 rounded bg-danger/5 p-2 text-2xs text-ink-muted">
                <p className="font-semibold text-danger">Reasons</p>
                {result.results.map((r: any, i: number) => (
                  <p key={i} className="mt-0.5">
                    {r.recipient}: {r.error}
                  </p>
                ))}
              </div>
            )}
          </Card>
        ) : (
          <Card className="p-3 text-xs leading-relaxed text-ink-muted">
            <p className="mb-1 text-sm font-semibold text-ink">
              How delivery works
            </p>
            Each channel is attempted through its configured provider. In-app
            messages always succeed. SMS and email are recorded as failed with
            the provider's reason when no credentials are set — nothing is
            falsely reported as sent.
          </Card>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- scheduled
function ScheduledTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["comms", "scheduled", page, status],
    queryFn: () =>
      apiList<any>(
        `/communications/scheduled${qs({ page, pageSize: 20, status })}`,
      ),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => apiDelete(`/communications/scheduled/${id}`),
    onSuccess: () => {
      push("Scheduled message cancelled");
      setConfirm(null);
      void queryClient.invalidateQueries({ queryKey: ["comms"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not cancel",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "title",
      header: "Message",
      render: (n) => (
        <div>
          <p className="font-semibold">{n.title}</p>
          <p className="max-w-md truncate text-2xs text-ink-muted">{n.body}</p>
        </div>
      ),
    },
    {
      key: "channel",
      header: "Channel",
      render: (n) => <Badge tone="neutral">{n.channel}</Badge>,
    },
    {
      key: "audience",
      header: "Audience",
      render: (n) => <span className="text-xs">{titleCase(n.audience)}</span>,
    },
    {
      key: "scheduledFor",
      header: "Scheduled",
      render: (n) => (
        <span className="text-xs">{formatDateTime(n.scheduledFor)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (n) => <StatusBadge status={n.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (n) =>
        n.status === "QUEUED" ? (
          <Button size="sm" variant="ghost" onClick={() => setConfirm(n.id)}>
            Cancel
          </Button>
        ) : null,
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
          {["QUEUED", "SENT", "FAILED", "CANCELLED"].map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
        <Button
          className="ml-auto"
          icon={<Plus size={15} />}
          onClick={() => setOpen(true)}
        >
          Schedule message
        </Button>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(n) => n.id}
        loading={isLoading}
        emptyTitle="Nothing scheduled"
        emptyMessage="Schedule a message to reach people later."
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
      <ScheduleDialog
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          push("Message scheduled");
          void queryClient.invalidateQueries({ queryKey: ["comms"] });
        }}
      />
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && cancel.mutate(confirm)}
        loading={cancel.isPending}
        title="Cancel scheduled message"
        message="This message will not be sent."
        confirmLabel="Cancel message"
      />
    </>
  );
}

function ScheduleDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [channel, setChannel] = useState("IN_APP");
  const [audience, setAudience] = useState("ALL");
  const [scheduledFor, setScheduledFor] = useState("");
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/communications/scheduled", {
        title,
        body,
        channel,
        audience,
        scheduledFor: new Date(scheduledFor).toISOString(),
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not schedule",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Schedule a message"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (title.trim().length < 2) return setError("Enter a title");
              if (body.trim().length < 2) return setError("Enter a message");
              if (!scheduledFor) return setError("Choose a date and time");
              save.mutate();
            }}
          >
            Schedule
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Message" required>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Channel">
            <Select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="IN_APP">In-app</option>
              <option value="SMS">SMS</option>
              <option value="EMAIL">Email</option>
            </Select>
          </Field>
          <Field label="Audience">
            <Select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            >
              <option value="ALL">Everyone</option>
              <option value="STUDENTS">All students</option>
              <option value="PARENTS">All parents</option>
            </Select>
          </Field>
        </div>
        <Field label="Send at" required>
          <Input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
          />
        </Field>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- templates
function TemplatesTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["comms", "templates"],
    queryFn: () => apiGet<any[]>("/communications/templates"),
  });

  return (
    <>
      <div className="flex justify-end border-b border-line p-3">
        <Button icon={<Plus size={15} />} onClick={() => setOpen(true)}>
          New template
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.length ? (
        <EmptyState
          title="No templates"
          message="Create a reusable message."
          illustration="results"
        />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((t) => (
            <li key={t.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] font-semibold">{t.name}</p>
                  <Badge tone="neutral">{t.key}</Badge>
                  <Badge
                    tone={
                      t.channel === "SMS"
                        ? "brand"
                        : t.channel === "EMAIL"
                          ? "info"
                          : "neutral"
                    }
                  >
                    {t.channel}
                  </Badge>
                </div>
                <Badge tone={t.isActive ? "success" : "neutral"}>
                  {t.isActive ? "Active" : "Inactive"}
                </Badge>
              </div>
              <p className="mt-1 whitespace-pre-line text-xs text-ink-muted">
                {t.body}
              </p>
            </li>
          ))}
        </ul>
      )}
      <TemplateDialog
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          push("Template created");
          void queryClient.invalidateQueries({ queryKey: ["comms"] });
        }}
      />
    </>
  );
}

function TemplateDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [channel, setChannel] = useState("SMS");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/communications/templates", {
        key: key.toUpperCase(),
        name,
        channel,
        subject: subject || undefined,
        body,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setKey("");
      setName("");
      setSubject("");
      setBody("");
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New template"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!/^[A-Za-z0-9_]{2,}$/.test(key))
                return setError(
                  "Use letters, digits and underscores for the key",
                );
              if (name.trim().length < 3) return setError("Enter a name");
              if (body.trim().length < 5)
                return setError("Enter the message body");
              save.mutate();
            }}
          >
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Key"
            required
            hint="Unique, uppercase, e.g. FEE_REMINDER"
          >
            <Input
              value={key}
              onChange={(e) => setKey(e.target.value.toUpperCase())}
              className="font-mono"
            />
          </Field>
          <Field label="Channel">
            <Select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="SMS">SMS</option>
              <option value="EMAIL">Email</option>
              <option value="IN_APP">In-app</option>
            </Select>
          </Field>
        </div>
        <Field label="Name" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Subject / title">
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field
          label="Body"
          required
          hint="Use {{name}} to insert the recipient's name."
        >
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
          />
        </Field>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- logs
function LogsTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [channel, setChannel] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["comms", "logs", page, channel, status, search],
    queryFn: () =>
      apiList<any>(
        `/communications/logs${qs({ page, pageSize: 20, channel, status, search })}`,
      ),
  });

  const retry = useMutation({
    mutationFn: (id: string) =>
      apiPost<any>(`/communications/logs/${id}/retry`),
    onSuccess: (r) => {
      push(
        r.delivered ? "Message delivered" : `Still failing: ${r.error}`,
        r.delivered ? "success" : "error",
      );
      void queryClient.invalidateQueries({ queryKey: ["comms"] });
    },
    onError: (err) =>
      push(err instanceof RequestError ? err.message : "Retry failed", "error"),
  });

  const columns: Column<any>[] = [
    {
      key: "createdAt",
      header: "Time",
      render: (l) => (
        <span className="text-xs">{relativeTime(l.createdAt)}</span>
      ),
    },
    {
      key: "channel",
      header: "Channel",
      render: (l) => <Badge tone="neutral">{l.channel}</Badge>,
    },
    {
      key: "recipient",
      header: "Recipient",
      render: (l) => <span className="font-mono text-2xs">{l.recipient}</span>,
    },
    {
      key: "subject",
      header: "Message",
      render: (l) => (
        <span className="block max-w-xs truncate text-xs">
          {l.subject ?? l.body ?? "—"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (l) => (
        <span className="inline-flex items-center gap-1">
          {l.status === "SENT" ? (
            <CheckCircle2 size={13} className="text-success" />
          ) : l.status === "FAILED" ? (
            <XCircle size={13} className="text-danger" />
          ) : null}
          <StatusBadge status={l.status} />
        </span>
      ),
    },
    {
      key: "error",
      header: "Detail",
      render: (l) => (
        <span className="block max-w-[14rem] truncate text-2xs text-ink-muted">
          {l.error ?? l.provider ?? "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (l) =>
        l.status === "FAILED" ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<RefreshCw size={13} />}
            loading={retry.isPending && retry.variables === l.id}
            onClick={() => retry.mutate(l.id)}
          >
            Retry
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search recipient…"
          className="w-full sm:w-56"
        />
        <Select
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value);
            setPage(1);
          }}
          className="w-32"
        >
          <option value="">All channels</option>
          {["SMS", "EMAIL", "IN_APP"].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-36"
        >
          <option value="">All statuses</option>
          {["QUEUED", "SENT", "FAILED"].map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(l) => l.id}
        loading={isLoading}
        onRetry={() => void refetch()}
        emptyTitle="No messages yet"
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

// ---------------------------------------------------------------- automation
function AutomationTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [confirmAll, setConfirmAll] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["automation"],
    queryFn: () => apiGet<any>("/automation/jobs"),
  });

  const run = useMutation({
    mutationFn: (name: string) => apiPost<any>(`/automation/jobs/${name}/run`),
    onSuccess: (r) =>
      push(
        `${r.job}: ${r.delivered} delivered of ${r.affected} affected${r.skipped ? ` (${r.skipped})` : ""}`,
      ),
    onError: (err) =>
      push(err instanceof RequestError ? err.message : "Job failed", "error"),
  });

  const runAll = useMutation({
    mutationFn: () => apiPost<any[]>("/automation/jobs/run-all"),
    onSuccess: (r) => {
      push(`${r.length} jobs completed`);
      setConfirmAll(false);
      void queryClient.invalidateQueries({ queryKey: ["automation"] });
    },
    onError: (err) =>
      push(err instanceof RequestError ? err.message : "Run failed", "error"),
  });

  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      apiPatch("/automation/scheduler", { enabled }),
    onSuccess: () => {
      push("Scheduler updated");
      void queryClient.invalidateQueries({ queryKey: ["automation"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  const descriptions: Record<string, string> = {
    "absence-alerts": "SMS guardians of students marked absent today",
    "fee-reminders":
      "SMS guardians with an outstanding balance (once per month)",
    "event-reminders": "SMS parents about events in the next 48 hours",
    "approval-nudges":
      "In-app reminder to approvers about pending results and admissions",
    "scheduled-messages": "Sends scheduled messages that are now due",
  };

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
        <div>
          <p className="text-[13px] font-semibold">Background scheduler</p>
          <p className="text-2xs text-ink-muted">
            {data?.scheduler?.running
              ? `Running every ${data.scheduler.intervalMinutes} minutes`
              : "Stopped"}
            {data?.scheduler?.lastRunAt
              ? ` · last run ${relativeTime(data.scheduler.lastRunAt)}`
              : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={data?.scheduler?.enabled ? "secondary" : "primary"}
            loading={toggle.isPending}
            onClick={() => toggle.mutate(!data?.scheduler?.enabled)}
          >
            {data?.scheduler?.enabled
              ? "Disable scheduler"
              : "Enable scheduler"}
          </Button>
          <Button
            size="sm"
            icon={<Play size={14} />}
            onClick={() => setConfirmAll(true)}
          >
            Run all now
          </Button>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <ul className="space-y-2">
          {(data?.jobs ?? []).map((job: string) => (
            <li
              key={job}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3"
            >
              <div>
                <p className="text-[13px] font-semibold">
                  {titleCase(job.replace(/-/g, " "))}
                </p>
                <p className="text-2xs text-ink-muted">
                  {descriptions[job] ?? ""}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                icon={<Play size={13} />}
                loading={run.isPending && run.variables === job}
                onClick={() => run.mutate(job)}
              >
                Run
              </Button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-2xs text-ink-muted">
        Jobs are idempotent: running one twice cannot send the same alert again.
      </p>

      <ConfirmDialog
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        onConfirm={() => runAll.mutate()}
        loading={runAll.isPending}
        title="Run every automation job"
        message="Absence alerts, fee reminders, event reminders, approval nudges and scheduled messages will all run now."
        confirmLabel="Run all"
        tone="primary"
      />
    </div>
  );
}
