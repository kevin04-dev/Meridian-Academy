import { Button } from "../ui";
import { formatDate, formatPercent } from "../../lib/utils";

export interface ReportCardSubject {
  subject: string;
  score: number | null;
  maxScore: number;
  percent: number;
  grade: string | null;
  remarks?: string | null;
  classAveragePercent?: number | null;
  differenceFromClass?: number | null;
}

export interface ReportCardExam {
  title: string;
  date?: string | null;
  term?: string | null;
  subjects: ReportCardSubject[];
  meanPercent: number;
  totalScore: number;
  totalMax: number;
  meanGrade: string | null;
  position?: number | null;
  outOf?: number | null;
}

export interface ReportCardProps {
  school: {
    schoolName?: string;
    schoolMotto?: string | null;
    schoolAddress?: string | null;
    schoolPhone?: string | null;
    schoolEmail?: string | null;
  } | null;
  student: {
    firstName: string;
    lastName: string;
    admissionNumber: string;
    class?: { name: string } | null;
  };
  exam: ReportCardExam | null;
  attendance?: { present: number; total: number; rate: number | null } | null;
  remarks?: {
    classTeacher?: string | null;
    principal?: string | null;
  };
  actions?: React.ReactNode;
}

/**
 * The shared, print-ready A4 report card. Used by staff, students and parents
 * so the layout is identical everywhere.
 */
export function ReportCardDocument({
  school,
  student,
  exam,
  attendance,
  remarks,
  actions,
}: ReportCardProps) {
  return (
    <div className="mx-auto max-w-[210mm] bg-white p-8 text-[#1a1a1a] shadow-card print:max-w-none print:p-0 print:shadow-none">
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
          {school?.schoolName ?? "Meridian Academy"}
        </h1>
        {school?.schoolMotto && (
          <p className="mt-0.5 text-[11px] italic text-[#6B7785]">
            {school.schoolMotto}
          </p>
        )}
        <p className="mt-1 text-[10px] text-[#6B7785]">
          {[school?.schoolAddress, school?.schoolPhone, school?.schoolEmail]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="mt-3 inline-block border border-[#174C3C] px-4 py-1 text-[11px] font-bold uppercase tracking-widest text-[#174C3C]">
          Academic Report Card
        </p>
      </header>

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
        <Field
          label="Term"
          value={exam?.term ?? (exam?.date ? formatDate(exam.date) : "—")}
        />
        <Field label="Date printed" value={formatDate(new Date())} />
      </section>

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
                Class avg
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
            {exam?.subjects.length ? (
              exam.subjects.map((m, i) => (
                <tr key={`${m.subject}-${i}`} className="even:bg-[#F5F7F6]">
                  <td className="border border-[#E3E9E6] px-2 py-1.5">
                    {m.subject}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center font-semibold">
                    {m.score ?? "—"}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                    {m.maxScore}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                    {formatPercent(m.percent, 0)}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center text-[#6B7785]">
                    {m.classAveragePercent == null
                      ? "—"
                      : formatPercent(m.classAveragePercent, 0)}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-center font-bold">
                    {m.grade ?? "—"}
                  </td>
                  <td className="border border-[#E3E9E6] px-2 py-1.5 text-[10px] text-[#6B7785]">
                    {m.remarks ?? "—"}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={7}
                  className="border border-[#E3E9E6] px-2 py-6 text-center text-[#6B7785]"
                >
                  No published results for this student.
                </td>
              </tr>
            )}
          </tbody>
          {exam && exam.subjects.length > 0 && (
            <tfoot>
              <tr className="bg-[#EAF2EE] font-bold">
                <td className="border border-[#E3E9E6] px-2 py-1.5">TOTAL</td>
                <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                  {exam.totalScore}
                </td>
                <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                  {exam.totalMax}
                </td>
                <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                  {formatPercent(exam.meanPercent, 1)}
                </td>
                <td className="border border-[#E3E9E6] px-2 py-1.5" />
                <td className="border border-[#E3E9E6] px-2 py-1.5 text-center">
                  {exam.meanGrade ?? "—"}
                </td>
                <td className="border border-[#E3E9E6] px-2 py-1.5" />
              </tr>
            </tfoot>
          )}
        </table>
      </section>

      <section className="mt-4 grid grid-cols-4 gap-3 text-[11px]">
        <SummaryBox
          label="Total marks"
          value={`${exam?.totalScore ?? 0} / ${exam?.totalMax ?? 0}`}
        />
        <SummaryBox
          label="Mean score"
          value={formatPercent(exam?.meanPercent ?? 0, 1)}
        />
        <SummaryBox label="Mean grade" value={exam?.meanGrade ?? "—"} />
        <SummaryBox
          label="Attendance"
          value={
            attendance?.rate == null ? "—" : formatPercent(attendance.rate, 1)
          }
        />
      </section>

      {exam?.position && (
        <section className="mt-2 text-[11px]">
          <Field
            label="Class position"
            value={`${exam.position}${exam.outOf ? ` of ${exam.outOf}` : ""}`}
          />
        </section>
      )}

      <section className="mt-5 space-y-4 text-[11px]">
        <RemarksLine
          label="Class teacher's remarks"
          value={remarks?.classTeacher}
        />
        <RemarksLine label="Principal's remarks" value={remarks?.principal} />
      </section>

      <section className="mt-8 grid grid-cols-2 gap-10 text-[10px]">
        <div>
          <div className="border-t border-[#1a1a1a] pt-1">Class Teacher</div>
        </div>
        <div>
          <div className="border-t border-[#1a1a1a] pt-1">Principal</div>
        </div>
      </section>

      <footer className="mt-6 flex items-center justify-between border-t border-[#E3E9E6] pt-2 text-[9px] text-[#98A2AE]">
        <span>
          This report is computer-generated. Any alteration renders it invalid.
        </span>
        {actions}
      </footer>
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
    <div className="rounded border border-[#E3E9E6] bg-[#F5F7F6] px-2 py-1.5 text-center">
      <p className="text-[9px] uppercase tracking-wide text-[#6B7785]">
        {label}
      </p>
      <p className="text-[12px] font-bold text-[#174C3C]">{value}</p>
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
      <p className="text-[9px] font-bold uppercase tracking-wide text-[#6B7785]">
        {label}
      </p>
      <p className="mt-1 min-h-[22px] border-b border-dotted border-[#E3E9E6] pb-1">
        {value ?? "—"}
      </p>
    </div>
  );
}

/** Toolbar shown above a report card on screen (hidden when printing). */
export function ReportCardToolbar({
  onPrint,
  children,
}: {
  onPrint: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
      <div>{children}</div>
      <Button icon={<span className="text-[13px]">🖨</span>} onClick={onPrint}>
        Print
      </Button>
    </div>
  );
}
