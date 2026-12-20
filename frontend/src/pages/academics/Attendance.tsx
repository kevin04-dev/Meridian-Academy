import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Save, UserCheck, UserX } from "lucide-react";
import { apiGet, apiPost, qs, RequestError } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  Select,
  useToast,
} from "../../components/ui";
import { formatPercent, todayIso } from "../../lib/utils";
import type { ClassGroup } from "../../types";

type Status = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

interface RegisterStudent {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
  attendance: { id: string; status: string; reason?: string | null }[];
}

export default function Attendance() {
  const { user, isAdmin } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [draft, setDraft] = useState<Record<string, Status>>({});

  const { data: allClasses } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<ClassGroup[]>("/classes"),
  });

  // Teachers are scoped to their assigned classes; administrators see all.
  const classes = isAdmin
    ? allClasses
    : allClasses?.filter((c) => user?.classIds.includes(c.id));

  const effectiveClassId =
    classId || (user?.classIds[0] ?? classes?.[0]?.id ?? "");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["attendance", effectiveClassId, date],
    queryFn: () =>
      apiGet<{ date: string; students: RegisterStudent[] }>(
        `/attendance${qs({ classId: effectiveClassId, date })}`,
      ),
    enabled: !!effectiveClassId,
  });

  const { data: today } = useQuery({
    queryKey: ["attendance", "today"],
    queryFn: () => apiGet<any>("/attendance/today"),
  });

  const students = data?.students ?? [];

  const statusFor = (s: RegisterStudent): Status =>
    draft[s.id] ?? (s.attendance[0]?.status as Status) ?? "PRESENT";

  const counts = useMemo(() => {
    const c = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<
      Status,
      number
    >;
    for (const s of students) c[statusFor(s)] += 1;
    return c;
  }, [students, draft]);

  const save = useMutation({
    mutationFn: () =>
      apiPost("/attendance", {
        classId: effectiveClassId,
        date,
        session: "FULL_DAY",
        records: students.map((s) => ({
          studentId: s.id,
          status: statusFor(s),
        })),
      }),
    onSuccess: () => {
      push("Attendance register saved");
      setDraft({});
      void queryClient.invalidateQueries({ queryKey: ["attendance"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save attendance",
        "error",
      ),
  });

  const markAll = (status: Status) => {
    const next: Record<string, Status> = {};
    for (const s of students) next[s.id] = status;
    setDraft(next);
  };

  // ---- Keyboard-driven register ------------------------------------------
  // Teachers take a register far faster with keys than with a mouse: J/K move
  // between students, P/A/L/E set a status, Ctrl+S saves.
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || !students.length) return;

      const statusKeys: Record<string, Status> = {
        "1": "PRESENT", p: "PRESENT",
        "2": "ABSENT", a: "ABSENT",
        "3": "LATE", l: "LATE",
        "4": "EXCUSED", e: "EXCUSED",
      };

      if (e.key.toLowerCase() === "s" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        save.mutate();
        return;
      }
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((i) => Math.min(students.length - 1, i + 1));
        return;
      }
      if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((i) => Math.max(0, i - 1));
        return;
      }

      const status = statusKeys[e.key.toLowerCase()];
      if (status) {
        e.preventDefault();
        const student = students[Math.min(cursor, students.length - 1)];
        if (student) {
          setDraft((d) => ({ ...d, [student.id]: status }));
          // Auto-advance so a teacher can run straight down the list.
          setCursor((i) => Math.min(students.length - 1, i + 1));
        }
      }
    };

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [students, cursor, save]);

  if (!effectiveClassId) {
    return (
      <div>
        <PageHeader breadcrumb="Academics" title="Attendance" description="Record and review daily class registers." />
        <Card>
          <EmptyState
            title="No classes assigned"
            message="You are not currently assigned to any class. Contact the administrator to be assigned."
           illustration="results" />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Attendance"
        description="Record and review daily class registers."
        actions={
          <Button
            icon={<Save size={15} />}
            loading={save.isPending}
            disabled={!students.length}
            onClick={() => save.mutate()}
          >
            Save register
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Present today"
          value={today?.students?.PRESENT ?? 0}
          icon={UserCheck}
          tone="success"
          hint={`${today?.students?.marked ?? 0} marked`}
        />
        <StatCard
          label="Absent today"
          value={today?.students?.ABSENT ?? 0}
          icon={UserX}
          tone="danger"
        />
        <StatCard
          label="Late arrivals"
          value={today?.students?.LATE ?? 0}
          icon={UserCheck}
          tone="warning"
        />
        <StatCard
          label="Attendance rate"
          value={formatPercent(today?.students?.rate)}
          icon={CheckCircle2}
          tone="gold"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Select
            value={effectiveClassId}
            onChange={(e) => {
              setClassId(e.target.value);
              setDraft({});
            }}
            className="w-full sm:w-44"
          >
            {classes?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setDraft({});
            }}
            className="field-input w-full sm:w-44"
          />
          <div className="ml-auto flex gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => markAll("PRESENT")}
            >
              All present
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => markAll("ABSENT")}
            >
              All absent
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas/50 px-3 py-2">
          <Badge tone="success">Present {counts.PRESENT}</Badge>
          <Badge tone="danger">Absent {counts.ABSENT}</Badge>
          <Badge tone="gold">Late {counts.LATE}</Badge>
          <Badge tone="neutral">Excused {counts.EXCUSED}</Badge>
          <span className="ml-auto hidden items-center gap-1.5 text-2xs text-ink-faint sm:flex">
            <kbd className="kbd">J</kbd><kbd className="kbd">K</kbd> move
            <kbd className="kbd">P</kbd><kbd className="kbd">A</kbd><kbd className="kbd">L</kbd><kbd className="kbd">E</kbd> mark
            <kbd className="kbd">Ctrl S</kbd> save
          </span>
        </div>

        {isLoading ? (
          <LoadingSkeleton rows={8} />
        ) : error ? (
          <ErrorState
            message="Could not load the register."
            onRetry={() => void refetch()}
          />
        ) : !students.length ? (
          <EmptyState
            title="No students in this class"
            message="Assign students to the class to record attendance."
           illustration="students" />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Admission no.</th>
                  <th className="text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const current = statusFor(s);
                  return (
                    <tr
                      key={s.id}
                      onClick={() => setCursor(idx)}
                      className={idx === cursor ? "bg-brand-tint/70 ring-1 ring-inset ring-brand/15" : ""}
                    >
                      <td className="font-medium">
                        {s.firstName} {s.lastName}
                      </td>
                      <td className="font-mono text-xs">{s.admissionNumber}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          {(
                            ["PRESENT", "ABSENT", "LATE", "EXCUSED"] as Status[]
                          ).map((st) => (
                            <button
                              key={st}
                              onClick={() =>
                                setDraft((d) => ({ ...d, [s.id]: st }))
                              }
                              className={`rounded-md px-2 py-1 text-2xs font-semibold transition ${
                                current === st
                                  ? st === "PRESENT"
                                    ? "bg-success text-white"
                                    : st === "ABSENT"
                                      ? "bg-danger text-white"
                                      : st === "LATE"
                                        ? "bg-warning text-white"
                                        : "bg-ink-muted text-white"
                                  : "bg-canvas text-ink-muted hover:bg-line"
                              }`}
                            >
                              {st.charAt(0) + st.slice(1).toLowerCase()}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
