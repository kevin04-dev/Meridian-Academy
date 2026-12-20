import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Plus,
  Users,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  qs,
  RequestError,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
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
import { formatDate, formatDateTime, titleCase } from "../../lib/utils";
import type {
  Assignment,
  AssignmentRosterRow,
  ClassGroup,
  Paginated,
  Subject,
} from "../../types";

const schema = z.object({
  title: z.string().min(3, "Give the work a clear title"),
  type: z.enum(["HOMEWORK", "ASSIGNMENT", "PROJECT", "PRACTICAL", "REVISION"]),
  classId: z.string().min(1, "Choose a class"),
  subjectId: z.string().min(1, "Choose a subject"),
  totalMarks: z.coerce.number<number>().positive().max(1000),
  dueAt: z.string().min(1, "Set a deadline"),
  description: z.string().optional(),
  instructions: z.string().optional(),
  allowLateSubmission: z.boolean().optional(),
});

type FormValues = z.infer<typeof schema>;

const TYPES = [
  "HOMEWORK",
  "ASSIGNMENT",
  "PROJECT",
  "PRACTICAL",
  "REVISION",
] as const;

/** Deadline state shown in the table so a teacher can see what needs marking. */
function dueLabel(dueAt: string) {
  const due = new Date(dueAt).getTime();
  const diff = due - Date.now();
  if (diff < 0) return { text: "Closed", tone: "danger" as const };
  const days = Math.ceil(diff / 86400000);
  if (days <= 1) return { text: "Due today", tone: "warning" as const };
  if (days <= 3) return { text: `Due in ${days} days`, tone: "gold" as const };
  return { text: `Due ${formatDate(dueAt)}`, tone: "neutral" as const };
}

export default function Assignments() {
  const { isAdmin, user } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"all" | "mine">("all");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [classId, setClassId] = useState("");
  const [type, setType] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [rosterFor, setRosterFor] = useState<Assignment | null>(null);
  const [marking, setMarking] = useState<AssignmentRosterRow | null>(null);
  const [markScore, setMarkScore] = useState("");
  const [markFeedback, setMarkFeedback] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Assignment | null>(null);

  const canCreate =
    isAdmin ||
    [
      "ACADEMIC_HOD",
      "DEPARTMENT_HOD",
      "SENIOR_TEACHER",
      "CLASS_TEACHER",
      "TEACHER",
    ].includes(user?.role ?? "");

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<ClassGroup[]>("/classes"),
  });

  const { data: subjects } = useQuery({
    queryKey: ["subjects"],
    queryFn: () => apiGet<Subject[]>("/subjects"),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["assignments", page, search, classId, type, tab],
    queryFn: () =>
      apiList<Assignment>(
        `/assignments${qs({
          page,
          pageSize: 20,
          search,
          classId,
          type,
          mine: tab === "mine" ? "true" : undefined,
        })}`,
      ),
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema) as Resolver<FormValues>,
    defaultValues: {
      type: "ASSIGNMENT",
      totalMarks: 20,
      allowLateSubmission: false,
    },
  });

  const selectedClass = watch("classId");

  /**
   * Only offer subjects the chosen class actually studies. The server enforces
   * the same rule, this simply prevents a pointless rejection.
   */
  const { data: taught } = useQuery({
    queryKey: ["teacher-assignments", selectedClass],
    queryFn: () =>
      apiGet<
        {
          subjectId: string;
          subject: { id: string; name: string; code: string };
        }[]
      >(`/teacher-assignments${qs({ classId: selectedClass })}`),
    enabled: Boolean(selectedClass),
  });

  const subjectOptions = useMemo(() => {
    if (taught?.length) {
      const seen = new Set<string>();
      return taught
        .filter((t) => {
          if (seen.has(t.subjectId)) return false;
          seen.add(t.subjectId);
          return true;
        })
        .map((t) => t.subject);
    }
    return subjects ?? [];
  }, [taught, subjects]);

  const create = useMutation({
    mutationFn: (values: FormValues) =>
      apiPost<Assignment>("/assignments", {
        ...values,
        dueAt: new Date(values.dueAt).toISOString(),
        description: values.description || undefined,
        instructions: values.instructions || undefined,
      }),
    onSuccess: (assignment) => {
      push(
        `"${assignment.title}" set for ${assignment.class?.name ?? "the class"}`,
      );
      setCreateOpen(false);
      reset();
      void queryClient.invalidateQueries({ queryKey: ["assignments"] });
      void queryClient.invalidateQueries({ queryKey: ["my-assignments"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not create the assignment",
        "error",
      ),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiPatch(`/assignments/${id}`, undefined),
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not delete",
        "error",
      ),
  });

  const mark = useMutation({
    mutationFn: ({
      id,
      score,
      feedback,
    }: {
      id: string;
      score: number;
      feedback?: string;
    }) => apiPatch(`/assignments/submissions/${id}`, { score, feedback }),
    onSuccess: () => {
      push("Submission marked");
      setMarking(null);
      setMarkScore("");
      setMarkFeedback("");
      void queryClient.invalidateQueries({ queryKey: ["assignment-roster"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save the mark",
        "error",
      ),
  });

  const columns: Column<Assignment>[] = [
    {
      key: "title",
      header: "Assignment",
      sortValue: (a) => a.title,
      render: (a) => {
        const due = dueLabel(a.dueAt);
        return (
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{a.title}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-2xs text-ink-muted">
              <span className="font-medium">{a.subject?.name}</span>
              <span aria-hidden>·</span>
              <span>{titleCase(a.type)}</span>
              <span aria-hidden>·</span>
              <Badge tone={due.tone}>{due.text}</Badge>
            </p>
          </div>
        );
      },
    },
    {
      key: "class",
      header: "Class",
      sortValue: (a) => a.class?.name ?? "",
      render: (a) => a.class?.name ?? "—",
    },
    {
      key: "teacher",
      header: "Set by",
      sortValue: (a) =>
        a.teacher ? `${a.teacher.firstName} ${a.teacher.lastName}` : "",
      render: (a) =>
        a.teacher ? (
          `${a.teacher.firstName} ${a.teacher.lastName}`
        ) : (
          <span className="text-ink-faint">Administration</span>
        ),
    },
    {
      key: "marks",
      header: "Marks",
      align: "right",
      sortValue: (a) => a.totalMarks,
      render: (a) => <span className="tabular-nums">{a.totalMarks}</span>,
    },
    {
      key: "submissions",
      header: "Submitted",
      align: "right",
      sortValue: (a) => a._count?.submissions ?? 0,
      render: (a) => (
        <span className="tabular-nums">{a._count?.submissions ?? 0}</span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Assignments & homework"
        description="Set work for a class, collect submissions and return marks."
        actions={
          canCreate && (
            <Button
              icon={<Plus size={16} />}
              onClick={() => setCreateOpen(true)}
            >
              New assignment
            </Button>
          )
        }
      />

      <Card>
        <div className="border-b border-line px-3 pt-1">
          <Tabs
            tabs={[
              { value: "all", label: "All assignments" },
              { value: "mine", label: "Set by me" },
            ]}
            value={tab}
            onChange={(v) => {
              setTab(v);
              setPage(1);
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search title or description…"
            className="w-full sm:w-64"
          />
          <Select
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-40"
          >
            <option value="">All classes</option>
            {classes?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-40"
          >
            <option value="">All types</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {titleCase(t)}
              </option>
            ))}
          </Select>
          <span className="ml-auto text-2xs text-ink-muted">
            {data
              ? `${data.meta.total} assignment${data.meta.total === 1 ? "" : "s"}`
              : ""}
          </span>
        </div>

        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(a) => a.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          onRowClick={(a) => setRosterFor(a)}
          emptyIllustration="results"
          emptyTitle="No assignments yet"
          emptyMessage={
            search || classId || type
              ? "Try adjusting your filters."
              : "Set the first piece of work for a class."
          }
          emptyAction={
            canCreate && !search ? (
              <Button
                size="sm"
                icon={<Plus size={14} />}
                onClick={() => setCreateOpen(true)}
              >
                New assignment
              </Button>
            ) : undefined
          }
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

      {/* ---------------------------------------------------------- create */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New assignment"
        description="Students in the selected class are notified straight away."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={create.isPending}
              onClick={handleSubmit((v) => create.mutate(v))}
            >
              Set assignment
            </Button>
          </>
        }
      >
        <form
          className="grid gap-3.5 sm:grid-cols-2"
          onSubmit={handleSubmit((v) => create.mutate(v))}
        >
          <Field
            label="Title"
            error={errors.title?.message}
            required
            className="sm:col-span-2"
          >
            <Input
              {...register("title")}
              placeholder="Chapter 4 — algebra practice"
            />
          </Field>
          <Field label="Class" error={errors.classId?.message} required>
            <Select {...register("classId")}>
              <option value="">Select a class…</option>
              {classes?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Subject"
            error={errors.subjectId?.message}
            required
            hint={
              selectedClass && !subjectOptions.length
                ? "No subjects assigned to this class yet"
                : undefined
            }
          >
            <Select {...register("subjectId")} disabled={!selectedClass}>
              <option value="">Select a subject…</option>
              {subjectOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type" error={errors.type?.message}>
            <Select {...register("type")}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {titleCase(t)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Total marks"
            error={errors.totalMarks?.message}
            required
          >
            <Input type="number" min={1} step="1" {...register("totalMarks")} />
          </Field>
          <Field
            label="Deadline"
            error={errors.dueAt?.message}
            required
            className="sm:col-span-2"
          >
            <Input type="datetime-local" {...register("dueAt")} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea
              {...register("description")}
              placeholder="What the students should produce"
            />
          </Field>
          <Field label="Instructions" className="sm:col-span-2">
            <Textarea
              {...register("instructions")}
              placeholder="Submission format, references, marking guidance"
            />
          </Field>
          <label className="flex items-center gap-2 text-[13px] text-ink sm:col-span-2">
            <input
              type="checkbox"
              {...register("allowLateSubmission")}
              className="h-4 w-4 rounded border-line text-brand focus:ring-brand"
            />
            Accept late submissions (marked as late)
          </label>
        </form>
      </Modal>

      {/* ---------------------------------------------------------- roster */}
      {rosterFor && (
        <RosterModal
          assignment={rosterFor}
          onClose={() => setRosterFor(null)}
          onMark={(row) => {
            setMarking(row);
            setMarkScore(
              row.submission?.score != null ? String(row.submission.score) : "",
            );
            setMarkFeedback(row.submission?.feedback ?? "");
          }}
          onDelete={() => setConfirmDelete(rosterFor)}
          canDelete={isAdmin || user?.role === "ACADEMIC_HOD"}
        />
      )}

      {/* ---------------------------------------------------------- marking */}
      <Modal
        open={Boolean(marking)}
        onClose={() => setMarking(null)}
        title="Mark submission"
        description={
          marking
            ? `${marking.student.firstName} ${marking.student.lastName} · ${rosterFor?.title}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setMarking(null)}>
              Cancel
            </Button>
            <Button
              loading={mark.isPending}
              onClick={() => {
                if (!marking?.submission) return;
                mark.mutate({
                  id: marking.submission.id,
                  score: Number(markScore),
                  feedback: markFeedback || undefined,
                });
              }}
            >
              Save mark
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          {marking?.submission?.content && (
            <div className="rounded-lg border border-line bg-canvas/60 p-3">
              <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                Submitted answer
              </p>
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                {marking.submission.content}
              </p>
            </div>
          )}
          <Field
            label={`Score out of ${rosterFor?.totalMarks ?? ""}`}
            required
            hint="The server rejects any score above the assignment total."
          >
            <Input
              type="number"
              min={0}
              max={rosterFor?.totalMarks}
              value={markScore}
              onChange={(e) => setMarkScore(e.target.value)}
            />
          </Field>
          <Field label="Feedback">
            <Textarea
              value={markFeedback}
              onChange={(e) => setMarkFeedback(e.target.value)}
              placeholder="What was done well, what to improve"
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title="Delete assignment"
        message={`"${confirmDelete?.title}" and every submission attached to it will be removed. This cannot be undone.`}
        confirmLabel="Delete"
        loading={remove.isPending}
        onConfirm={() => {
          if (!confirmDelete) return;
          remove.mutate(confirmDelete.id, {
            onSuccess: () => {
              push("Assignment deleted");
              setConfirmDelete(null);
              setRosterFor(null);
              void queryClient.invalidateQueries({ queryKey: ["assignments"] });
            },
          });
        }}
      />
    </div>
  );
}

/** Submission roster for one assignment, loaded lazily when opened. */
function RosterModal({
  assignment,
  onClose,
  onMark,
  onDelete,
  canDelete,
}: {
  assignment: Assignment;
  onClose: () => void;
  onMark: (row: AssignmentRosterRow) => void;
  onDelete: () => void;
  canDelete: boolean;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["assignment-roster", assignment.id],
    queryFn: () =>
      apiGet<{
        assignment: {
          id: string;
          title: string;
          dueAt: string;
          totalMarks: number;
          class: string;
          subject: string;
        };
        rows: AssignmentRosterRow[];
        summary: {
          classSize: number;
          submitted: number;
          missing: number;
          marked: number;
          average: number | null;
        };
      }>(`/assignments/${assignment.id}/submissions`),
  });

  const summary = data?.summary;

  return (
    <Modal
      open
      onClose={onClose}
      title={assignment.title}
      description={`${assignment.class?.name ?? ""} · ${assignment.subject?.name ?? ""} · due ${formatDateTime(assignment.dueAt)}`}
      size="xl"
      footer={
        <>
          {canDelete && (
            <Button variant="danger" onClick={onDelete} className="mr-auto">
              Delete
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <EmptyState
          title="Could not load submissions"
          message={(error as Error).message}
        />
      ) : (
        <div className="space-y-4">
          {summary && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Class size", value: summary.classSize, icon: Users },
                {
                  label: "Submitted",
                  value: summary.submitted,
                  icon: ClipboardList,
                },
                { label: "Missing", value: summary.missing, icon: Clock },
                {
                  label: "Average",
                  value: summary.average ?? "—",
                  icon: BookOpenCheck,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-line bg-canvas/50 px-3 py-2.5"
                >
                  <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-ink-faint">
                    <stat.icon size={12} />
                    {stat.label}
                  </p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-ink">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-canvas/70 text-2xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-3 py-2 font-semibold">Student</th>
                  <th className="px-3 py-2 font-semibold">State</th>
                  <th className="px-3 py-2 font-semibold">Submitted</th>
                  <th className="px-3 py-2 text-right font-semibold">Score</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data?.rows.map((row) => (
                  <tr key={row.student.id} className="border-t border-line">
                    <td className="px-3 py-2">
                      <p className="font-medium text-ink">
                        {row.student.firstName} {row.student.lastName}
                      </p>
                      <p className="font-mono text-2xs text-ink-muted">
                        {row.student.admissionNumber}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={row.state} />
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted">
                      {row.submission
                        ? formatDateTime(row.submission.submittedAt)
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {row.submission?.score != null
                        ? `${row.submission.score}/${assignment.totalMarks}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {row.submission && (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={
                            row.submission.markedAt ? (
                              <CheckCircle2 size={13} />
                            ) : undefined
                          }
                          onClick={() => onMark(row)}
                        >
                          {row.submission.markedAt ? "Re-mark" : "Mark"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data?.rows.length && (
            <EmptyState
              title="No students in this class"
              message="Assign students to the class before setting work."
            />
          )}
        </div>
      )}
    </Modal>
  );
}

export type { Paginated };
