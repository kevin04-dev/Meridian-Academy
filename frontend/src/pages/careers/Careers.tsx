import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  GraduationCap,
  MapPin,
  Search,
  Users,
} from "lucide-react";
import { apiGet, apiPost, RequestError } from "../../services/api";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingSkeleton,
  Textarea,
} from "../../components/ui";
import { formatDate } from "../../lib/utils";
import type { JobVacancy } from "../../types";

export default function Careers() {
  const [selected, setSelected] = useState<JobVacancy | null>(null);
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["careers", "vacancies"],
    queryFn: () =>
      apiGet<JobVacancy[]>("/careers/vacancies", { anonymous: true }),
  });

  const filtered = (data ?? []).filter((v) =>
    `${v.title} ${v.department} ${v.jobCategory ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link to="/careers" className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-gold">
              <GraduationCap size={19} />
            </div>
            <div>
              <p className="font-display text-xs font-extrabold tracking-[0.18em] text-brand">
                MERIDIAN
              </p>
              <p className="text-2xs tracking-[0.3em] text-ink-faint">
                ACADEMY
              </p>
            </div>
          </Link>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-brand"
          >
            <ArrowLeft size={14} /> Staff & student login
          </Link>
          <Link
            to="/admissions"
            className="hidden items-center gap-1.5 text-xs font-semibold text-brand hover:underline sm:inline-flex"
          >
            Apply for admission <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-brand px-5 py-14 text-white">
        <div className="relative z-10 mx-auto max-w-6xl">
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-2xs font-semibold tracking-wide text-gold ring-1 ring-white/10">
            CAREERS AT MERIDIAN
          </p>
          <h1 className="max-w-2xl font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
            Make a difference <span className="text-gold">that lasts.</span>
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70">
            Join a community committed to curiosity, character, and meaningful
            learning. Explore our open non-teaching positions.
          </p>
          <div className="mt-6 flex flex-wrap gap-4 text-2xs text-white/70">
            <span className="inline-flex items-center gap-1.5">
              <Briefcase size={13} /> {data?.length ?? 0} open positions
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={13} /> Main Campus
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users size={13} /> Equal opportunity employer
            </span>
          </div>
        </div>
        <div className="pointer-events-none absolute -right-32 -top-24 h-[420px] w-[420px] rounded-full border border-white/[0.06]" />
        <div className="pointer-events-none absolute -right-16 top-0 h-[280px] w-[280px] rounded-full border border-white/[0.05]" />
      </section>

      <main className="mx-auto max-w-6xl px-5 py-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Open positions</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Find the role where your experience can help learners thrive.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search positions…"
              className="field-input pl-9"
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_1fr]">
          {/* Vacancy list */}
          <div className="space-y-2.5">
            {isLoading && (
              <div className="card">
                <LoadingSkeleton rows={4} />
              </div>
            )}
            {error && (
              <div className="card">
                <ErrorState
                  message="Could not load vacancies."
                  onRetry={() => void refetch()}
                />
              </div>
            )}
            {!isLoading && !error && !filtered.length && (
              <div className="card">
                <EmptyState
                  title="No open positions"
                  message="There are no vacancies matching your search right now. Please check back soon."
                 illustration="results" />
              </div>
            )}
            {filtered.map((v) => (
              <button
                key={v.id}
                onClick={() => setSelected(v)}
                className={`card flex w-full items-start gap-3 p-4 text-left transition hover:border-brand/30 hover:shadow-lift ${
                  selected?.id === v.id
                    ? "border-brand/40 ring-1 ring-brand/10"
                    : ""
                }`}
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                  <Briefcase size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-ink">
                    {v.title}
                  </h3>
                  <p className="mt-0.5 flex items-center gap-1 text-2xs text-ink-muted">
                    <Building2 size={11} /> {v.department}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="badge-neutral">{v.employmentType}</span>
                    {v.location && (
                      <span className="badge-neutral">{v.location}</span>
                    )}
                    {v.closingDate && (
                      <span className="badge-gold">
                        <CalendarClock size={10} /> Closes{" "}
                        {formatDate(v.closingDate, {
                          day: "2-digit",
                          month: "short",
                        })}
                      </span>
                    )}
                  </div>
                </div>
                <ArrowRight
                  size={16}
                  className="mt-1 shrink-0 text-ink-faint"
                />
              </button>
            ))}
          </div>

          {/* Detail / application */}
          <div>
            {selected ? (
              <VacancyDetail
                vacancy={selected}
                onBack={() => setSelected(null)}
              />
            ) : (
              <div className="card sticky top-24">
                <EmptyState
                  title="Select a position"
                  message="Choose a vacancy from the list to read the full description and submit an application."
                  illustration="results"
                />
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-line bg-surface px-5 py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-2xs text-ink-faint">
          <p>
            © {new Date().getFullYear()} Meridian Academy. All rights reserved.
          </p>
          <p>Applications are reviewed by the school's recruitment team.</p>
        </div>
      </footer>
    </div>
  );
}

function VacancyDetail({
  vacancy,
  onBack,
}: {
  vacancy: JobVacancy;
  onBack: () => void;
}) {
  const [applying, setApplying] = useState(false);
  const [submitted, setSubmitted] = useState<{ reference: string } | null>(
    null,
  );

  if (submitted) {
    return (
      <div className="card p-8 text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-success/10 text-success">
          <CheckCircle2 size={28} />
        </div>
        <h2 className="text-lg font-semibold">Application received</h2>
        <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-ink-muted">
          Thank you for applying for{" "}
          <strong className="text-ink">{vacancy.title}</strong>. Keep your
          reference number safe — you can use it to check your application
          status.
        </p>
        <div className="mx-auto mt-5 max-w-xs rounded-lg border border-line bg-canvas px-4 py-3">
          <p className="text-2xs font-bold uppercase tracking-wide text-ink-faint">
            Reference number
          </p>
          <p className="mt-1 font-mono text-base font-bold tracking-wider text-brand">
            {submitted.reference}
          </p>
        </div>
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="secondary" onClick={onBack}>
            Back to vacancies
          </Button>
          <Link to="/careers/status">
            <Button>Check status</Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line p-5">
        <button
          onClick={onBack}
          className="mb-3 inline-flex items-center gap-1 text-2xs font-semibold text-ink-muted hover:text-brand lg:hidden"
        >
          <ArrowLeft size={12} /> All positions
        </button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">
              {vacancy.title}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <Building2 size={11} /> {vacancy.department}
              </span>
              <span className="inline-flex items-center gap-1">
                <Briefcase size={11} /> {vacancy.employmentType}
              </span>
              {vacancy.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={11} /> {vacancy.location}
                </span>
              )}
            </p>
          </div>
          <span className="badge-brand">{vacancy.reference}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="badge-neutral">
            {vacancy.positions} position{vacancy.positions > 1 ? "s" : ""}
          </span>
          {vacancy.experienceYears !== null &&
            vacancy.experienceYears !== undefined && (
              <span className="badge-neutral">
                {vacancy.experienceYears}+ years experience
              </span>
            )}
          {vacancy.closingDate && (
            <span className="badge-gold">
              Closes {formatDate(vacancy.closingDate)}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-5 p-5">
        <section>
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-ink-faint">
            About the role
          </h3>
          <p className="whitespace-pre-line text-[13px] leading-relaxed text-ink-muted">
            {vacancy.description}
          </p>
        </section>
        <section>
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-ink-faint">
            Requirements
          </h3>
          <p className="whitespace-pre-line text-[13px] leading-relaxed text-ink-muted">
            {vacancy.requirements}
          </p>
        </section>
        {vacancy.qualifications && (
          <section>
            <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-ink-faint">
              Qualifications
            </h3>
            <p className="whitespace-pre-line text-[13px] leading-relaxed text-ink-muted">
              {vacancy.qualifications}
            </p>
          </section>
        )}
        {vacancy.salaryRange && (
          <section>
            <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-ink-faint">
              Salary range
            </h3>
            <p className="text-[13px] text-ink-muted">{vacancy.salaryRange}</p>
          </section>
        )}

        {!applying ? (
          <Button
            onClick={() => setApplying(true)}
            className="w-full"
            icon={<ArrowRight size={16} />}
          >
            Apply for this position
          </Button>
        ) : (
          <ApplicationForm
            vacancy={vacancy}
            onSuccess={setSubmitted}
            onCancel={() => setApplying(false)}
          />
        )}
      </div>
    </div>
  );
}

function ApplicationForm({
  vacancy,
  onSuccess,
  onCancel,
}: {
  vacancy: JobVacancy;
  onSuccess: (r: { reference: string }) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    applicantName: "",
    applicantEmail: "",
    phone: "",
    nationalId: "",
    address: "",
    education: "",
    experience: "",
    supportingStatement: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const set =
    (k: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.supportingStatement.trim().length < 20) {
      return setError(
        "Please provide a supporting statement of at least 20 characters.",
      );
    }
    setLoading(true);
    try {
      const res = await apiPost<{ reference: string }>(
        "/careers/applications",
        { vacancyId: vacancy.id, ...form },
        { anonymous: true },
      );
      onSuccess(res);
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not submit your application.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-3.5 rounded-lg border border-line bg-canvas/50 p-4"
    >
      <h3 className="text-sm font-semibold">Your application</h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" required>
          <Input
            value={form.applicantName}
            onChange={set("applicantName")}
            required
            minLength={2}
          />
        </Field>
        <Field label="Email address" required>
          <Input
            type="email"
            value={form.applicantEmail}
            onChange={set("applicantEmail")}
            required
          />
        </Field>
        <Field label="Phone number" required>
          <Input
            value={form.phone}
            onChange={set("phone")}
            required
            minLength={6}
          />
        </Field>
        <Field label="National ID (optional)">
          <Input value={form.nationalId} onChange={set("nationalId")} />
        </Field>
      </div>

      <Field label="Address (optional)">
        <Input value={form.address} onChange={set("address")} />
      </Field>

      <Field
        label="Education summary"
        hint="Highest qualification, institution and year."
      >
        <Textarea value={form.education} onChange={set("education")} rows={2} />
      </Field>

      <Field label="Relevant work experience">
        <Textarea
          value={form.experience}
          onChange={set("experience")}
          rows={2}
        />
      </Field>

      <Field
        label="Supporting statement"
        required
        hint="Tell us why you are suited to this role (minimum 20 characters)."
      >
        <Textarea
          value={form.supportingStatement}
          onChange={set("supportingStatement")}
          rows={4}
          required
        />
      </Field>

      {error && (
        <p className="rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs font-medium text-danger">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={loading}
        >
          Cancel
        </Button>
        <Button type="submit" loading={loading}>
          Submit application
        </Button>
      </div>
    </form>
  );
}
