import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { apiGet, downloadFile } from "../../services/api";
import {
  Button,
  Card,
  DetailSkeleton,
  ErrorState,
  PageHeader,
} from "../../components/ui";
import { formatDate, formatPercent } from "../../lib/utils";

/**
 * Printable A4 report card. The on-screen view mirrors the printed page so what
 * the user sees is what comes out of the printer.
 */
export default function ReportCard() {
  const { id = "" } = useParams();
  const navigate = useNavigate();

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

  const { data: results } = useQuery({
    queryKey: ["student", id, "results"],
    queryFn: () => apiGet<any[]>(`/students/${id}/results`),
    enabled: !!id,
  });

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiGet<any>("/admin/settings"),
  });

  // The latest examination with published marks determines which saved remarks
  // belong on this card.
  const latestExamId = (results ?? [])
    .filter((m) => m.status === "PUBLISHED")
    .map((m) => ({
      id: m.examinationSubject.examination.id,
      at: new Date(m.examinationSubject.examination.startsAt).getTime(),
    }))
    .sort((a, b) => b.at - a.at)[0]?.id;

  const { data: remark } = useQuery({
    queryKey: ["exam-remarks", latestExamId, id],
    queryFn: () =>
      apiGet<any[]>(`/examinations/${latestExamId}/remarks`).then(
        (rows) => rows.find((r) => r.studentId === id) ?? null,
      ),
    enabled: Boolean(latestExamId),
  });

  if (isLoading) {
    return (
      <div>
        <PageHeader breadcrumb="Students" title="Report card" />
        <Card>
          <DetailSkeleton />
        </Card>
      </div>
    );
  }

  if (error || !student) {
    return (
      <div>
        <PageHeader breadcrumb="Students" title="Report card" />
        <Card>
          <ErrorState
            message="Could not load this student."
            onRetry={() => void refetch()}
          />
        </Card>
      </div>
    );
  }

  // Use the most recent published examination.
  const published = (results ?? []).filter((m) => m.status === "PUBLISHED");
  type ExamGroup = { title: string; date: string; marks: any[] };
  const byExam = new Map<string, ExamGroup>();
  for (const m of published) {
    const ex = m.examinationSubject.examination;
    const entry: ExamGroup = byExam.get(ex.id) ?? {
      title: ex.title,
      date: ex.startsAt,
      marks: [],
    };
    entry.marks.push(m);
    byExam.set(ex.id, entry);
  }
  const exam = [...byExam.values()].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  )[0];

  const marks = exam?.marks ?? [];
  const totalScore = marks.reduce((a, m) => a + (m.score ?? 0), 0);
  const totalMax = marks.reduce((a, m) => a + m.examinationSubject.maxScore, 0);
  const mean = totalMax ? (totalScore / totalMax) * 100 : 0;
  const meanGrade = marks.find((m) => m.grade)?.grade ?? "—";

  return (
    <div>
      <div className="no-print">
        <button
          onClick={() => navigate(`/app/students/${id}`)}
          className="mb-3 inline-flex items-center gap-1.5 text-2xs font-semibold text-ink-muted transition hover:text-brand"
        >
          <ArrowLeft size={13} /> Back to profile
        </button>
        <PageHeader
          breadcrumb="Students"
          title="Report card"
          description="A4 print-ready academic report."
          actions={
            <>
              <Button
                variant="secondary"
                icon={<Download size={15} />}
                onClick={() =>
                  void downloadFile(
                    `/reports/documents/report-card/${id}.pdf`,
                    `report-card-${student.admissionNumber}.pdf`,
                  )
                }
              >
                Download PDF
              </Button>
              <Button icon={<Printer size={15} />} onClick={() => window.print()}>
                Print
              </Button>
            </>
          }
        />
      </div>

      {/* ---- The printable page ---- */}
      <div className="mx-auto max-w-[210mm] bg-white p-8 text-[#1a1a1a] shadow-card print:max-w-none print:p-0 print:shadow-none">
        {/* Letterhead */}
        <header className="border-b-2 border-[#174C3C] pb-4 text-center">
          <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-[#174C3C] text-[#D4A63A]">
            <svg
              viewBox="0 0 24 24"
              className="h-6 w-6"
              fill="currentColor"
              aria-hidden
            >
              <path d="M12 3 2 8l10 5 10-5-10-5Z" />
              <path
                d="M6 11v5c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5v-5l-6 3-6-3Z"
                opacity=".7"
              />
            </svg>
          </div>
          <h1 className="font-display text-xl font-extrabold uppercase tracking-wide text-[#174C3C]">
            {settings?.schoolName ?? "Meridian Academy"}
          </h1>
          {settings?.schoolMotto && (
            <p className="mt-0.5 text-[11px] italic text-[#6B7785]">
              {settings.schoolMotto}
            </p>
          )}
          <p className="mt-1 text-[10px] text-[#6B7785]">
            {[
              settings?.schoolAddress,
              settings?.schoolPhone,
              settings?.schoolEmail,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="mt-3 inline-block border border-[#174C3C] px-4 py-1 text-[11px] font-bold uppercase tracking-widest text-[#174C3C]">
            Academic Report Card
          </p>
        </header>

        {/* Student details */}
        <section className="mt-5 grid grid-cols-2 gap-x-8 gap-y-1.5 text-[11px]">
          <Field
            label="Student name"
            value={`${student.firstName} ${student.lastName}`}
          />
          <Field label="Admission number" value={student.admissionNumber} />
          <Field label="Class" value={student.class?.name ?? "—"} />
          <Field
            label="Examination"
            value={exam?.title ?? "No published results"}
          />
          <Field label="Term" value={exam ? formatDate(exam.date) : "—"} />
          <Field label="Date printed" value={formatDate(new Date())} />
        </section>

        {/* Marks table */}
        <section className="mt-5">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="bg-[#174C3C] text-white">
                <th className="border border-[#174C3C] px-2 py-1.5 text-left font-semibold">
                  Subject
                </th>
                <th className="border border-[#174C3C] px-2 py-1.5 text-center font-semibold">
                  Marks
                </th>
                <th className="border border-[#174C3C] px-2 py-1.5 text-center font-semibold">
                  Out of
                </th>
                <th className="border border-[#174C3C] px-2 py-1.5 text-center font-semibold">
                  %
                </th>
                <th className="border border-[#174C3C] px-2 py-1.5 text-center font-semibold">
                  Grade
                </th>
                <th className="border border-[#174C3C] px-2 py-1.5 text-left font-semibold">
                  Remarks
                </th>
              </tr>
            </thead>
            <tbody>
              {marks.length ? (
                marks.map((m) => {
                  const pct =
                    m.score === null
                      ? 0
                      : (m.score / m.examinationSubject.maxScore) * 100;
                  return (
                    <tr key={m.id} className="even:bg-[#F5F7F6]">
                      <td className="border border-[#E3E9E6] px-2 py-1.5">
                        {m.examinationSubject.subject.name}
                      </td>
                      <td className="border border-[#E3E9E6] px-2 py-1.5 text-center font-semibold">
                        {m.score ?? "—"}
                      </td>
                      <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                        {m.examinationSubject.maxScore}
                      </td>
                      <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                        {formatPercent(pct, 0)}
                      </td>
                      <td className="border border-[#E3E9E6] px-2 py-1.5 text-center font-bold">
                        {m.grade ?? "—"}
                      </td>
                      <td className="border border-[#E3E9E6] px-2 py-1.5 text-[10px] text-[#6B7785]">
                        {m.remarks ?? "—"}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={6}
                    className="border border-[#E3E9E6] px-2 py-6 text-center text-[#6B7785]"
                  >
                    No published results for this student.
                  </td>
                </tr>
              )}
            </tbody>
            {marks.length > 0 && (
              <tfoot>
                <tr className="bg-[#EAF2EE] font-bold">
                  <td className="border border-[#E3E9E6] px-2 py-1.5">TOTAL</td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                    {totalScore}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                    {totalMax}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                    {formatPercent(mean, 1)}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                    {meanGrade}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </section>

        {/* Summary */}
        <section className="mt-4 grid grid-cols-3 gap-3 text-[11px]">
          <SummaryBox
            label="Total marks"
            value={`${totalScore} / ${totalMax}`}
          />
          <SummaryBox label="Mean score" value={formatPercent(mean, 1)} />
          <SummaryBox label="Mean grade" value={meanGrade} />
        </section>

        {/* Remarks */}
        <section className="mt-5 space-y-4 text-[11px]">
          <RemarksLine
            label="Class teacher's remarks"
            value={remark?.classTeacher}
          />
          <RemarksLine
            label="Principal's remarks"
            value={remark?.principal}
          />
        </section>

        {/* Signatures */}
        <section className="mt-8 grid grid-cols-2 gap-10 text-[10px]">
          <div>
            <div className="border-t border-[#1a1a1a] pt-1">Class Teacher</div>
          </div>
          <div>
            <div className="border-t border-[#1a1a1a] pt-1">Principal</div>
          </div>
        </section>

        <footer className="mt-6 border-t border-[#E3E9E6] pt-2 text-center text-[9px] text-[#98A2AE]">
          This report is computer-generated. Any alteration renders it invalid.
        </footer>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 border-b border-dotted border-[#E3E9E6] pb-1">
      <span className="w-32 shrink-0 font-semibold text-[#6B7785]">
        {label}:
      </span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

function SummaryBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-[#E3E9E6] bg-[#F5F7F6] px-3 py-2 text-center">
      <p className="text-[9px] font-semibold uppercase tracking-wide text-[#6B7785]">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-bold text-[#174C3C]">{value}</p>
    </div>
  );
}

function RemarksLine({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div>
      <p className="mb-1 font-semibold text-[#6B7785]">{label}:</p>
      {value ? (
        <p className="leading-relaxed text-[#1a1a1a]">{value}</p>
      ) : (
        <div className="h-8 border-b border-dotted border-[#98A2AE]" />
      )}
    </div>
  );
}
