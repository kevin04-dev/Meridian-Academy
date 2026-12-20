import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays } from "lucide-react";
import { apiGet } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  Select,
  StatusBadge,
} from "../../components/ui";
import { dayName, dayShort } from "../../lib/utils";
import type { Timetable, TimetablePeriod } from "../../types";

export default function TimetablePage() {
  const { user } = useAuth();
  const isStudent = user?.role === "STUDENT";
  const [timetableId, setTimetableId] = useState("");

  const { data: timetables } = useQuery({
    queryKey: ["timetables"],
    queryFn: () => apiGet<Timetable[]>("/timetables"),
    enabled: !isStudent,
  });

  const { data: mySchedule } = useQuery({
    queryKey: ["timetable", "mine"],
    queryFn: () =>
      apiGet<TimetablePeriod[]>(
        isStudent ? "/timetables/my/class-schedule" : "/timetables/my/schedule",
      ),
  });

  const effectiveId = timetableId || timetables?.[0]?.id || "";

  const { data: detail, isLoading } = useQuery({
    queryKey: ["timetable", effectiveId],
    queryFn: () =>
      apiGet<Timetable & { periods: TimetablePeriod[]; conflicts: any[] }>(
        `/timetables/${effectiveId}`,
      ),
    enabled: !!effectiveId && !isStudent,
  });

  const periods = isStudent ? (mySchedule ?? []) : (detail?.periods ?? []);
  const conflicts = detail?.conflicts ?? [];
  const days = [1, 2, 3, 4, 5];

  const byDay = (day: number) =>
    periods
      .filter((p) => p.dayOfWeek === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title={isStudent ? "My timetable" : "Timetables"}
        description={
          isStudent
            ? "Your weekly class schedule."
            : "Lesson and examination timetables with conflict detection."
        }
        actions={
          !isStudent && timetables?.length ? (
            <Select
              value={effectiveId}
              onChange={(e) => setTimetableId(e.target.value)}
              className="w-full sm:w-64"
            >
              {timetables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.class ? `· ${t.class.name}` : ""}
                </option>
              ))}
            </Select>
          ) : undefined
        }
      />

      {!isStudent && detail && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <StatusBadge status={detail.status} />
          <Badge tone="neutral">Version {detail.version}</Badge>
          {detail.class && <Badge tone="brand">{detail.class.name}</Badge>}
          {detail.conflicts?.length > 0 && (
            <Badge tone="danger">
              <AlertTriangle size={10} /> {detail.conflicts.length} unresolved
              conflict{detail.conflicts.length > 1 ? "s" : ""}
            </Badge>
          )}
        </div>
      )}

      {isLoading && !isStudent ? (
        <Card>
          <LoadingSkeleton rows={8} />
        </Card>
      ) : !periods.length ? (
        <Card>
          <EmptyState
            title="No timetable published"
            message={
              isStudent
                ? "Your class timetable has not been published yet."
                : "Create and publish a timetable to see it here."
            }
            illustration="events"
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {days.map((day) => (
            <Card key={day}>
              <CardHeader
                title={dayName(day)}
                description={`${byDay(day).length} periods`}
              />
              <div className="space-y-1.5 p-2.5">
                {!byDay(day).length ? (
                  <p className="px-1 py-3 text-center text-2xs text-ink-faint">
                    No lessons
                  </p>
                ) : (
                  byDay(day).map((p) => (
                    <div
                      key={p.id}
                      className="rounded-lg border border-line bg-canvas/40 p-2.5"
                    >
                      <p className="text-2xs font-semibold text-ink-faint">
                        {p.startTime} – {p.endTime}
                      </p>
                      <p className="mt-0.5 text-[13px] font-semibold leading-snug text-ink">
                        {p.subject?.name ?? p.label ?? "Break"}
                      </p>
                      <p className="mt-0.5 text-2xs text-ink-muted">
                        {p.teacher
                          ? `${p.teacher.firstName} ${p.teacher.lastName}`
                          : ""}
                        {p.classroom ? ` · ${p.classroom.name}` : ""}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {!isStudent && conflicts.length > 0 && (
        <Card className="mt-4">
          <CardHeader
            title="Detected conflicts"
            description="Resolve these before approving the timetable"
          />
          <ul className="divide-y divide-line/70">
            {conflicts.map((c: any) => (
              <li key={c.id} className="flex items-start gap-2.5 px-4 py-2.5">
                <AlertTriangle
                  size={15}
                  className={
                    c.severity === "CRITICAL"
                      ? "mt-0.5 shrink-0 text-danger"
                      : "mt-0.5 shrink-0 text-warning"
                  }
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] text-ink">{c.description}</p>
                  <p className="text-2xs text-ink-muted">
                    {c.dayOfWeek
                      ? `${dayShort(c.dayOfWeek)} ${c.startTime ?? ""}`
                      : ""}{" "}
                    · {c.type.replace(/_/g, " ")}
                  </p>
                </div>
                <Badge tone={c.severity === "CRITICAL" ? "danger" : "warning"}>
                  {c.severity}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
