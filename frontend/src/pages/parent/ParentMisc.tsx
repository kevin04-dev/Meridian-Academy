import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  Mail,
  Megaphone,
  MessageSquarePlus,
  Send,
  UserRound,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  qs,
  RequestError,
} from "../../services/api";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDate, formatDateTime, relativeTime } from "../../lib/utils";
import { useParent } from "../../context/ParentContext";

// ---------------------------------------------------------------- messages
export function ParentMessages() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const { selectedChild } = useParent();
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["parent", "messages"],
    queryFn: () => apiGet<any[]>("/parent/messages"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="Messages"
        description="Conversations with your child's teachers and the school office."
        actions={
          <Button
            icon={<MessageSquarePlus size={15} />}
            onClick={() => setComposeOpen(true)}
          >
            New message
          </Button>
        }
      />

      <Card>
        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : error ? (
          <ErrorState
            message={(error as Error).message}
            onRetry={() => void refetch()}
          />
        ) : !data?.length ? (
          <EmptyState
            title="No conversations yet"
            message="Start a conversation with a teacher using the button above."
            illustration="students"
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => setOpenThread(t.id)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-brand-tint/50"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                    <Mail size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold">
                        {t.subject}
                      </span>
                      <span className="shrink-0 text-2xs text-ink-muted">
                        {relativeTime(t.lastMessageAt)}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink-muted">
                      {t.messages?.[0]?.body ?? "No messages"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ComposeMessage
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        defaultStudentId={selectedChild?.id}
        onSent={() => {
          push("Message sent");
          void queryClient.invalidateQueries({
            queryKey: ["parent", "messages"],
          });
        }}
      />
      <ThreadModal id={openThread} onClose={() => setOpenThread(null)} />
    </div>
  );
}

function ComposeMessage({
  open,
  onClose,
  defaultStudentId,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  defaultStudentId?: string;
  onSent: () => void;
}) {
  const { children } = useParent();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [studentId, setStudentId] = useState(defaultStudentId ?? "");
  const [error, setError] = useState("");

  const send = useMutation({
    mutationFn: () =>
      apiPost("/parent/messages", {
        subject,
        body,
        studentId: studentId || undefined,
      }),
    onSuccess: () => {
      onSent();
      onClose();
      setSubject("");
      setBody("");
    },
    onError: (err) =>
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not send the message",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New message"
      description="Messages are delivered to the school office and the relevant class teacher."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={send.isPending}
            onClick={() => {
              setError("");
              if (subject.trim().length < 3) return setError("Enter a subject");
              if (body.trim().length < 2) return setError("Enter a message");
              send.mutate();
            }}
          >
            <Send size={15} /> Send
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {children.length > 1 && (
          <Field label="About which child?">
            <Select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
            >
              <option value="">General enquiry</option>
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.firstName} {c.lastName} ({c.admissionNumber})
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Subject" required>
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={120}
          />
        </Field>
        <Field label="Message" required>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            maxLength={3000}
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

function ThreadModal({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [reply, setReply] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["parent", "thread", id],
    queryFn: () => apiGet<any>(`/parent/messages/${id}`),
    enabled: !!id,
  });

  const send = useMutation({
    mutationFn: () => apiPost(`/parent/messages/${id}/reply`, { body: reply }),
    onSuccess: () => {
      setReply("");
      void queryClient.invalidateQueries({
        queryKey: ["parent", "thread", id],
      });
      void queryClient.invalidateQueries({ queryKey: ["parent", "messages"] });
    },
  });

  return (
    <Modal
      open={!!id}
      onClose={onClose}
      title={data?.subject ?? "Conversation"}
      size="md"
    >
      {isLoading || !data ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="space-y-3">
          <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
            {data.messages.map((m: any) => {
              const mine = m.sender?.role === "PARENT";
              return (
                <div key={m.id} className={mine ? "text-right" : ""}>
                  <div
                    className={`inline-block max-w-[85%] rounded-lg px-3 py-2 text-left text-[13px] ${
                      mine ? "bg-brand text-white" : "bg-canvas text-ink"
                    }`}
                  >
                    {m.body}
                  </div>
                  <p className="mt-1 text-2xs text-ink-faint">
                    {m.sender?.name} · {formatDateTime(m.createdAt)}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="flex gap-2 border-t border-line pt-3">
            <Input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Write a reply…"
              onKeyDown={(e) => {
                if (e.key === "Enter" && reply.trim()) send.mutate();
              }}
            />
            <Button
              loading={send.isPending}
              disabled={!reply.trim()}
              onClick={() => send.mutate()}
              icon={<Send size={15} />}
            >
              Send
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- announcements
export function ParentAnnouncements() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ["parent", "announcements", page],
    queryFn: () =>
      apiList<any>(`/parent/announcements${qs({ page, pageSize: 10 })}`),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="Announcements"
        description="Notices published by the school."
      />
      <Card>
        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : !data?.data.length ? (
          <EmptyState title="No announcements" illustration="results" />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.data.map((a) => (
              <li key={a.id} className="px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Megaphone size={15} className="text-brand" />
                    <p className="text-[13px] font-semibold">{a.title}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">{a.category}</Badge>
                    <span className="text-2xs text-ink-muted">
                      {formatDate(a.publishedAt)}
                    </span>
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-ink-muted">
                  {a.body}
                </p>
                {a.author && (
                  <p className="mt-1 text-2xs text-ink-faint">
                    — {a.author.name}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- notifications
export function ParentNotifications() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["notifications", "parent"],
    queryFn: () => apiList<any>(`/notifications${qs({ pageSize: 50 })}`),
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
        breadcrumb="Parent portal"
        title="Notifications"
        description="Attendance alerts, fee reminders and result publications."
        actions={
          <Button
            variant="secondary"
            onClick={() => markAll.mutate()}
            loading={markAll.isPending}
          >
            Mark all read
          </Button>
        }
      />
      <Card>
        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : !data?.data.length ? (
          <EmptyState title="No notifications" illustration="data" />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.data.map((n) => (
              <li key={n.id} className="flex items-start gap-3 px-4 py-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                    n.isRead ? "bg-line-strong" : "bg-brand"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[13px] ${n.isRead ? "text-ink-muted" : "font-semibold"}`}
                  >
                    {n.title}
                  </p>
                  {n.body && (
                    <p className="mt-0.5 text-xs text-ink-muted">{n.body}</p>
                  )}
                  <p className="mt-1 text-2xs text-ink-faint">
                    {relativeTime(n.createdAt)}
                  </p>
                </div>
                <Badge tone="neutral">{n.type}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- calendar
export function ParentCalendar() {
  const { data, isLoading } = useQuery({
    queryKey: ["events", "parent"],
    queryFn: () => apiGet<any[]>("/events"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="School calendar"
        description="Upcoming events, meetings and examination windows."
      />
      <Card>
        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : !data?.length ? (
          <EmptyState title="No upcoming events" illustration="data" />
        ) : (
          <ul className="divide-y divide-line/70">
            {data.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                  <CalendarDays size={17} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold">{e.title}</p>
                  <p className="text-2xs text-ink-muted">
                    {formatDate(e.startsAt)}
                    {e.location ? ` · ${e.location}` : ""}
                  </p>
                </div>
                <Badge tone="neutral">{e.type}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- profile
export function ParentProfile() {
  const { parent, user, refresh } = useParent();
  const { push } = useToast();
  const [phone, setPhone] = useState(parent?.phone ?? "");
  const [occupation, setOccupation] = useState("");
  const [address, setAddress] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPatch("/parent/me", {
        phone,
        occupation: occupation || undefined,
        address: address || undefined,
      }),
    onSuccess: async () => {
      push("Profile updated");
      await refresh();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="My profile"
        description="Contact details used for school communication."
      />
      <Card className="max-w-xl">
        <CardHeader title="Account" />
        <div className="space-y-4 p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-full bg-brand text-gold">
              <UserRound size={22} />
            </div>
            <div>
              <p className="text-sm font-semibold">
                {parent?.firstName} {parent?.lastName}
              </p>
              <p className="text-xs text-ink-muted">{user?.email}</p>
            </div>
          </div>
          <Field label="Phone number">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Occupation">
            <Input
              value={occupation}
              onChange={(e) => setOccupation(e.target.value)}
            />
          </Field>
          <Field label="Address">
            <Textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={3}
            />
          </Field>
          <div className="flex items-center gap-2">
            <Bell size={14} className="text-ink-faint" />
            <p className="text-2xs text-ink-muted">
              Notifications are sent to your account email and phone number.
            </p>
          </div>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save changes
          </Button>
        </div>
      </Card>
    </div>
  );
}
