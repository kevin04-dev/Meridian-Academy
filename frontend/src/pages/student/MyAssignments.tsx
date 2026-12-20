import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Paperclip,
  Send,
} from "lucide-react";
import { apiGet, apiPost, RequestError } from "../../services/api";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatCardSkeleton,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import {
  formatDate,
  formatDateTime,
  formatPercent,
  titleCase,
} from "../../lib/utils";
import type { MyAssignment } from "../../types";

type Filter = "all" | "pending" | "submitted" | "marked" | "overdue";

export default function MyAssignments() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [active, setActive] = useState<MyAssignment | null>(null);
  const [answer, setAnswer] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["my-assignments"],
    queryFn: () =>
      apiGet<{
        assignments: MyAssignment[];
        summary: {
          total: number;
          pending: number;
          overdue: number;
          submitted: number;
          marked: number;
        };
      }>("/assignments/my"),
  });

  const submit = useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) =>
      apiPost(`/assignments/${id}/submissions`, { content }),
    onSuccess: () => {
      push("Assignment submitted");
      setActive(null);
      setAnswer("");
      void queryClient.invalidateQueries({ queryKey: ["my-assignments"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not submit",
        "error",
      ),
  });

  const assignments = data?.assignments ?? [];
  const summary = data?.summary;

  const filtered = useMemo(() => {
    if (filter === "all") return assignments;
    if (filter === "pending")
      return assignments.filter((a) => a.status === "PENDING");
    if (filter === "submitted")
      return assignments.filter((a) => a.status === "SUBMITTED");
    if (filter === "marked")
      return assignments.filter((a) => a.status === "MARKED");
    return assignments.filter((a) => a.status === "OVERDUE");
  }, [assignments, filter]);

  const cards = [
    { label: "Not yet submitted", value: summary?.pending ?? 0, tone: "text-gold" },
    { label: "Overdue", value: summary?.overdue ?? 0, tone: "text-danger" },
    {
      label: "Awaiting marks",
      value: summary?.submitted ?? 0,
      tone: "text-info",
    },
    { label: "Marked", value: summary?.marked ?? 0, tone: "text-success" },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Learning"
        title="My assignments"
        description="Everything your teachers have set, with deadlines and marks."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <StatCardSkeleton key={i} />
            ))
          : cards.map((c) => (
              <Card key={c.label} className="px-4 py-3">
                <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                  {c.label}
                </p>
                <p className={`mt-1 text-2xl font-bold tabular-nums ${c.tone}`}>
                  {c.value}
                </p>
              </Card>
            ))}
      </div>

      <Card>
        <div className="border-b border-line px-3 pt-1">
          <Tabs
            tabs={[
              { value: "all", label: "All", count: assignments.length },
              {
                value: "pending",
                label: "Outstanding",
                count: summary?.pending,
              },
              { value: "overdue", label: "Overdue", count: summary?.overdue },
              {
                value: "submitted",
                label: "Submitted",
                count: summary?.submitted,
              },
              { value: "marked", label: "Marked", count: summary?.marked },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as Filter)}
          />
        </div>

        {isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : error ? (
          <EmptyState
            title="Could not load your assignments"
            message={(error as Error).message}
          />
        ) : !filtered.length ? (
          <EmptyState
            illustration="tasks"
            title={
              filter === "all" ? "Nothing set yet" : "Nothing in this list"
            }
            message={
              filter === "all"
                ? "When a teacher sets homework it will appear here."
                : "Try another tab."
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {filtered.map((a) => {
              const percent =
                a.submission?.score != null && a.totalMarks
                  ? (a.submission.score / a.totalMarks) * 100
                  : null;
              return (
                <li key={a.id} className="px-4 py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-ink">{a.title}</p>
                        <StatusBadge status={a.status} />
                        <Badge tone="neutral">{titleCase(a.type)}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {a.subject?.name} · set by{" "}
                        {a.teacher
                          ? `${a.teacher.firstName} ${a.teacher.lastName}`
                          : "the school"}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-2xs text-ink-faint">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock size={11} />
                          Due {formatDateTime(a.dueAt)}
                        </span>
                        {a.attachments.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Paperclip size={11} />
                            {a.attachments.length} attachment
                            {a.attachments.length === 1 ? "" : "s"}
                          </span>
                        )}
                        <span>Out of {a.totalMarks}</span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      {percent != null && (
                        <div className="text-right">
                          <p className="text-sm font-bold tabular-nums text-ink">
                            {a.submission?.score}/{a.totalMarks}
                          </p>
                          <p className="text-2xs text-ink-muted">
                            {formatPercent(percent, 0)}
                          </p>
                        </div>
                      )}
                      {!a.submission ? (
                        <Button
                          size="sm"
                          icon={<Send size={13} />}
                          onClick={() => {
                            setActive(a);
                            setAnswer("");
                          }}
                          disabled={
                            a.status === "OVERDUE" && !a.allowLateSubmission
                          }
                        >
                          Submit
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<FileText size={13} />}
                          onClick={() => setActive(a)}
                        >
                          View
                        </Button>
                      )}
                    </div>
                  </div>

                  {a.submission?.feedback && (
                    <div className="mt-2.5 rounded-lg border border-line bg-canvas/60 p-2.5">
                      <p className="mb-0.5 flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                        <CheckCircle2 size={11} /> Teacher feedback
                      </p>
                      <p className="whitespace-pre-wrap text-[13px] text-ink">
                        {a.submission.feedback}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Modal
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title={active?.title ?? ""}
        description={
          active
            ? `${active.subject?.name} · ${formatDate(active.dueAt)} · out of ${active.totalMarks}`
            : undefined
        }
        size="lg"
        footer={
          active && !active.submission ? (
            <>
              <Button variant="secondary" onClick={() => setActive(null)}>
                Cancel
              </Button>
              <Button
                loading={submit.isPending}
                icon={<ClipboardCheck size={15} />}
                onClick={() => {
                  if (!active) return;
                  if (!answer.trim()) {
                    push("Write your answer before submitting", "error");
                    return;
                  }
                  submit.mutate({ id: active.id, content: answer });
                }}
              >
                Submit work
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setActive(null)}>
              Close
            </Button>
          )
        }
      >
        {active && (
          <div className="space-y-3.5">
            {active.description && (
              <div>
                <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                  Task
                </p>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                  {active.description}
                </p>
              </div>
            )}
            {active.instructions && (
              <div>
                <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                  Instructions
                </p>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                  {active.instructions}
                </p>
              </div>
            )}
            {active.attachments.length > 0 && (
              <div>
                <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                  Attachments
                </p>
                <ul className="space-y-1">
                  {active.attachments.map((file) => (
                    <li key={file.url}>
                      <a
                        href={file.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-brand hover:underline"
                      >
                        <Paperclip size={12} />
                        {file.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {active.submission ? (
              <div className="rounded-lg border border-line bg-canvas/60 p-3">
                <p className="mb-1 flex items-center justify-between text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                  <span>Your submission</span>
                  <span>{formatDateTime(active.submission.submittedAt)}</span>
                </p>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                  {active.submission.content || "No written answer provided."}
                </p>
                {active.submission.markedAt && (
                  <p className="mt-2 border-t border-line pt-2 text-[13px] font-semibold text-ink">
                    Mark: {active.submission.score}/{active.totalMarks}
                  </p>
                )}
              </div>
            ) : (
              <Field
                label="Your answer"
                required
                hint="File uploads are handled by your teacher through the class folder."
              >
                <Textarea
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Write your answer here…"
                  className="min-h-[140px]"
                />
              </Field>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
