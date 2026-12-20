import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { ResourcePage } from "../shared/ResourcePage";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatusBadge,
} from "../../components/ui";
import { formatDate, titleCase } from "../../lib/utils";
import type { Examination } from "../../types";

export function Examinations() {
  const [selected, setSelected] = useState<Examination | null>(null);

  return (
    <>
      <ResourcePage<Examination>
        breadcrumb="Academics"
        title="Examinations"
        description="Assessment cycles, their subjects and approval status."
        endpoint="/examinations"
        paginated={false}
        searchPlaceholder="Search examinations…"
        rowKey={(e) => e.id}
        onRowClick={setSelected}
        emptyTitle="No examinations"
        emptyMessage="Create an examination to begin scheduling assessments."
        columns={[
          {
            key: "title",
            header: "Examination",
            render: (e) => (
              <span className="font-semibold text-ink">{e.title}</span>
            ),
          },
          {
            key: "type",
            header: "Type",
            render: (e) => <Badge tone="neutral">{titleCase(e.type)}</Badge>,
          },
          { key: "term", header: "Term", render: (e) => e.term?.name ?? "—" },
          {
            key: "startsAt",
            header: "Starts",
            render: (e) => (
              <span className="text-xs">{formatDate(e.startsAt)}</span>
            ),
          },
          {
            key: "subjects",
            header: "Subjects",
            render: (e) => (
              <Badge tone="brand">{e._count?.subjects ?? 0}</Badge>
            ),
          },
          {
            key: "status",
            header: "Status",
            render: (e) => <StatusBadge status={e.status} />,
          },
        ]}
      />
      <ExaminationDetail exam={selected} onClose={() => setSelected(null)} />
    </>
  );
}

function ExaminationDetail({
  exam,
  onClose,
}: {
  exam: Examination | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["examination", exam?.id],
    queryFn: () => apiGet<any>(`/examinations/${exam!.id}`),
    enabled: !!exam,
  });

  return (
    <Modal
      open={!!exam}
      onClose={onClose}
      title={exam?.title ?? ""}
      description={
        exam ? `${titleCase(exam.type)} · ${formatDate(exam.startsAt)}` : ""
      }
      size="lg"
    >
      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge status={data.status} />
            <Badge tone="neutral">{data.academicYear?.name}</Badge>
            {data.term && <Badge tone="neutral">{data.term.name}</Badge>}
          </div>

          <div>
            <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Subjects & marks
            </p>
            {!data.subjects?.length ? (
              <EmptyState
                title="No subjects scheduled"
                message="Add subjects to this examination."
               illustration="results" />
            ) : (
              <div className="overflow-hidden rounded-lg border border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Exam date</th>
                      <th>Marks</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.subjects.map((s: any) => (
                      <tr key={s.id}>
                        <td className="font-medium">{s.subject.name}</td>
                        <td className="text-xs">{formatDate(s.examDate)}</td>
                        <td>
                          <Badge tone="neutral">
                            {s._count?.marks ?? 0} entered
                          </Badge>
                        </td>
                        <td>
                          <StatusBadge status={s.marksStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Approval workflow
            </p>
            <div className="space-y-1.5">
              {(data.approvals ?? []).map((a: any) => (
                <div
                  key={a.stage}
                  className="flex items-center justify-between rounded-lg border border-line px-3 py-2"
                >
                  <span className="text-[13px] font-medium">
                    {titleCase(a.stage)}
                  </span>
                  <div className="flex items-center gap-2">
                    {a.approver && (
                      <span className="text-2xs text-ink-muted">
                        {a.approver.name}
                      </span>
                    )}
                    <StatusBadge status={a.decision} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

export function Results() {
  const { user, isAdmin } = useAuth();
  const canView = isAdmin || ["ACADEMIC_HOD", "DEPARTMENT_HOD", "SENIOR_TEACHER"].includes(user?.role ?? "");
  const { data, isLoading } = useQuery({
    queryKey: ["missing-marks"],
    queryFn: () => apiGet<any[]>("/examinations/missing-marks"),
    enabled: canView,
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Academics"
        title="Results & mark tracking"
        description="Monitor mark submission and identify outstanding entries across the school."
      />
      <Card>
        <CardHeader
          title="Outstanding marks"
          description="Subjects with missing or unsubmitted marks"
        />
        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : !data?.length ? (
          <EmptyState
            title="All marks submitted"
            message="There are no outstanding mark submissions."
           illustration="results" />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Examination</th>
                  <th>Subject</th>
                  <th>Entered</th>
                  <th>Missing</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.map((m) => (
                  <tr key={m.examSubjectId}>
                    <td className="text-xs">{m.examination}</td>
                    <td className="font-medium">{m.subject}</td>
                    <td>
                      <Badge tone="neutral">
                        {m.entered}/{m.total}
                      </Badge>
                    </td>
                    <td>
                      {m.missing > 0 ? (
                        <Badge tone="danger">{m.missing}</Badge>
                      ) : (
                        <Badge tone="success">0</Badge>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={m.status} />
                    </td>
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
