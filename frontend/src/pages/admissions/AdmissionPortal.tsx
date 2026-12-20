import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileUp,
  GraduationCap,
  Search,
  Trash2,
} from "lucide-react";
import {
  apiGet,
  apiPost,
  fileToBase64,
  RequestError,
} from "../../services/api";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Select,
  StatusBadge,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDate, titleCase } from "../../lib/utils";

type Step = 1 | 2 | 3 | 4;

const DOC_TYPES = [
  { value: "BIRTH_CERTIFICATE", label: "Birth certificate" },
  { value: "PHOTO", label: "Passport photo" },
  { value: "PREVIOUS_REPORT", label: "Previous school report" },
  { value: "TRANSFER_LETTER", label: "Transfer letter" },
  { value: "MEDICAL_RECORD", label: "Medical record" },
  { value: "OTHER", label: "Other" },
];

interface UploadedDoc {
  type: string;
  fileName: string;
  mimeType: string;
  fileBase64: string;
  size: number;
}

export default function AdmissionPortal() {
  const { push } = useToast();
  const [mode, setMode] = useState<"apply" | "track">("apply");

  const { data: settings, isLoading } = useQuery({
    queryKey: ["admissions", "public", "settings"],
    queryFn: () =>
      apiGet<any>("/admissions/public/settings", { anonymous: true }),
  });

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
          <Link to="/admissions" className="flex items-center gap-2.5">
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
            <ArrowLeft size={14} /> Sign in
          </Link>
        </div>
      </header>

      <section className="relative overflow-hidden bg-brand px-5 py-12 text-white">
        <div className="relative z-10 mx-auto max-w-5xl">
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-2xs font-semibold tracking-wide text-gold ring-1 ring-white/10">
            ADMISSIONS{" "}
            {settings?.academicYear ? `· ${settings.academicYear.name}` : ""}
          </p>
          <h1 className="max-w-2xl font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
            Join the <span className="text-gold">Meridian</span> community.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70">
            Apply online in a few minutes. You will receive a tracking number to
            follow your application's progress.
          </p>
        </div>
        <div className="pointer-events-none absolute -right-32 -top-24 h-[420px] w-[420px] rounded-full border border-white/[0.06]" />
      </section>

      <main className="mx-auto max-w-5xl px-5 py-8">
        <div className="mb-5 flex gap-2">
          <button
            onClick={() => setMode("apply")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              mode === "apply"
                ? "bg-brand text-white"
                : "bg-surface text-ink-muted hover:text-brand"
            }`}
          >
            Apply now
          </button>
          <button
            onClick={() => setMode("track")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              mode === "track"
                ? "bg-brand text-white"
                : "bg-surface text-ink-muted hover:text-brand"
            }`}
          >
            Track application
          </button>
        </div>

        {isLoading ? (
          <Card>
            <LoadingSkeleton rows={6} />
          </Card>
        ) : mode === "track" ? (
          <TrackApplication />
        ) : !settings?.open ? (
          <Card>
            <EmptyState
              title="Admissions are currently closed"
              message="Please check back later or contact the school office for more information."
              illustration="students"
            />
          </Card>
        ) : (
          <ApplicationForm
            settings={settings}
            onSubmitted={() => push("Application submitted")}
          />
        )}
      </main>
    </div>
  );
}

function ApplicationForm({
  settings,
  onSubmitted,
}: {
  settings: any;
  onSubmitted: () => void;
}) {
  const [step, setStep] = useState<Step>(1);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [docs, setDocs] = useState<UploadedDoc[]>([]);

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    otherNames: "",
    gender: "",
    dateOfBirth: "",
    nationality: "Kenyan",
    religion: "",
    bloodGroup: "",
    medicalNotes: "",
    address: "",
    classId: "",
    guardianName: "",
    guardianRelationship: "Parent",
    guardianPhone: "",
    guardianEmail: "",
    guardianOccupation: "",
    guardianAddress: "",
    emergencyContact: "",
    previousSchool: "",
    previousClass: "",
    previousResults: "",
    transferReason: "",
  });

  const set =
    (key: keyof typeof form) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const addFile = async (type: string, file: File | null) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError("Each document must be under 10 MB");
      return;
    }
    try {
      const base64 = await fileToBase64(file);
      setDocs((d) => [
        ...d.filter((x) => x.type !== type),
        {
          type,
          fileName: file.name,
          mimeType: file.type,
          fileBase64: base64,
          size: file.size,
        },
      ]);
      setError("");
    } catch {
      setError("Could not read that file");
    }
  };

  const validateStep = (s: Step): string | null => {
    if (s === 1) {
      if (!form.firstName.trim() || !form.lastName.trim())
        return "Enter the applicant's names";
      if (!form.dateOfBirth) return "Enter the date of birth";
      if (!form.gender) return "Select a gender";
    }
    if (s === 2) {
      if (!form.guardianName.trim()) return "Enter the guardian's name";
      if (!/^(\+?254|0)?[17]\d{8}$/.test(form.guardianPhone.replace(/\s/g, "")))
        return "Enter a valid Kenyan phone number";
    }
    return null;
  };

  const next = () => {
    const err = validateStep(step);
    if (err) return setError(err);
    setError("");
    setStep((s) => (s < 4 ? ((s + 1) as Step) : s));
  };

  const submit = async () => {
    setError("");
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        dateOfBirth: form.dateOfBirth || undefined,
        classId: form.classId || undefined,
        academicYearId: settings.academicYear?.id,
        documents: docs.map(({ type, fileName, mimeType, fileBase64 }) => ({
          type,
          fileName,
          mimeType,
          fileBase64,
        })),
      };
      const data = await apiPost<any>(
        "/admissions/public/applications",
        payload,
        {
          anonymous: true,
        },
      );
      setResult(data);
      onSubmitted();
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not submit the application",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <Card className="mx-auto max-w-lg">
        <div className="p-6 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-success/10 text-success">
            <CheckCircle2 size={28} />
          </div>
          <h2 className="text-lg font-bold">Application received</h2>
          <p className="mt-1 text-sm text-ink-muted">
            Keep this tracking number safe. You will need it to check your
            application status.
          </p>
          <p className="mt-4 rounded-lg bg-brand-soft px-4 py-3 font-mono text-lg font-bold tracking-wider text-brand">
            {result.trackingNumber}
          </p>
          <p className="mt-3 text-xs text-ink-muted">
            A confirmation SMS has been sent to the guardian's phone.
          </p>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Admission application"
        description={`Step ${step} of 4`}
        action={
          <div className="flex gap-1">
            {[1, 2, 3, 4].map((s) => (
              <span
                key={s}
                className={`h-1.5 w-8 rounded-full ${s <= step ? "bg-brand" : "bg-line"}`}
              />
            ))}
          </div>
        }
      />
      <div className="space-y-4 p-5">
        {step === 1 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" required>
                <Input value={form.firstName} onChange={set("firstName")} />
              </Field>
              <Field label="Last name" required>
                <Input value={form.lastName} onChange={set("lastName")} />
              </Field>
            </div>
            <Field label="Other names">
              <Input value={form.otherNames} onChange={set("otherNames")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date of birth" required>
                <Input
                  type="date"
                  value={form.dateOfBirth}
                  onChange={set("dateOfBirth")}
                />
              </Field>
              <Field label="Gender" required>
                <Select value={form.gender} onChange={set("gender")}>
                  <option value="">Select…</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nationality">
                <Input value={form.nationality} onChange={set("nationality")} />
              </Field>
              <Field label="Religion">
                <Input value={form.religion} onChange={set("religion")} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Blood group">
                <Input value={form.bloodGroup} onChange={set("bloodGroup")} />
              </Field>
              <Field label="Class applying for">
                <Select value={form.classId} onChange={set("classId")}>
                  <option value="">Let the school decide</option>
                  {settings.classes?.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.spaces} spaces)
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Home address">
              <Input value={form.address} onChange={set("address")} />
            </Field>
            <Field label="Medical conditions or allergies">
              <Textarea
                value={form.medicalNotes}
                onChange={set("medicalNotes")}
                rows={2}
              />
            </Field>
          </>
        )}

        {step === 2 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Guardian name" required>
                <Input
                  value={form.guardianName}
                  onChange={set("guardianName")}
                />
              </Field>
              <Field label="Relationship" required>
                <Select
                  value={form.guardianRelationship}
                  onChange={set("guardianRelationship")}
                >
                  <option value="Parent">Parent</option>
                  <option value="Guardian">Guardian</option>
                  <option value="Sibling">Sibling</option>
                  <option value="Other">Other</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone number" required hint="Used for SMS updates.">
                <Input
                  value={form.guardianPhone}
                  onChange={set("guardianPhone")}
                  placeholder="0712 345 678"
                />
              </Field>
              <Field label="Email address">
                <Input
                  type="email"
                  value={form.guardianEmail}
                  onChange={set("guardianEmail")}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Occupation">
                <Input
                  value={form.guardianOccupation}
                  onChange={set("guardianOccupation")}
                />
              </Field>
              <Field label="Emergency contact">
                <Input
                  value={form.emergencyContact}
                  onChange={set("emergencyContact")}
                />
              </Field>
            </div>
            <Field label="Guardian address">
              <Input
                value={form.guardianAddress}
                onChange={set("guardianAddress")}
              />
            </Field>
          </>
        )}

        {step === 3 && (
          <>
            <Field label="Previous school">
              <Input
                value={form.previousSchool}
                onChange={set("previousSchool")}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Last class completed">
                <Input
                  value={form.previousClass}
                  onChange={set("previousClass")}
                />
              </Field>
              <Field label="Previous results / mean grade">
                <Input
                  value={form.previousResults}
                  onChange={set("previousResults")}
                />
              </Field>
            </div>
            <Field label="Reason for transfer">
              <Textarea
                value={form.transferReason}
                onChange={set("transferReason")}
                rows={2}
              />
            </Field>
          </>
        )}

        {step === 4 && (
          <>
            <div>
              <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Required documents
              </p>
              <ul className="mb-3 space-y-1">
                {(settings.requirements ?? []).map((r: string) => (
                  <li
                    key={r}
                    className="flex items-center gap-2 text-xs text-ink-muted"
                  >
                    <CheckCircle2 size={13} className="text-brand" /> {r}
                  </li>
                ))}
              </ul>
              <div className="space-y-2">
                {DOC_TYPES.map((d) => {
                  const uploaded = docs.find((x) => x.type === d.value);
                  return (
                    <div
                      key={d.value}
                      className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium">{d.label}</p>
                        {uploaded && (
                          <p className="truncate text-2xs text-ink-muted">
                            {uploaded.fileName} ·{" "}
                            {(uploaded.size / 1024).toFixed(0)} KB
                          </p>
                        )}
                      </div>
                      {uploaded ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Trash2 size={13} />}
                          onClick={() =>
                            setDocs((x) => x.filter((y) => y.type !== d.value))
                          }
                        >
                          Remove
                        </Button>
                      ) : (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-2xs font-semibold text-ink-muted transition hover:border-brand/40 hover:text-brand">
                          <FileUp size={13} /> Upload
                          <input
                            type="file"
                            className="hidden"
                            accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                            onChange={(e) =>
                              void addFile(d.value, e.target.files?.[0] ?? null)
                            }
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="rounded-lg bg-canvas/70 p-3 text-xs text-ink-muted">
              <p className="font-semibold text-ink">Review</p>
              <p className="mt-1">
                {form.firstName} {form.lastName} · {form.gender} ·{" "}
                {form.dateOfBirth ? formatDate(form.dateOfBirth) : "—"}
              </p>
              <p>
                Guardian: {form.guardianName} · {form.guardianPhone}
              </p>
              <p>{docs.length} document(s) attached</p>
            </div>
          </>
        )}

        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-between border-t border-line pt-4">
          <Button
            variant="secondary"
            disabled={step === 1}
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as Step) : s))}
          >
            <ArrowLeft size={15} /> Back
          </Button>
          {step < 4 ? (
            <Button onClick={next}>
              Continue <ArrowRight size={15} />
            </Button>
          ) : (
            <Button loading={submitting} onClick={() => void submit()}>
              Submit application
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

function TrackApplication() {
  const [trackingNumber, setTrackingNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const track = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await apiPost<any>(
        "/admissions/public/applications/status",
        { trackingNumber, guardianPhone: phone },
        { anonymous: true },
      );
      setResult(data);
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not find that application",
      );
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_1fr]">
      <Card>
        <CardHeader
          title="Track your application"
          description="Use the tracking number from your confirmation."
        />
        <form onSubmit={track} className="space-y-4 p-4">
          <Field label="Tracking number" required>
            <Input
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value.toUpperCase())}
              placeholder="ADM-2026-XXXXXX"
              className="font-mono"
            />
          </Field>
          <Field label="Guardian phone number" required>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0712 345 678"
            />
          </Field>
          {error && (
            <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}
          <Button
            type="submit"
            loading={loading}
            className="w-full"
            icon={<Search size={15} />}
          >
            Check status
          </Button>
        </form>
      </Card>

      <Card>
        {!result ? (
          <EmptyState
            title="No application loaded"
            message="Enter your tracking number and phone number to see the status."
            illustration="results"
          />
        ) : (
          <div className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">
                  {result.firstName} {result.lastName}
                </p>
                <p className="font-mono text-2xs text-ink-muted">
                  {result.trackingNumber}
                </p>
              </div>
              <StatusBadge status={result.status} />
            </div>

            {result.status === "WAITLISTED" && result.waitlistPosition && (
              <p className="mt-3 rounded-lg bg-gold-soft px-3 py-2 text-xs text-gold-deep">
                You are number {result.waitlistPosition} on the waitlist.
              </p>
            )}

            {result.interviews?.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Interview
                </p>
                {result.interviews.map((i: any, idx: number) => (
                  <p key={idx} className="text-[13px]">
                    {formatDate(i.scheduledAt)} · {i.mode} · {i.location ?? "—"}{" "}
                    · <Badge tone="neutral">{titleCase(i.status)}</Badge>
                  </p>
                ))}
              </div>
            )}

            <div className="mt-4">
              <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Progress
              </p>
              <ol className="space-y-2">
                {result.statusHistory?.map((h: any, idx: number) => (
                  <li key={idx} className="flex gap-2 text-[13px]">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                    <span>
                      <span className="font-medium">
                        {titleCase(h.toStatus)}
                      </span>
                      <span className="text-ink-muted">
                        {" "}
                        · {formatDate(h.createdAt)}
                      </span>
                      {h.note && (
                        <span className="block text-2xs text-ink-muted">
                          {h.note}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
