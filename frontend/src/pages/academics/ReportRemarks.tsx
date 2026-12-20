import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PenLine, Save } from "lucide-react";
import {
  apiGet,
  apiList,
  apiRequest,
  qs,
  RequestError,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Button,
  Card,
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
  Textarea,
  useToast,
} from "../../components/ui";
import { titleCase } from "../../lib/utils";
import type { ClassGroup, Examination, Student } from "../../types";

/**
 * Report remarks desk.
 *
 * Class teachers write the class-teacher remark and conduct note for their own
 * class; the principal signs off with the principal's remark. The server
 * re-checkes both scopes, so this page only decides what to show.
 */

interface RemarkRow {
  student: Student;
  mean: number | null;
  marked: number;
  subjects: number;
  remark: {
    classTeacher?: string | null;
    principal?: string | null;
    conduct?: string | null;
    attendanceNote?: string | null;
  } | null;
}

export default function ReportRemarks() {
  const { user, isAdmin } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const [examId, setExamId] = useState("");
  const [classId, setClassId] = useState(
    user?.role === "CLASS_TEACHER" ? (user.classIds?.[0] ?? "") : "",
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<RemarkRow | null>(null);
  const [form, setForm] = useState({
    classTeacher: "",
    conduct: "",
    attendanceNote: "",
    principal: "",
  });

  const canSignAsPrincipal = isAdmin || user?.role === "PRINCIPAL";

  const { data: exams } = useQuery({
    queryKey: ["examinations"],
    queryFn: () => apiGet<Examination[]>("/examinations"),
  });

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<ClassGroup[]>("/classes"),
  });

  const { data: students, isLoading } = useQuery({
    queryKey: ["remark-students", classId, search, page],
    queryFn: () =>
      apiList<Student>(
        `/students${qs({ classId, search, page, pageSize: 25, status: "ACTIVE" })}`,
      ),
    enabled: Boolean(classId),
  });

  const { data: allRemarks } = useQuery({
    queryKey: ["exam-remarks", examId, classId],
    queryFn: () =>
      apiGet<any[]>(`/examinations/${examId}/remarks${qs({ classId })}`),
    enabled: Boolean(examId && classId),
  });

  const remarkByStudent = useMemo(() => {
    const map = new Map<string, any>();
    for (const r of allRemarks ?? []) map.set(r.studentId, r);
    return map;
  }, [allRemarks]);

  const rows: RemarkRow[] = useMemo(
    () =>
      (students?.data ?? []).map((student) => {
        const remark = remarkByStudent.get(student.id) ?? null;
        return {
          student,
          mean: null,
          marked: 0,
          subjects: 0,
          remark,
        };
      }),
    [students, remarkByStudent],
  );

  const save = useMutation({
    mutationFn: async (payload: {
      studentId: string;
      classTeacher?: string | null;
      conduct?: string | null;
      attendanceNote?: string | null;
      principal?: string | null;
    }) => {
      const { studentId, principal, ...teacher } = payload;
      // Remarks are addressed by (examination, student), so a PUT is both the
      // create and the update path.
      await apiRequest(`/examinations/${examId}/remarks/${studentId}`, {
        method: "PUT",
        body: teacher,
      });
      if (principal !== undefined && canSignAsPrincipal) {
        await apiRequest(`/examinations/${examId}/remarks/${studentId}/principal`, {
          method: "PUT",
          body: { principal },
        });
      }
    },
    onSuccess: () => {
      push("Remarks saved");
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["exam-remarks"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save remarks",
        "error",
      ),
  });

  const open = (row: RemarkRow) => {
    setEditing(row);
    setForm({
      classTeacher: row.remark?.classTeacher ?? "",
      conduct: row.remark?.conduct ?? "",
      attendanceNote: row.remark?.attendanceNote ?? "",
      principal: row.remark?.principal ?? "",
    });
  };

  const columns: Column<RemarkRow>[] = [
    {
      key: "student",
      header: "Student",
      sortValue: (r) => r.student.lastName,
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">
            {r.student.firstName} {r.student.lastName}
          </p>
          <p className="font-mono text-2xs text-ink-muted">
            {r.student.admissionNumber}
          </p>
        </div>
      ),
    },
    {
      key: "teacherRemark",
      header: "Class teacher remark",
      render: (r) =>
        r.remark?.classTeacher ? (
          <span className="line-clamp-2 max-w-md text-xs text-ink">
            {r.remark.classTeacher}
          </span>
        ) : (
          <StatusBadge status="PENDING" />
        ),
    },
    {
      key: "principalRemark",
      header: "Principal remark",
      render: (r) =>
        r.remark?.principal ? (
          <span className="line-clamp-2 max-w-md text-xs text-ink">
            {r.remark.principal}
          </span>
        ) : (
          <StatusBadge status="PENDING" />
        ),
    },
    {
      key: "action",
      header: "",
      align: "right",
      render: (r) => (
        <Button
          size="sm"
          variant="secondary"
          icon={<PenLine size={13} />}
          onClick={(e) => {
            e.stopPropagation();
            open(r);
          }}
        >
          {r.remark?.classTeacher || r.remark?.principal ? "Edit" : "Write"}
        </Button>
      ),
    },
  ];

  const exam = exams?.find((e) => e.id === examId);

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Report remarks"
        description="Write the class teacher's remark and conduct note, then the principal's sign-off."
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Select
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-44"
          >
            <option value="">Select a class…</option>
            {classes?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            value={examId}
            onChange={(e) => setExamId(e.target.value)}
            className="w-full sm:w-64"
          >
            <option value="">Select an examination…</option>
            {exams?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title} · {titleCase(e.status)}
              </option>
            ))}
          </Select>
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Find a student…"
            className="w-full sm:w-56"
          />
        </div>

        {!classId || !examId ? (
          <EmptyState
            illustration="students"
            title="Choose a class and an examination"
            message="Remarks are written per class for a specific examination."
          />
        ) : isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(r) => r.student.id}
              onRowClick={open}
              emptyTitle="No students in this class"
              emptyMessage="Enrol students first."
              footer={
                students && (
                  <Pagination
                    page={students.meta.page}
                    totalPages={students.meta.totalPages}
                    total={students.meta.total}
                    pageSize={students.meta.pageSize}
                    onPage={setPage}
                  />
                )
              }
            />
            {exam && (
              <p className="border-t border-line px-4 py-2 text-2xs text-ink-muted">
                Examination status: <strong>{titleCase(exam.status)}</strong>.
                Remarks added after publication are recorded as amendments in
                the audit log.
              </p>
            )}
          </>
        )}
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={
          editing
            ? `${editing.student.firstName} ${editing.student.lastName}`
            : ""
        }
        description={
          exam
            ? `${exam.title} · ${editing?.student.class?.name ?? ""}`
            : undefined
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              icon={<Save size={15} />}
              loading={save.isPending}
              onClick={() => {
                if (!editing) return;
                save.mutate({
                  studentId: editing.student.id,
                  classTeacher: form.classTeacher || null,
                  conduct: form.conduct || null,
                  attendanceNote: form.attendanceNote || null,
                  ...(canSignAsPrincipal
                    ? { principal: form.principal || null }
                    : {}),
                });
              }}
            >
              Save remarks
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <Field
            label="Class teacher's remark"
            hint="Printed on the report card."
          >
            <Textarea
              value={form.classTeacher}
              onChange={(e) =>
                setForm({ ...form, classTeacher: e.target.value })
              }
              placeholder="A hardworking term. Keep up the steady progress…"
            />
          </Field>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Conduct">
              <Select
                value={form.conduct}
                onChange={(e) => setForm({ ...form, conduct: e.target.value })}
              >
                <option value="">Not graded</option>
                {[
                  "Excellent",
                  "Very good",
                  "Good",
                  "Fair",
                  "Needs improvement",
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Attendance note">
              <Input
                value={form.attendanceNote}
                onChange={(e) =>
                  setForm({ ...form, attendanceNote: e.target.value })
                }
                placeholder="Attended 94% of sessions"
              />
            </Field>
          </div>
          {canSignAsPrincipal && (
            <Field
              label="Principal's remark"
              hint="Only the principal and administrators can sign this."
            >
              <Textarea
                value={form.principal}
                onChange={(e) =>
                  setForm({ ...form, principal: e.target.value })
                }
                placeholder="Consistent effort. Maintain the momentum next term."
              />
            </Field>
          )}
        </div>
      </Modal>
    </div>
  );
}


